import { daysLabel, eachDay, firstName, needsLabel, tidyNeeds, type CertificateKind, type OfferStatus } from './crew.ts'
import { callTimeWords } from './call-times.ts'
import { mapLink, type Contact, type Venue } from './jobs.ts'
import { HOLD_WORDS } from './words.ts'
import type { FileType } from './documents.ts'
import { attachmentKindLabel, attachmentKindOrder, type Attachment } from './attachments.ts'
import { plotAdded, readFirst, replacedPlots } from './rigging-plot.ts'
import { DEPARTMENTS, DEPARTMENT_LABELS, type Department } from './stock.ts'

/**
 * Call sheets (ADR 0021): the day sheet for one phase of a job, from what
 * the app already holds. The office sees it in the app, and everyone
 * booked on the phase gets their own on their private link. What each
 * reader is shown is decided here, once:
 *
 * - the office: everything, crew still to answer and their numbers, the
 *   client's contacts and the phase's kit;
 * - the contact on the day: the crew booked and their numbers, and the
 *   kit, as a crew chief needs (docs/architecture.md, "What lives on the
 *   device");
 * - everyone else on it: who else is on by name and role, and the
 *   contact's number. Never another person's number or rate.
 *
 * Job, phase and venue notes are shown to everyone: they are the notes for
 * the crew, on the calendar events of everyone who has said yes (ADR 0008,
 * ADR 0151). A job's office notes are never on a call sheet.
 */

export type SheetReader = 'office' | 'contact' | 'crew'

export interface SheetPerson {
  id: string
  name: string
  phone: string | null
}

export interface SheetCall {
  id: string
  role: string
  start: string
  end: string
  callTime: string | null
  /** The days that start at another time (ADR 0344). */
  callTimes?: Readonly<Record<string, string>>
  needed: number
  details: string
  status: 'open' | 'cancelled'
  offers: readonly { personId: string; status: OfferStatus; days: readonly string[] }[]
  /** The certificates it needs (ADR 0028); missing on a call that needs none. */
  needsCertificates?: readonly CertificateKind[]
  /** Its department (ADR 0046); missing or null on a call with none. */
  department?: string | null
}

export interface SheetKitLine {
  department: Department
  name: string
  qty: number
  subhireQty: number
  supplier: string
}

/** A vehicle booked on the phase or the whole job (ADR 0047), on the days it shares with the sheet. */
export interface SheetVan {
  /** "Big Van (221-D-12345)". */
  name: string
  start: string
  end: string
  /** "leaves the warehouse about 06:15, back about 19:30" (roadTimes), where the planner has worked it out. */
  times?: string
  driver: string | null
  notes: string
}

/**
 * A document for the crew (ADR 0196), the job's or the venue's: what it is, and how it opens, its file through the
 * reader's own link, or the link to where it's shared.
 */
export interface SheetDocument {
  id: string
  title: string
  /** "Stage plot", "Floor plan". */
  kind: string
  /** "the job" or "the venue", for a line under its title. */
  of: 'job' | 'venue'
  file: { type: FileType; bytes: number } | null
  link: string | null
  /** "added Wed 30 Dec, 14:05", for a job's rigging plot (ADR 0342). */
  added?: string
}

/**
 * The documents for the crew on a sheet (ADR 0196): the job's, then the venue's, each by kind and title; never one for the
 * office alone. A venue's 3D plan is one of them (ADR 0330), and opens on a page of its own, drawn there.
 * Of a job's rigging plots, only the latest of each (ADR 0342).
 */
export function sheetDocuments(docs: readonly (Pick<Attachment, 'id' | 'owner' | 'kind' | 'title' | 'file' | 'link' | 'crew'> & { addedAt?: string })[]): SheetDocument[] {
  const order = (d: (typeof docs)[number]) => (d.owner === 'job' ? 0 : 1)
  const open = docs.filter((d) => d.crew && d.owner !== 'client' && (d.file || d.link))
  const replaced = replacedPlots(open)
  return open
    .filter((d) => !replaced.has(d.id))
    .sort((a, b) => order(a) - order(b) || attachmentKindOrder(a) - attachmentKindOrder(b) || a.title.localeCompare(b.title, 'en-IE') || readFirst(a, b) || a.id.localeCompare(b.id))
    .map((d) => ({
      id: d.id,
      title: d.title,
      kind: d.kind === 'other' || d.kind === 'folder' ? '' : attachmentKindLabel(d.kind, d.owner),
      of: d.owner === 'job' ? ('job' as const) : ('venue' as const),
      file: d.file ? { type: d.file.type, bytes: d.file.bytes } : null,
      link: d.link,
      ...(plotAdded(d) ? { added: plotAdded(d)! } : {}),
    }))
}

export interface SheetInput {
  /** `hold`: the client hasn't said yes to the job yet, so its crew are asked to hold the day (ADR 0150). */
  job: { name: string; notes: string; hold?: boolean }
  client: { name: string; contacts: readonly Contact[] } | null
  /** Null for a crew call that isn't for one phase. */
  phase: { name: string; start: string; end: string; notes: string } | null
  venue: Pick<Venue, 'name' | 'address' | 'notes' | 'contact'> | null
  contact: SheetPerson | null
  calls: readonly SheetCall[]
  people: ReadonlyMap<string, SheetPerson>
  /** The phase's own kit and the whole job's. */
  kit: readonly SheetKitLine[]
  /** The job's documents for the crew and its venue's (ADR 0196), the job's first. */
  documents?: readonly SheetDocument[]
  /** Who is reading, so their own line stands out; not for the office. */
  readerId?: string
  /** Who said they're running late, with the line to show (ADR 0028), already narrowed to what's still showing. */
  late?: readonly { personId: string; line: string }[]
  /** The vehicles on it (ADR 0047). */
  vans?: readonly SheetVan[]
}

export type CrewStatus = 'booked' | 'to confirm' | 'offered'

export interface SheetCrew {
  personId: string
  name: string
  /** Only for the office and the contact on the day. */
  phone?: string | null
  /** Only when not all the call's days. */
  days?: string
  status: CrewStatus
  me: boolean
  /** Running late, in the office's and the contact's words (ADR 0028); never on another crew member's sheet. */
  late?: string
}

export interface SheetCallView {
  id: string
  role: string
  /** Its department (ADR 0046), "Audio", for everyone; only when it has one. */
  department?: string
  /** The call time, or each day's own where they differ (ADR 0344): "07:30 on Fri 2 Oct, 09:00 on Sat 3 Oct". */
  callTime: string | null
  /** Only when not the phase's days. */
  days?: string
  details: string
  /** "working at height and IPAF", as it is now; for everyone, as the offer said it. Only when it needs any. */
  needs?: string
  crew: SheetCrew[]
  /** Places still to fill on its busiest day; not shown to crew. */
  toFind?: number
}

export interface CallSheet {
  reader: SheetReader
  job: string
  /**
   * The client hasn't said yes yet (ADR 0150): what the sheet says first, in the reader's words, so nobody reads a sheet
   * with their name on it as a booking. Only then.
   */
  hold?: string
  client: { name: string; contacts?: readonly Contact[] } | null
  phase: string
  days: string[]
  /** "Sat 3 Oct to Sun 4 Oct". */
  when: string
  /**
   * With who to ask for there (ADR 0119), for everyone: the venue's own person, whom crew ring at the door, as its
   * notes on access already are. Their number but never their email, which is the office's to use.
   */
  venue: { name: string; address: string; notes: string; map: string; contact?: { name: string; role: string; phone: string | null } } | null
  contact: { name: string; phone: string | null; me: boolean } | null
  notes: { job: string; phase: string }
  calls: SheetCallView[]
  /** By department; only for the office and the contact on the day. */
  kit?: { department: string; lines: { name: string; qty: number; note: string }[] }[]
  /** Everyone on it running late, by name; only for the office and the contact on the day, and only when there's someone. */
  late?: { name: string; phone: string | null; line: string }[]
  /**
   * The vehicles on it and who drives each (ADR 0047), for everyone: who
   * is driving is what the crew need to know to get there. Only when there
   * are some.
   */
  vans?: { name: string; days?: string; driver: string | null; notes: string; times?: string }[]
  /** The documents for the crew (ADR 0196), for everyone on it; only when there are some. */
  documents?: SheetDocument[]
}

const SHOWN: Record<SheetReader, readonly OfferStatus[]> = {
  office: ['confirmed', 'accepted', 'offered', 'countered'],
  contact: ['confirmed', 'accepted'],
  crew: ['confirmed'],
}

/** The address as typed, without its first line when that's just the venue's name again. */
function addressAfter(name: string, address: string): string {
  const lines = address.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines[0]?.toLowerCase() === name.trim().toLowerCase()) lines.shift()
  return lines.join('\n')
}

const statusOf = (s: OfferStatus): CrewStatus => (s === 'confirmed' ? 'booked' : s === 'accepted' ? 'to confirm' : 'offered')

/** The call time ahead of the role in a message or a run of show: "08:00 LX op", set apart where each day has its own. */
export const callLead = (c: Pick<SheetCallView, 'callTime'>) => (c.callTime ? `${c.callTime}${c.callTime.includes(' ') ? ': ' : ' '}` : '')

export function callSheet(input: SheetInput, reader: SheetReader): CallSheet {
  const calls = input.calls.filter((c) => c.status === 'open')
  const first = calls.reduce<string | undefined>((a, c) => (!a || c.start < a ? c.start : a), undefined)
  const last = calls.reduce<string | undefined>((a, c) => (!a || c.end > a ? c.end : a), undefined)
  const start = input.phase?.start ?? first
  const end = input.phase?.end ?? last
  const days = start && end ? eachDay(start, end) : []
  const phones = reader !== 'crew'
  // How late someone is, and why, is for the office and whoever runs the day, as numbers are.
  // The soonest first, so today's beats tomorrow's said the evening before.
  const lateBy = new Map<string, string>()
  if (reader !== 'crew') for (const l of input.late ?? []) if (!lateBy.has(l.personId)) lateBy.set(l.personId, l.line)

  const views: SheetCallView[] = calls
    .map((c) => {
      const callDays = eachDay(c.start, c.end)
      const crew = c.offers
        .filter((o) => SHOWN[reader].includes(o.status) || (o.personId === input.readerId && (o.status === 'accepted' || o.status === 'confirmed')))
        .map((o): SheetCrew => {
          const p = input.people.get(o.personId)
          const own = o.days.filter((d) => callDays.includes(d))
          return {
            personId: o.personId,
            name: p?.name ?? 'Someone',
            ...(phones ? { phone: p?.phone ?? null } : {}),
            ...(own.length && own.length !== callDays.length ? { days: daysLabel(own) } : {}),
            status: statusOf(o.status),
            me: o.personId === input.readerId,
            ...(lateBy.has(o.personId) && o.status !== 'offered' && o.status !== 'countered' ? { late: lateBy.get(o.personId) } : {}),
          }
        })
        .sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, 'en-IE'))
      const held = callDays.map((d) => c.offers.filter((o) => (o.status === 'accepted' || o.status === 'confirmed') && o.days.includes(d)).length)
      const toFind = Math.max(0, ...held.map((n) => c.needed - n))
      return {
        id: c.id,
        role: c.role,
        ...(c.department?.trim() ? { department: c.department.trim() } : {}),
        callTime: callTimeWords(c, callDays) || null,
        ...(c.start !== start || c.end !== end ? { days: daysLabel(callDays) } : {}),
        details: c.details.trim(),
        ...(tidyNeeds(c.needsCertificates).length ? { needs: needsLabel(tidyNeeds(c.needsCertificates)) } : {}),
        crew,
        ...(reader !== 'crew' ? { toFind } : {}),
      }
    })
    .sort((a, b) => (a.callTime ?? '99').localeCompare(b.callTime ?? '99') || a.role.localeCompare(b.role, 'en-IE'))

  const sheet: CallSheet = {
    reader,
    job: input.job.name,
    client: input.client ? { name: input.client.name, ...(reader === 'office' ? { contacts: input.client.contacts } : {}) } : null,
    phase: input.phase?.name ?? '',
    days,
    when: daysLabel(days),
    venue: input.venue
      ? {
          name: input.venue.name,
          address: addressAfter(input.venue.name, input.venue.address),
          notes: input.venue.notes.trim(),
          map: mapLink(input.venue),
          ...(input.venue.contact ? { contact: { name: input.venue.contact.name, role: input.venue.contact.role, phone: input.venue.contact.phone } } : {}),
        }
      : null,
    contact: input.contact ? { name: input.contact.name, phone: input.contact.phone, me: input.contact.id === input.readerId } : null,
    notes: { job: input.job.notes.trim(), phase: input.phase?.notes.trim() ?? '' },
    calls: views,
  }
  if (input.job.hold) {
    // To the crew it is about the days they hold themselves, which can be fewer than the sheet's; with no place of their own on it, the sheet's.
    const mine = new Set(
      calls.flatMap((c) => c.offers.filter((o) => o.personId === input.readerId && (o.status === 'accepted' || o.status === 'confirmed')).flatMap((o) => o.days.filter((d) => c.start <= d && d <= c.end)))
    )
    sheet.hold = reader === 'office' ? HOLD_WORDS.toOffice : HOLD_WORDS.toYou(mine.size || days.length)
  }
  const vans = (input.vans ?? [])
    .map((v) => ({ ...v, days: eachDay(v.start, v.end).filter((d) => !days.length || days.includes(d)) }))
    .filter((v) => v.days.length > 0)
    .sort((a, b) => a.days[0]!.localeCompare(b.days[0]!) || a.name.localeCompare(b.name, 'en-IE'))
  if (vans.length)
    sheet.vans = vans.map((v) => ({
      name: v.name,
      ...(v.days.length !== days.length ? { days: daysLabel(v.days) } : {}),
      driver: v.driver,
      notes: v.notes.trim(),
      ...(v.times ? { times: v.times } : {}),
    }))
  if (input.documents?.length) sheet.documents = [...input.documents]
  const late = new Map(views.flatMap((c) => c.crew.filter((p) => p.late).map((p) => [p.personId, { name: p.name, phone: p.phone ?? null, line: p.late! }])))
  if (late.size) sheet.late = [...late.values()].sort((a, b) => a.name.localeCompare(b.name, 'en-IE'))
  if (reader !== 'crew') {
    const byDept = new Map<Department, { name: string; qty: number; note: string }[]>()
    for (const l of input.kit) {
      const own = l.qty - l.subhireQty
      const note = l.subhireQty > 0 ? `${own > 0 ? `${own} ours, ` : ''}${l.subhireQty} from ${l.supplier || 'a supplier'}` : ''
      const lines = byDept.get(l.department) ?? []
      const same = lines.find((x) => x.name === l.name && !x.note && !note)
      if (same) same.qty += l.qty
      else lines.push({ name: l.name, qty: l.qty, note })
      byDept.set(l.department, lines)
    }
    sheet.kit = DEPARTMENTS.filter((d) => byDept.has(d)).map((d) => ({
      department: DEPARTMENT_LABELS[d],
      lines: byDept.get(d)!.sort((a, b) => a.name.localeCompare(b.name, 'en-IE')),
    }))
  }
  return sheet
}

/** "At the venue, ask for Aoife Byrne (Production manager) on 087 123 4567." The same words wherever the sheet is read. */
export function venueContactLine(c: { name: string; role: string; phone: string | null }): string {
  return `At the venue, ask for ${c.name}${c.role ? ` (${c.role})` : ''}${c.phone ? ` on ${c.phone}` : ''}.`
}

/**
 * The sheet as a message, to paste into a crew's WhatsApp group: what
 * everyone on it may see, whoever copies it, so never anyone's number but
 * the contact's.
 */
export function callSheetText(s: CallSheet): string {
  const lines: string[] = [`${s.job}${s.phase ? `: ${s.phase}` : ''}`, s.when]
  // Pasted where the crew read it, so in the words said to them, whoever copies it.
  if (s.hold) lines.push(HOLD_WORDS.toYou(s.days.length))
  if (s.venue) lines.push('', `At ${s.venue.name}${s.venue.address ? `, ${s.venue.address.replace(/\s*\r?\n\s*/g, ', ')}` : ''}`, s.venue.map)
  if (s.venue?.notes) lines.push(s.venue.notes)
  if (s.venue?.contact) lines.push(venueContactLine(s.venue.contact))
  if (s.contact) lines.push('', `On the day, ring ${s.contact.name}${s.contact.phone ? ` on ${s.contact.phone}` : ''}`)
  lines.push('')
  for (const c of s.calls) {
    const booked = c.crew.filter((p) => p.status === 'booked')
    lines.push(`${callLead(c)}${c.role}${c.days ? ` (${c.days})` : ''}${c.needs ? `, needs ${c.needs}` : ''}: ${booked.length ? booked.map((p) => p.name).join(', ') : 'to be confirmed'}`)
  }
  if (s.vans?.length) {
    lines.push('')
    for (const v of s.vans) lines.push(vanLine(v))
  }
  if (s.notes.phase) lines.push('', s.notes.phase)
  if (s.notes.job) lines.push('', s.notes.job)
  // A file opens through each person's own link, so the copy names it; a link goes as it is (ADR 0196).
  if (s.documents?.length) {
    lines.push('', 'Documents (on your call sheet):')
    for (const d of s.documents) lines.push(d.link && !d.file ? `${d.title}: ${d.link}` : d.title)
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * "Big Van (221-D-12345), Sat 3 Oct: Cian Murphy driving, leaves the warehouse about 06:15, back about 19:30", as the
 * sheet and its copy say it: the times are what a driver, and anyone after a lift, plans their morning by (user flows
 * of 24 November 2026, gap 5).
 */
export function vanLine(v: NonNullable<CallSheet['vans']>[number]): string {
  return `${v.name}${v.days ? `, ${v.days}` : ''}: ${v.driver ? `${v.driver} driving` : 'driver to be confirmed'}${v.times ? `, ${v.times}` : ''}${v.notes ? `. ${v.notes}` : ''}`
}

/** Sending someone the sheet on their private link, by WhatsApp, text or email. */
export function sheetMessage(p: { name: string; knownAs?: string | null }, s: Pick<CallSheet, 'job' | 'phase' | 'when'> & Partial<Pick<CallSheet, 'hold'>>, link: string): { text: string; subject: string } {
  const first = firstName(p)
  return {
    text: `Hi ${first}, here's the call sheet for ${s.job}${s.phase ? ` (${s.phase})` : ''}, ${s.when}: who's on, where, and who to ring on the day.${s.hold ? " It's to hold the day for now: the client hasn't said yes yet." : ''}\n${link}`,
    subject: `Call sheet: ${s.job}, ${s.when}`,
  }
}
