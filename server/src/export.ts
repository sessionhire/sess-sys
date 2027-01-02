import { waitLabel, type HistoryEntry } from '@sh/shared'
import { strToU8, Zip, ZipDeflate } from 'fflate'
import type { Db } from './db.ts'
import { readAllHistory } from './history.ts'
import { MODULES } from './modules.ts'
import { forEachRow, ident, tableLayout, tablesInOrder, useCanonicalOutput } from './tables.ts'

/**
 * Everything the company has in the app, in one file it can open without the
 * app (ADR 0006): every table as a spreadsheet and as JSON, and the history
 * in words, with a README saying what is what. Every table is included
 * without anyone listing it, so a new module's tables are in the export from
 * their first day.
 */

/**
 * Left out on purpose: sign-in sessions and the phones a freelancer's link
 * remembers, with any code waiting for one and the day's count of codes (ADR 0114), which are secrets, and the server's
 * own bookkeeping (schema versions, which copy of the data this is, a quote's
 * email while it's being sent, ADR 0171; how sending to phones is going, ADR 0363; which of Claude's work a server has
 * in hand at this moment, ADR 0386).
 */
const NOT_EXPORTED = new Set(['sessions', 'ended_sessions', 'status_alerts', 'push_health', 'link_devices', 'link_codes', 'link_lost', 'link_code_events', 'crew_sessions', 'crew_sign_in_codes', 'server_meta', 'quote_email_sends', 'damage_email_sends', 'assistant_work', ...MODULES.map((m) => m.versionTable)])

/**
 * The secret in each freelancer's private link, wherever it turns up: in
 * their row, and in every copy of their record in the change feed, including
 * links since replaced. Whoever held the file could otherwise act as them.
 * Likewise the app's key to the connected Google calendar (ADR 0008), even
 * though it is stored locked; devices never see it, so the feed has no copies.
 * And a freelancer's own calendar's private address (ADR 0044): whoever held
 * it could read their whole calendar. Devices never see it either; the busy
 * times stay in. And a quote's link for its client (ADR 0121): whoever held
 * it could accept the quote.
 */
const SECRET_COLUMNS: Record<string, string[]> = { people: ['link_token'], quotes: ['accept_token'], person_merges: ['link_token'], calendar_link: ['refresh_token'], assistant_mailbox: ['refresh_token'], company_accounts_link: ['refresh_token'], own_calendars: ['address'], label_printers: ['secret_hash'], push_devices: ['token', 'web_keys', 'live', 'crew_session'], live_cards: ['token', 'key_hash', 'live_token'], vehicles: ['page_code'], push_keys: ['private_key'], venue_feed_links: ['code_hash'] }
/** Not secret, but no use in a spreadsheet and far too big for one: the PDF that went with each emailed quote (ADR 0101). The backups keep it. */
SECRET_COLUMNS.quote_emails = ['pdf_base64']
SECRET_COLUMNS.damage_emails = ['pdf_base64']
SECRET_COLUMNS.quote_pictures = ['jpeg_base64']
const SECRET_FIELDS: Record<string, string[]> = { person: ['linkToken'], quote: ['acceptToken'] }

type Row = Record<string, unknown>

export interface Table {
  name: string
  columns: { name: string; type: string }[]
  rows: Row[]
}

export interface Everything {
  exportedAt: Date
  tables: Table[]
  /** Oldest first. */
  history: HistoryEntry[]
}

/** Read every table, and the history, all at one moment. */
export async function readEverything(db: Db, now = new Date()): Promise<Everything> {
  return db.transaction(async (tx) => {
    // One consistent moment across every table, and nothing written.
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
    await useCanonicalOutput(tx)
    const tables: Table[] = []
    const names = (await tablesInOrder(tx)).filter((name) => !NOT_EXPORTED.has(name))
    // Each table's columns, keys and size asked for once for them all (audit, 20 October 2026, finding 19).
    const layout = await tableLayout(tx, names)
    for (const name of names) {
      const secret = new Set(SECRET_COLUMNS[name] ?? [])
      const columns = layout.columns.get(name)!.filter((c) => !secret.has(c.name))
      const rows: Row[] = []
      await forEachRow(
        tx,
        name,
        (json) => {
          const row = JSON.parse(json) as Row
          for (const c of secret) delete row[c]
          if (name === 'changes') withoutSecretFields(row)
          rows.push(row)
        },
        layout
      )
      tables.push({ name, columns, rows })
    }
    return { exportedAt: now, tables, history: await readAllHistory(tx) }
  })
}

function withoutSecretFields(change: Row) {
  const fields = SECRET_FIELDS[String(change.entity)]
  const data = change.data
  if (!fields || !data || typeof data !== 'object') return
  for (const f of fields) delete (data as Row)[f]
}

/** How many rows a download would hold right now, counted without reading them: for the history's record of a download. */
export async function exportRowCount(db: Db): Promise<number> {
  const tables = (await tablesInOrder(db)).filter((t) => !NOT_EXPORTED.has(t))
  if (tables.length === 0) return 0
  const { rows } = await db.query<{ n: string | number }>(`SELECT ${tables.map((t) => `(SELECT count(*) FROM ${ident(t)})`).join(' + ')} AS n`)
  return Number(rows[0]?.n ?? 0)
}

/** For scripts: every table exactly, by name. The same as `everything.json` in the file. */
export function everythingJson(e: Everything) {
  return { exportedAt: e.exportedAt.toISOString(), ...Object.fromEntries(e.tables.map((t) => [t.name, t.rows])) }
}

/**
 * The one file: README, the history, a spreadsheet per table, and all of it
 * as JSON. Made a slice at a time, letting the server answer everyone else
 * between slices, where it was made in one go and held every device up for
 * seconds (audit, 20 October 2026, finding 19); and each table's rows are
 * let go once its spreadsheet and its part of the JSON are written, so the
 * tables in `e` are empty afterwards.
 */
export async function everythingZip(e: Everything, by?: { name: string; email: string }): Promise<Uint8Array> {
  const out: Uint8Array[] = []
  let failed: Error | undefined
  const zip = new Zip((err, data) => {
    if (err) failed = err
    else out.push(data)
  })
  const options = { level: 6 as const, mtime: e.exportedAt }
  let since = 0
  /** A file in the zip, written in pieces; a pause for everyone else every megabyte or so. */
  const file = (name: string) => {
    const entry = new ZipDeflate(name, options)
    zip.add(entry)
    return {
      async write(text: string) {
        entry.push(strToU8(text))
        since += text.length
        if (since > 1_000_000) {
          since = 0
          await breathe()
        }
      },
      end: () => entry.push(new Uint8Array(0), true),
    }
  }
  const whole = async (name: string, text: string) => {
    const f = file(name)
    await f.write(text)
    f.end()
  }

  await whole('README.txt', readme(e, by))
  await whole('history.csv', historyCsv(e.history))
  // everything.json as JSON.stringify(everythingJson(e), null, 1) writes it, a table at a time, with each table's
  // spreadsheet beside it; the spreadsheets come out after it in the file, alphabetical among themselves.
  const json = file('everything.json')
  await json.write(`{\n "exportedAt": ${JSON.stringify(e.exportedAt.toISOString())}`)
  const sheets = new Map(byName(e.tables).map((t) => [t.name, file(`tables/${t.name}.csv`)]))
  for (const t of e.tables) {
    await json.write(`,\n ${JSON.stringify(t.name)}: ${t.rows.length ? '[\n' : '[]'}`)
    const sheet = sheets.get(t.name)!
    await sheet.write(csv(t.columns.map((c) => c.name), []))
    for (let at = 0; at < t.rows.length; at += SLICE) {
      const slice = t.rows.slice(at, at + SLICE)
      await json.write(`${at ? ',\n' : ''}${slice.map((r) => `  ${JSON.stringify(r, null, 1).replace(/\n/g, '\n  ')}`).join(',\n')}`)
      await sheet.write(slice.map((r) => `${csvLine(t.columns.map((c) => cell(r[c.name], c.type)))}\r\n`).join(''))
    }
    if (t.rows.length) await json.write('\n ]')
    sheet.end()
    t.rows = []
  }
  await json.write('\n}')
  json.end()
  zip.end()
  if (failed) throw failed
  const zipped = new Uint8Array(out.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of out) {
    zipped.set(c, at)
    at += c.length
  }
  return zipped
}

/** Rows turned into text at a time while making the zip. */
const SLICE = 2000
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))

/** Alphabetical, for people; `everything.json` keeps each table after the ones it refers to, for loading elsewhere. */
const byName = (tables: Table[]) => [...tables].sort((a, b) => a.name.localeCompare(b.name))

/** "session-hire-2026-09-29.zip", by the Irish date. */
export function zipName(e: Everything) {
  return `session-hire-${irishTime(e.exportedAt).slice(0, 10)}.zip`
}

// Spreadsheets.

const IRISH = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Dublin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** "2026-09-29 22:40:05", Irish time, which Excel reads as a date and time. */
export function irishTime(at: Date | string): string {
  return IRISH.format(typeof at === 'string' ? new Date(at) : at)
}

function cell(value: unknown, type: string): string {
  if (value === null || value === undefined) return ''
  if (type === 'timestamp with time zone' && typeof value === 'string') return irishTime(value)
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * Excel runs a cell that starts with =, +, - or @ as a formula, and some text
 * here comes from freelancers' own notes, so such a cell gets a ' in front
 * and shows as the text it is. Numbers and phone numbers (digits, spaces,
 * brackets, dots, dashes and pluses only) can't do anything, and are left
 * alone.
 */
export function spreadsheetSafe(text: string): string {
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !/^[+-][\d\s().,+-]*$/.test(text))) return `'${text}`
  return text
}

function csvLine(cells: string[]): string {
  return cells.map((c) => spreadsheetSafe(c)).map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')
}

/** With the mark Excel needs to read UTF-8, so names like Seán come through. */
function csv(header: string[], rows: string[][]): string {
  return `﻿${[header, ...rows].map(csvLine).join('\r\n')}\r\n`
}

function historyCsv(history: HistoryEntry[]): string {
  return csv(
    ['When (Irish time)', 'Who', 'How', 'Device', 'What', 'Outcome', 'Why turned down', 'Made offline', 'Waited on the device', 'Arrived (Irish time)', 'Entry'],
    history.map((h) => [
      irishTime(h.madeAt),
      h.who.name,
      h.who.kind === 'link' ? 'Private link' : h.who.kind === 'calendar' ? 'Google Calendar' : h.who.kind === 'whatsapp' ? 'WhatsApp' : h.who.kind === 'claude' ? 'Claude, from the operations mailbox' : h.deviceCode ? `App, device ${h.deviceCode}` : '',
      h.device ?? '',
      h.what,
      h.outcome === 'done' ? 'Done' : 'Turned down',
      h.reason ?? '',
      h.waitedSeconds === undefined ? '' : h.madeOffline ? 'yes' : 'no',
      h.waitedSeconds === undefined ? '' : waitLabel(h.waitedSeconds),
      irishTime(h.arrivedAt),
      h.id,
    ])
  )
}

// The README.

/** What each table holds, for the README. A table not described here is still exported. */
const ABOUT: Record<string, string> = {
  assets:
    'Numbered items of stock: their product, serial, where they are kept, whether they are retired (sold, scrapped, lost, stolen, or added by mistake), the old number they had before Session Hire\'s labels, and when the stock list said their next PAT is due.',
  // Documents on venues, clients and jobs (ADRs 0032, 0196): the details here, the files in the storage.
  attachments:
    "Documents kept on venues, clients and jobs, such as a venue's floor plan, a client's contract or a job's stage plot: which venue, client or job, what kind, the title, the link to where it's shared, whether the crew see it on their call sheet, and the file's type and size. The files stay in the storage: see Left out on purpose.",
  // Earlier files of them (ADR 0334).
  venue_plan_versions:
    "Earlier files of venues' 3D plans, kept so a correction or a new drawing can be undone: which plan (a document in attachments), its size, when it was put there, and when and why another took its place. The files stay in the storage.",
  // Marks on venues' 3D plans (ADR 0325).
  venue_marks:
    "What's marked on venues' 3D plans: the plan (a document in attachments), whether it's a rigging point, a power supply, a door or a load-in route, its name, its place in the drawing's own units, a rigging point's height in metres and the most it holds in kilos with where that figure is from, what a supply gives, a door's opening in metres, a note, and which drawing it was marked on.",
  // What venues look like (ADR 0337).
  venue_sights:
    "360 photos and scans of how venues look: the 3D plan each is on (a document in attachments), which of the two it is, its name, its place in the drawing's own units, how far off the floor in metres, its turn and size, a note, which drawing it was put on, and its file's size and when it was added. The files stay in the storage.",
  // Jobs laid out in their venues (ADR 0335).
  job_rooms: "Which of a venue's rooms a job is in: the job, and the room's 3D plan (a document in attachments).",
  venue_layout_items:
    "What jobs have where in their venues: the job, the 3D plan it's in (a document in attachments), what it is and its name, its place in the drawing's own units, how far off the floor and how turned, its size in metres, whether it's hung, its weight in kilos and the rigging points it hangs from, an LED screen's panels, what they weigh alone and the line of the quote it's from, a note, which drawing it was put on, for a speaker that is a line array its boxes from the top down, the angle at each joint, its tilt in degrees and how wide its boxes are set to cover, and for a block of seats how much higher its back row is than its front one in metres.",
  backup_runs: 'The nightly backups: when each ran and how it went.',
  calendar_days: 'Each day of a job the app has put on Google Calendar, with the event it wrote there.',
  calendar_guests: 'Crew the app has invited to those days in Google Calendar because of their offers, with the address used and their answer.',
  calendar_imports: 'Each day of an event brought in from Google Calendar, and the job and phase it went into.',
  calendar_link: 'The Google calendar confirmed jobs are written to, the account that writes them, and who connected it.',
  changes: 'Every change to every record, in order: what phones and laptops receive.',
  clients: "Who jobs are for, with their contacts, the address their quotes go to, and when they pay: 'before' the job, a number of days from the invoice, or empty for the company's own terms.",
  // Money (ADR 0042).
  client_discounts: "Each client's usual discount on a quote, as a percentage.",
  cost_payments: "The day each freelancer was paid for an approved timesheet, as the office recorded it.",
  damage_charges: "What a damage statement's line asks the client for, by the fault it's for: what it costs to replace, an amount in cents, or nothing.",
  damage_emails: "Each damage and loss statement emailed to a client from the operations mailbox: the job, when, who sent it, from and to which addresses, the subject and message, what it asked for in all, and whether with VAT. The PDF that went is left out.",
  damage_statements: "Whether a job's damage statement adds VAT to its charges, when it was last emailed to the client, to whom and by whom, and when and by whom it was marked sent another way, by the job.",
  job_billing: "Jobs with no invoice in the app, as the office said: billed elsewhere, or nothing to charge, with who said it and when.",
  // Counts of places and cases (ADR 0030). The fixes a count led to are in the tables they changed: assets, stock and faults.
  counts:
    'Counts of places and cases: where, when they started and finished on the phone, who counted, what the count said of each item (found, not found, away, or found though kept elsewhere), the numbers no item had, each product counted against what was recorded and how many were out, and a summary in numbers.',
  count_starts: "Counts under way on someone's phone: where, who, when it began, and when it was discarded; one finished has its count, with the same id, in counts.",
  crew_calls: 'Roles jobs need, such as 2 audio techs for Build and Show, the department each is for, and the certificates each needs, such as IPAF.',
  // People's documents (ADR 0029): the details here, the files in the storage.
  document_files_to_delete: "Files the storage still holds for documents that have gone, or for uploads that didn't finish, waiting to be deleted: the storage's name for each, when, and why one couldn't be deleted yet. Nothing says whose it was.",
  documents:
    "People's documents, such as insurance and certificate cards: whose, what kind, the title, the day it runs out (a certificate's card goes by the certificate in people), whether it was sent from their private link and when the office checked it, and the file's type and size. The files stay in the storage: see Left out on purpose.",
  erasures: 'People whose details were erased on request: only their id, when, and the day a name kept with their pay or leave records goes. Nothing else about them.',
  faults: 'Faults and missing kit: the item, or the product and how many, damaged or missing, the job it came back from, what was wrong, the repair notes, and how it ended.',
  identifiers: 'The Session Hire numbers on items, current and replaced; a number is never used twice.',
  inspections: 'Electrical tests (PAT) and thorough examinations of numbered items: when, by whom, passed or failed, and any note. The register the law asks for.',
  // Certificates on items (ADR 0094): the details here, the files in the storage.
  item_certificate_items: 'Which items each certificate on items covers.',
  item_certificates:
    'Certificates kept on numbered items: a PAT certificate, a report of a thorough examination, or another such as a declaration of conformity; the title, the day on it, the day another runs out, the link to where it is shared, and the file\'s type and size. The files stay in the storage: see Left out on purpose.',
  kit_lines: 'Kit on jobs: how many of a product each job needs, for the whole job or one phase, and how many of those are subhired and from whom; and the package it was added from, or the line of the product it is an accessory of.',
  kit_names: 'Names that jobs\' notes use for kit, as chosen once in Kit from the notes: the product each means, or blank for not kit.',
  kit_notes_read: 'Jobs whose notes have been turned into kit lines, with a fingerprint of the notes as they were, so a job comes back to the list only when its notes change.',
  venue_feed_links: 'The private links that let other apps open venues’ 3D plans: what each is called, when it was made and when it was last used. Not the links themselves.',
  label_printers: 'The label printer that prints over the internet, and the Brother relay: whether each may connect, when its setup file or program was made and for which address, the printer’s serial number and name or the relay computer’s name, and when each was last heard from. Not their passwords.',
  label_runs: 'Numbers set aside for printing labels, a run at a time: the first, how many, what they were for, how many of its labels have been printed so far, and when one was cancelled before any of its labels went on an item. A cancelled run is off the list, but its numbers are never given out again.',
  leave_allowances: "Each staff member's annual leave for a year: the days, what was carried over, and a note; 20 days when none is set.",
  leave_requests: 'Staff requests for annual leave and days in lieu: the days asked for and counted, and whether each was approved, declined or cancelled, by whom and why.',
  leave_years: 'The years the office has opened for leave, and when: staff can ask for leave only in an open year.',
  lieu_entries: 'Days staff worked that earn days in lieu, and whether each was approved.',
  models: 'Products in the stock list: department, category, other names it goes by, numbered or counted, replacement value, whether it is a rack, its stock code, whether it goes on a rack’s rails and its size (rack units, width, depth, weight, power), a rack case’s outside size, castors and power limit, whether it is a rack part (a blank, vent, shelf or drawer), an LED panel’s size and pixels, the link to its manual and its set-up notes for crew on site, the accessories that go out with it (which products, how many for each one, whether each always comes or is offered, and whether it is charged), whether it is ours or dry hired in and from whom at what a day, whether one was added by mistake and so hidden from the list, and when its photo was put up.',
  // A product's other photos (ADR 0233): what's kept here, the pictures in the storage.
  model_photos: "Each product's photos after its cover: the product, the storage it takes and when it was put up. The photos stay in the storage: see Left out on purpose.",
  // Racks (ADR 0074).
  rack_slots: "Each rack's layout: the product that goes in it, at which rack unit from the top and on the front or the back (blank for loose in it), where across the rails narrower kit sits, how many, a note, the label and group it has in that rack and the colour of its tape, and the shelf or drawer loose kit is in.",
  movements: 'Kit scanned or counted out to jobs and back in: the job, the item or the product and how many, and when, by the phone that scanned it.',
  mutations: 'The history as the server keeps it: every change anyone asked for, with the answer.',
  offers: 'Work offered to people, and their answers; a confirmed offer is a booking.',
  // Packages (ADR 0087).
  packages: "Packages on the price list: kit quoted together at one price, with its name, the department it's listed under, its price in cents and how it's charged, the products it holds and how many of each, and anything else it includes.",
  people: 'Staff and freelancers on the crew list: contact details, department, whether they are vetted (level 0 is an applicant not vetted yet), the grade of each skill from 1 Trainee to 5 Lead, the name they go by, certificates, whether they trade as a sole trader or a company, whether a sole trader is VAT-registered, the company and VAT and CRO numbers they trade through, skills and rates, whether they have been archived, which staff can approve time off, and the other addresses of anyone combined with them.',
  // Combining people brought in twice (ADR 0055).
  person_merges: 'People made part of another, as one person: who, whom, and when. Their old private links open the one person; the links themselves are left out.',
  phases: "The parts of each job, such as Build and Show, their days, and who crew ring on the day.",
  places: 'Where stock is kept: the warehouse, its bays and shelves, vans.',
  product_prices: "The price list: each product's price for a day, in cents.",
  projects: "Jobs: who for, where, whether they are going ahead, the notes for the crew and the office's own notes, the calendar a job was brought in from, the day it was put in the app, and how the office has its LED screens cabled for the crew where that isn't the wiring plan's own way.",
  quotes:
    "Each job's quotes, a row for each version: its lines (what, how many, days charged, the price for a day in cents and the VAT rate), the discount, the notes for the client, how many days its prices hold and any deposit, when it was sent and the quote number it was given then, the client's answer, with the name typed when they accepted it online and when, and the invoice and payment the office recorded for it. With each is the job it was for: its days, the venue, the client and a contact's name, and how hired kit gets there; and when the office said a version stands though the job has moved since, and who. The key in each quote's link for the client is left out.",
  quote_settings: "What every printed quote says: the number the next quote gets, the company's terms and its bank details; and whether quotes can be emailed to clients from the operations mailbox, and accepted by them online; and the share of a day rate travel and warehouse days are paid and charged at.",
  quote_pictures:
    "The picture on a quote of its LED screens in the venue's 3D plan: which plan and venue, which screens, where each stands or hangs in metres, and when it was put on. The picture itself is left out of this file; it's on the quote.",
  quote_emails:
    "Each quote emailed to a client from the operations mailbox: which quote, its version and number as sent, when, by whom, from and to which addresses, the subject and the message. The PDF that went is left out of this file; the app's own copy is on the quote's page.",
  role_prices: "What each crew role starts with: its price for a day to the client and the day rate its crew are asked for at, both in cents, the grade it needs (2 Junior to 5 Lead), its department and the certificates its crew need, and by_grade, the price and day rate of any grade that has its own. Each is empty until set. A role with no price is quoted at the rate its crew were booked at.",
  running_late: "People saying on their private link that they're running late on a day they're booked, or the office noting it when they rang: how late or when they'll be there, their note, when they said they'd arrived, and when the office noted it. Shown only until the day is over, and deleted 30 days after it.",
  settings: "The office's own details: the name, phone and email shown to freelancers on their pages, and the VAT number and address printed on quotes; whether heads of department see crew rates; and whether the app prompts messages to crew; the colour for each cable length, how long each kind of task on the to-do list usually takes and the working day tasks are planned against, and the company logo printed on quotes and labels (its file kept with documents' files); and whether the public Apply page takes applications to join the crew.",
  stock: 'Counted stock: how many of a product are at a place or in a case.',
  timesheets: "Freelancers' timesheets, one for each booking: the days worked at the day rate, extras such as parking or mileage, what was sent and what the office approved.",
  unavailability: "Days people can't work.",
  // Trackers on expensive kit (ADR 0107).
  trackers: "Trackers on kit: the maker and serial number, the name the office gave it, the item it's on, when it was first and last heard from, where it last said it was and how accurately, its battery, where that is against where the item should be and since when, and whether it's been put away.",
  tracker_reports: 'Every report a tracker sent, as it came: when, its number, where it was and how accurately, its battery and why it reported.',
  tracker_settings: 'Whether the company uses trackers, where the warehouse is on the map, and how near counts as there.',
  company_accounts_link: 'The Google Workspace admin account connected so directors can see who holds a company email address: which account, by whom and when. Its key is left out, and the list of accounts is never kept.',
  users: 'Staff who have signed in with Google, and the screen the app opens on for each when they chose one.',
  // A job's steps (ADR 0073).
  // Applications to join the crew (ADR 0190).
  applications:
    "What people who'd like work sent from the public Apply page, until the office takes them on or turns them down, when the row goes: their name, email, phone, department, what they do, the day rate asked, sole trader or company, where they're based, their experience, when they applied, and their payment details if they gave them, locked (ADR 0193).",
  // Payment details and emails to people who applied (ADR 0193).
  payment_details:
    "Each person's PPS number, VAT number and bank account, locked: the text here can't be read without the server's key. Read on the person's page by directors and the office.",
  // Passport numbers and dates of birth (ADR 0228).
  identity_details: "Each person's date of birth and passport number, locked as payment details are. Read on the person's page by directors and the office.",
  applicant_emails:
    "Emails to people who applied, sent when the office took them on or turned them down: which, when, and whether it went. Who each was for is cleared once it has gone.",
  // The purchase list (ADR 0077).
  purchase_requests:
    "Kit the crew asked to be bought: what, how many and details, a link, the department, who asked (or the name a list brought in gave) and on which day, where it's at (asked for, agreed, ordered, arrived, not buying) and the office's notes.",
  purchase_votes: 'Who voted for each request on the purchase list, one vote each.',
  // Sub-hire (ADR 0253).
  subhire_numbers: 'The last number given to an order to a supplier, so none is given twice.',
  suppliers:
    "The suppliers we hire kit in from: name, who to talk to there (name, role, mobile, email), the address their kit is collected from, their website, what we usually hire from them, and notes. A job's kit names its supplier by name.",
  // Orders to suppliers (ADR 0254).
  subhire_orders:
    "Orders to suppliers for kit hired in for a job: the job, the supplier by name, its number, where it's at (not sent yet, ordered, confirmed, cancelled), whether they deliver or we collect, the day it reaches our warehouse and the day it goes back, each product and how many with what we agreed to pay for it, their reference and notes for them.",
  // Jobs' debriefs (ADR 0257).
  debriefs:
    "What each member of staff said of a job afterwards: the job, who wrote it, what went wrong, what went out and wasn't used, what to know about the venue next time, and when it was last saved. Blank answers say it all went to plan.",
  // The shared to-do list (ADR 0286).
  tasks:
    "The to-do list's kept tasks: each one someone wrote (what to do, a note, the job it's about, the day it's wanted by, who has it, whether it's to do first, when it was ticked and by whom, who wrote it and when), and, for the ones the app works out for itself, who has each and whether it's to do first. One Claude raised says what as (a question for a client, or a thing to follow up), the email thread a question came from, the part of the job it opens, and the question's answer. Any of them can carry how long someone said it takes, in minutes, and the day it's planned for; a worked-out one given, planned or dismissed also keeps what it was called then. One dismissed as not needing doing says when and by whom.",
  // Bugs and ideas about the app (ADR 0317).
  app_reports: "Bugs and ideas about the app that freelancers sent from their own page: which of the two, what they wrote, who sent it and when, the kind of phone or computer, and where it's at (sent, looking into it, being built, live or not doing) and since when, with the number of its issue on GitHub.",
  // Screenshots with them (ADR 0319): what's kept here, the pictures in the storage.
  app_report_shots: "Screenshots sent with a bug or an idea about the app: which report, its place among them, and the file's type and size. The screenshots stay in the storage: see Left out on purpose.",
  // Hours on site (ADR 0284).
  consumables: 'Products used up on jobs (ADR 0285), such as tape and batteries: the product and the level to order more at.',
  consumable_uses: 'What each job used of its consumables (ADR 0285): the job, the product, how many, who settled it and when.',
  load_outs: "Jobs' load-out checks (ADR 0302): the job, who checked the van at the end of it, how many pieces the list held, each product that wasn't on the van with how many, and when.",
  fly_sheets:
    "Jobs' fly sheets (ADR 0390), a PA hang each: the job, what's typed in (its name, the design it's from, the boxes from the top down and the angle of each, the frame, heights, weight and points), and the version last issued to the crew with who issued it, when, and what it changed.",
  fly_sheet_ticks: 'What the crew ticked on a fly sheet: the line, on or off, the version it was ticked on, by whom and when.',
  fly_sheet_opened: 'Who has opened a fly sheet: the latest version they had in front of them, and when.',
  day_cards: "Each call sent to its person's phone two hours before it (ADR 0345), a booked day each: the booking, the person, the day, what it said, how many phones it reached, and whether it's still up, over or called off.",
  live_cards: "The calls up as a live card on someone's Lock Screen at this moment (ADR 0346): which card, what kind of phone, and when it comes down.",
  site_times: 'When each person booked on a job got there and when they left, a booked day each: the booking, the day, the two times, who said them and when.',
  // Current RMS, read through its API (ADR 0078).
  assistant_lists: "Claude's to-do lists for the office and directors (ADR 0097), the last two weeks of them: when each was written, whether in the morning or on request, its summary, and each thing on it with when it was ticked done.",
  // The operations mailbox (ADR 0098).
  assistant_mailbox: 'The operations mailbox Claude reads: the account connected, by whom and when, from when its mail is read, and when it was last looked at. Its key is left out.',
  mail_threads: 'Each thread of mail Claude read in the operations mailbox: what it was (an enquiry, about a job, or neither), the job it went with, how many mails, when the last came, and the lines Claude last drafted from it.',
  mail_notes: 'What Claude read in each thread: its subject, who it was from, a summary, what to ask the client, and any changes it asks for on the quote. Emptied when anyone is erased.',
  mail_failures: 'Each thread in the operations mailbox Claude couldn’t read (ADR 0199): how many times in a row, at how many mails, why, and whether it was set aside until new mail comes. Not the mail, its subject or who it was from.',
  mail_reads: "Claude's log (ADR 0200): each time it read a thread in the operations mailbox, when, the subject, who from, how many mails, what it decided and why, what it made or changed, what that cost in US cents, and any problem. Kept 90 days, and emptied when anyone is erased.",
  mail_seen: 'The mail Claude has read in the operations mailbox, by Gmail’s id and thread. Not the mail itself, which stays in Gmail.',
  use_screens: 'How the app is used (ADR 0215): each screen someone opened, when, as its shape (never which job or person it showed), the staff account and role for staff, the visit and device it was part of, phone or desk, and the app version. A freelancer’s own page has the person whose it is where their browser had shown it was theirs (ADR 0324). A client’s quote page and the Apply page are counted with nobody to them. Kept 90 days.',
  achievements_board: 'The leaderboard (ADR 0227): whether a director turned it off for everyone. Who asked to be left off it is kept with their account.',
  achievements_seen: 'Achievements (ADR 0225): which trophies each account has been shown, and when, so each pops up once. The counts behind them are not kept: they are read from the history and the bookings.',
  game_scores: 'The hidden games (ADR 0237): each account’s best score at each game it has played, and when it was set, for the board a round ends with.',
  person_game_scores: 'The hidden games, played from a freelancer’s own page (ADR 0341): their best score at each game, and when it was set, for the same boards.',
  people_off_board: 'Freelancers who asked to be left off the hidden games’ boards (ADR 0341), and when.',
  games_first: 'The first person to play a hidden game (ADR 0320): who, the role they had, which game and when. One row, never changed; nobody after them is kept.',
  use_days: 'How the app is used (ADR 0215), past its 90 days: how many times each screen was opened on each day, by staff, on a freelancer’s link, by a client or by the public. Nobody is named.',
  assistant_uses: 'Each time Claude was asked (ADR 0096): when, what for, the model, how many tokens went in and out, and what it cost in US cents. Not the words asked or answered, and not who asked.',
  rms_lines: "The lines of each opportunity read from Current RMS: its group, product or service, how many, the price, the discount, the chargeable days and rate, the total and VAT in cents, and whether it was subhired.",
  rms_opportunities: "Every opportunity read from Current RMS (enquiries, quotes, orders, lost and dead ones): its number, subject, client and venue by name, state, dates (the days to go by, the days Current RMS gives, and its show days), totals in cents and the client's discount and price category there. No contacts.",
  rms_matches: 'Each opportunity read from Current RMS that the office linked to its job: the job, who linked it and when.',
  rms_dates_fixed: 'Each quote from Current RMS whose days the office corrected here: the first and last day, who changed them and when.',
  rms_accessories_dropped: 'Each accessory the past quotes in Current RMS suggested for a product that the office said is not one, so it is not suggested again: who said so and when.',
  rms_set_aside: 'Each open quote from Current RMS the office said is not going ahead, so it is off the master calendar: who said so and when.',
  rms_reads: 'Each time Current RMS was read: when, how many opportunities and lines, and what went wrong if it did.',
  rms_products: "Each product's hire price as Current RMS had it at the last whole read of its prices (ADR 0132): Current RMS's id and name, the price in cents and its rate definition.",
  rms_price_reads: "Each time Current RMS's hire prices were read: when, how many products, and what went wrong if it did.",
  rms_members: "Current RMS's organisations, venues and contacts as they were at the last whole read of them (ADR 0136): Current RMS's id, the kind, name, whether active, primary address, an email and a phone.",
  rms_member_links: "Which contacts belong to which organisation or venue in Current RMS, from the last whole read (ADR 0136).",
  rms_member_reads: "Each time Current RMS's clients and venues were read: when, how many, and what went wrong if it did.",
  job_steps: "Each job's tasks given to someone, given a due date or ticked by hand: the job, the task (quote, confirmed, crew, kit, prep, show, back, deprep), who it's down to, the day it's due by, and when it was ticked and by whom. Tasks the app ticks from the job's own records aren't kept.",
  // Photos of jobs (ADR 0182): what's said about each here, the pictures in the storage.
  job_photos:
    "Photos of jobs, of what each show looked like: the job, the caption and tags, its size in pixels and the storage it takes, who put it up and when, and for a photo of damage or loss the fault it shows. The photos stay in the storage: see Left out on purpose.",
  // Undo just after Cancel this job (ADR 0220).
  job_stops:
    "Each job stopped from Cancel this job: when what it sends its crew went (half a minute after the press, so it could be undone), and the job as it was before, its status, office notes, crew calls and offers, which Undo put back. One a job, the latest.",
  job_ranks: "Each job put in order by hand on the Board (ADR 0143): the job, the stage whose column it was put in order in, and its place there. A job nobody put in order isn't kept, and goes by its days.",
  // Vans and drivers (ADR 0047).
  vehicle_bookings: 'Vehicles booked on jobs: the vehicle, the job and the phase (blank for the whole job), the days, who drives, a note, and whether it was booked despite a clash.',
  vehicle_documents:
    "Vehicles' documents, such as the insurance certificate and the CVRT: the vehicle, what kind, the title, a link, whether it shows on the page its QR code opens, who sent it from that page and when it was checked, and the file's type and size. The files stay in the storage: see Left out on purpose.",
  vehicle_faults:
    "What was wrong with a vehicle: who said so and when, whether it was safe to drive, when it was fixed and what was done, and the type and size of its photos. The photos stay in the storage: see Left out on purpose.",
  vehicles:
    "The company's vehicles: name, registration, kind, seats, payload in kg, notes, each check (NCT or CVRT, motor tax, insurance, service, tachograph) with whether it's needed and the day it runs out, and when one is off the road and why.",
  venues: "Where jobs happen: addresses, notes on access, load-in, power and parking, who to ask for on site (name, role, mobile and email), and where each is on the map (lat and lng, in degrees) once someone has put it there.",
}

function readme(e: Everything, by?: { name: string; email: string }): string {
  const made = irishTime(e.exportedAt)
  const width = Math.max(...e.tables.map((t) => t.name.length), 12)
  const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-IE')} ${n === 1 ? one : many}`
  const tables = byName(e.tables).map((t) => `  ${t.name.padEnd(width)}  ${count(t.rows.length, 'row', 'rows').padEnd(11)}  ${ABOUT[t.name] ?? ''}`.trimEnd())
  return `Session Hire: everything, exported
==================================

Made ${made.slice(0, 16)} Irish time${by ? `, by ${by.name} (${by.email})` : ''}.
Everything was read at that one moment, so the files agree with each other.

What is in this file
--------------------
history.csv       The history, oldest first: every change anyone made, in
                  words, with who, when, on what device, whether it was made
                  offline, and whether the server turned it down.
                  ${count(e.history.length, 'entry', 'entries')}.
tables/*.csv      A spreadsheet for each table, which opens in Excel. Times
                  are Irish time. Money is in cents: 25000 is €250.
everything.json   Every table exactly, with times in UTC to the microsecond,
                  for moving the data to another system.

The tables
----------
${tables.join('\n')}

Left out on purpose
-------------------
- The secrets in freelancers' private links, old and current, and in
  quotes' links for clients, staff
  sign-in sessions, and the app's key to Google Calendar: whoever held this
  file could otherwise act as them.
- The server's own bookkeeping: schema versions, and which copy of the data
  this is.
- Documents' files, such as insurance and certificate cards: they stay in
  the storage beside the backups, and each opens from the person's card on
  the Crew tab. documents lists their details. The same goes for files
  on venues, clients and jobs, which open from their pages; attachments lists
  their details, and certificates on items, which open from the item's
  page; item_certificates lists their details. And photos of people and products, which show on their
  pages: people and models say when each was put up. And photos of jobs, which show on each job's
  Photos tab and under Jobs › Photos: job_photos lists their captions and tags.
  And screenshots sent with a bug or an idea about the app, which show under
  Admin › Reports: app_report_shots lists them. And vehicles' documents and
  photos of their faults, which open from each vehicle's page:
  vehicle_documents and vehicle_faults list their details.

Good to know
------------
- This file holds everyone's details. Keep it somewhere safe, and delete it
  once you're done with it. Each download is recorded in the history.
- In the spreadsheets, text starting with =, +, - or @ has a ' put in front,
  so Excel shows it as text instead of running it as a formula. Phone numbers
  and plain numbers are left as they are. everything.json has every value
  exactly.
- To put the system back as it was, use a backup, not this file.
`
}
