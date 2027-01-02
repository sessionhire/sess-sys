import { checkedOf, COMMAND_NAMES, commandSchemas, draftBase, newId, readFor, sameValue, type CommandInput, type CommandName, type Mutation, type View } from '@sh/shared'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { keepApplication } from '../src/applications/routes.ts'
import { dirStore } from '../src/backup/store.ts'
import type { Db } from '../src/db.ts'
import { company, day, m, ok, TRACKERS_KEY, person, phone, today, year, checks, leaveSpanFrom } from './company.ts'

/**
 * The device and the server can't drift (audit, 18 October 2026, finding
 * 26). Offline, a device lays each change it's waiting to send over its
 * copy, so the person sees it at once (shared/src/sync/*-view.ts); the
 * server applies the same command with its own handlers. Each case here
 * makes one change on a phone with no signal, keeps what every screen
 * would show, lets it sync, and checks the screens show the same once the
 * server's answer is in: what was shown as waiting is what was saved.
 *
 * Compared: every part of the view, records in full and the records they
 * point to by id, with what only a waiting change has (the `pending`
 * flags) and the clock (made at, saved at: the server's own) left out.
 * What the device can't know before the server answers, such as a new
 * private link or a label run's numbers, is named in the case.
 */

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** What says a change is still waiting: `pending`, `headsPending` and the like. */
const WAITING = /^pending|Pending$/

/** Ids a device makes afresh each time it works something out, for lines not saved yet: kit from the notes. */
const MADE_AFRESH = [/\.plan\.lines\.\d+\.id$/]

/**
 * Everything a screen could read of the view, as plain data: records in
 * full, and inside a record the records it points to by their id, which
 * are compared where they're listed themselves. A record listed only
 * inside another (an offer in its call, a line in a quote, a contact) is
 * walked in full there, so drift inside it can't hide behind its id
 * (audit, 20 October 2026, finding 108). Maps become their entries,
 * functions and the waiting flags are left out, and times are the server's.
 */
function shown(view: View, ignore: readonly string[] = []): unknown {
  const skip = new Set(['cursor', 'seen', 'problems', 'connection', ...ignore])
  const listed = listedIds(view)
  const walk = (v: unknown, inRecord: boolean, path: string): unknown => {
    if (typeof v === 'string') return ISO_TIME.test(v) ? '<time>' : v
    if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v
    if (v instanceof Map) return [...v.entries()].map(([k, x]) => [k, walk(x, inRecord, `${path}.${k}`)])
    if (v instanceof Set) return [...v].map((x, i) => walk(x, inRecord, `${path}.${i}`))
    if (Array.isArray(v)) return v.map((x, i) => walk(x, inRecord, `${path}.${i}`))
    const id = (v as { id?: unknown }).id
    if (inRecord && typeof id === 'string' && listed.has(id)) return `#${id}`
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(v).sort()) {
      if (skip.has(key) || WAITING.test(key) || MADE_AFRESH.some((re) => re.test(`${path}.${key}`))) continue
      const x = walk((v as Record<string, unknown>)[key], inRecord || typeof id === 'string', `${path}.${key}`)
      if (x !== undefined) out[key] = x
    }
    return out
  }
  return walk(view, false, '')
}

/** The ids of the records the view lists itself, outside any other record: the ones a record inside another can stand for by id. */
function listedIds(view: View): Set<string> {
  const ids = new Set<string>()
  const seen = new Set<object>()
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== 'object' || seen.has(v)) return
    seen.add(v)
    const id = (v as { id?: unknown }).id
    if (!(v instanceof Map) && !(v instanceof Set) && !Array.isArray(v) && typeof id === 'string') {
      ids.add(id)
      return
    }
    for (const x of v instanceof Map || v instanceof Set ? v.values() : Object.values(v)) walk(x)
  }
  walk(view)
  return ids
}

/** The paths at which two shown views differ, with each side. */
function differences(a: unknown, b: unknown, path = ''): string[] {
  if (Object.is(a, b)) return []
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b))
    return [`${path || '.'}: shown waiting ${JSON.stringify(a)?.slice(0, 300)}, saved ${JSON.stringify(b)?.slice(0, 300)}`]
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].flatMap((k) => differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`))
}

/** As the server tidies what's sent: spaces, capitals, and the order things were ticked in. */
const tidied = (v: unknown): unknown => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.map(tidied).sort() : v)

/**
 * The boxes a change set that the feed doesn't say back as they were sent. What someone else has changed since is told
 * from the feed (server/src/seen.ts), so a box that isn't there under the name shared/src/checked.ts gives it would be
 * saved over without a word (audit of 22 December 2026, finding 2).
 */
async function notReadBack(db: Db, k: Case): Promise<string[]> {
  const checked = checkedOf(k.name)
  if (!checked) return []
  const args = commandSchemas[k.name].parse(k.args) as Record<string, unknown>
  const sent = Object.keys(checked.fields).filter((f) => args[f] !== undefined && !k.leaves?.includes(f))
  if (!sent.length) return []
  const inFeed = async (entity: string, id: unknown) =>
    (
      await db.query<{ data: Record<string, unknown> | null }>(
        `SELECT c.data FROM changes c JOIN mutations m ON m.id = c.mutation_id WHERE m.name = $1 AND c.entity = $2 AND c.entity_id = $3 ORDER BY c.seq DESC LIMIT 1`,
        [k.name, entity, id]
      )
    ).rows[0]
  const record = await inFeed(checked.entity, checked.idOf ? checked.idOf(args) : args.id)
  if (!record) return [`${checked.entity}: not in the feed under the id the check looks for`]
  const read = readFor(checked, record.data, args)
  const other = checked.elsewhere?.({ ...record.data, ...args })
  const said = { ...read, ...(other ? { [other.field]: other.read((await inFeed(other.entity, other.id))?.data ?? {}) } : {}) } as Record<string, unknown>
  return sent.filter((f) => !sameValue(tidied(args[f]), tidied(said[f]))).map((f) => `${f}: sent ${JSON.stringify(args[f])}, and the feed says ${JSON.stringify(said[f])}`)
}

interface Case<N extends CommandName = CommandName> {
  name: N
  /** What it's checking, when one command has several. */
  as?: string
  args: CommandInput<N>
  /** Made on the server first, as the office would. */
  before?: Mutation[]
  /** Made on the same phone with no signal just before the change, so both wait together. */
  queued?: Mutation[]
  /** Applications to join sent from the Apply page first, by their ids (ADR 0190): one comes in by the page, not a command. */
  applied?: string[]
  /** Trackers' reports taken in after `before` (ADR 0107): a tracker is made only by reporting. */
  reports?: object[]
  /** Photos put on the Autumn Gala first, by their ids (ADR 0182): a photo is put up by sending its file, not by a command. */
  photos?: string[]
  /** 3D plans put on Northbank first, by their ids (ADR 0311): one is made by sending its file. Before `before`, so that can mark them. */
  plans?: string[]
  /** 360 photos put on the plan called hall first, by their ids (ADR 0337), as those are made by sending a file too. */
  sights?: string[]
  /** Fields only the server can fill in, left out of the comparison. */
  ignore?: string[]
  /** What it sends that the server leaves as it was, on purpose, so the feed won't say it back. */
  leaves?: string[]
  /** Drift found and not put right yet: each must still be there, so whoever fixes it takes it off. */
  known?: RegExp[]
}

const c = <N extends CommandName>(name: N, args: CommandInput<N>, more: Omit<Case<N>, 'name' | 'args'> = {}): Case => ({ name, args, ...more }) as Case

/**
 * One change made with no signal, then synced: what the device showed while
 * it waited, and what it shows once the server has applied it.
 */
const VENUE_FILE = Buffer.from(JSON.stringify({ format: 'letissier/venue', version: 1, venue: { id: 'a', name: 'Northbank', kind: 'plan' }, plan: [] }))
/** A 360 photo's place on a venue's plan. */
const SPOT = { id: 'mix', planId: 'hall', name: 'Mix position', at: [0, 9_000] as [number, number], up: 1.6, turn: 90, size: 1, note: 'Behind the desk', drawing: 'a' }
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])

async function run(k: Case) {
  const folder = k.photos || k.plans ? mkdtempSync(join(tmpdir(), 'sh-parity-')) : undefined
  const { app, db } = await company(folder ? { documentStore: dirStore(folder) } : {})
  for (const id of k.plans ?? []) {
    const q = new URLSearchParams({ client: 'office', owner: 'venue', ownerId: 'nb', kind: 'plan-3d', title: 'Main hall', link: '', crew: '0' })
    const res = await app.inject({ method: 'POST', url: `/api/attachments/${id}/file?${q}`, headers: { 'content-type': 'application/octet-stream' }, payload: VENUE_FILE })
    expect(res.statusCode, res.body).toBe(200)
  }
  for (const id of k.sights ?? []) {
    const { id: _, ...details } = { ...SPOT, kind: 'photo' }
    const res = await app.inject({ method: 'POST', url: `/api/venue-sights/${id}/file?${new URLSearchParams({ client: 'office', details: JSON.stringify(details) })}`, headers: { 'content-type': 'application/octet-stream' }, payload: JPEG })
    expect(res.statusCode, res.body).toBe(200)
  }
  if (k.before?.length) await ok(app, ...k.before)
  for (const id of k.applied ?? [])
    await keepApplication(db, { firstName: id, lastName: 'Byrne', email: `${id}@example.ie`, phone: '+353871234567', department: 'Lighting', skills: ['LX op'], dayRateCents: 24000, tradesAs: 'sole-trader', basedIn: 'Cork', about: 'Three summers of festivals.' }, id)
  for (const id of k.photos ?? []) {
    const q = new URLSearchParams({ client: 'office', jobId: 'gala', caption: 'Main stage', tags: '["Stage"]', thumb: String(JPEG.length), width: '2560', height: '1707' })
    const res = await app.inject({ method: 'POST', url: `/api/job-photos/${id}?${q}`, headers: { 'content-type': 'application/octet-stream' }, payload: Buffer.concat([JPEG, JPEG]) })
    expect(res.statusCode, res.body).toBe(200)
  }
  for (const payload of k.reports ?? []) {
    const res = await app.inject({ method: 'POST', url: '/api/trackers/digital-matter', headers: { authorization: `Bearer ${TRACKERS_KEY}` }, payload })
    expect(res.statusCode, res.body).toBe(200)
  }
  const { client, signal } = await phone(app)
  signal.on = false
  for (const q of k.queued ?? []) await client.mutate(q.name, q.args as never)
  await client.mutate(k.name, k.args as never)
  const waiting = shown(client.view(), k.ignore)
  signal.on = true
  await client.sync()
  await client.sync()
  expect(client.view().problems.map((p) => p.reason.message), 'the server turned it down').toEqual([])
  expect(client.view().pendingCount).toBe(0)
  const saved = shown(client.view(), k.ignore)
  const drift = [...differences(waiting, saved), ...(await notReadBack(db, k))]
  for (const re of k.known ?? []) expect(drift.some((d) => re.test(d.split(':')[0]!)), `known drift ${re} is gone: take it off the case`).toBe(true)
  return drift.filter((d) => !(k.known ?? []).some((re) => re.test(d.split(':')[0]!)))
}

/**
 * Drift: a crew call keeps its own copy of its job's name, its phase's and
 * its venue's (name and address), which the server writes from the job when
 * the call is made and again when the job, phase or venue changes. The
 * device shows the call's words as sent, and as they were, until it syncs;
 * so does each person's Worked list, built from them.
 */
const CALL_NAMES = /^\.crew\.calls\.\d+\.(project|phase|venue)$|\.worked\.\d+\.name$/

/** A quote for the gala's PA over its six days, and two days more put on the job. */
const PA_QUOTE = { id: 'q2', projectId: 'gala', lines: [{ id: 'l1', kind: 'kit' as const, what: 'd&b Y10P', ref: 'pa', group: 'Audio', qty: 2, days: 6, unitCents: 4500, vat: '23' as const }], discountPct: 0, notes: '' }
const RIGGING = {
  id: 'r1', planId: 'hall', kind: 'rigging' as const, name: 'R1', points: [[25_000.5, 9_000]] as [number, number][], height: 7.5, loadKg: 500, source: 'House rigging plan', supply: '', width: null, high: null, note: '', drawing: 'a',
}
const LAID = {
  id: 's1', projectId: 'gala', planId: 'hall', kind: 'screen' as const, name: 'Main screen', at: [12_000, 4_000.5] as [number, number], up: 1.2, turn: 0, width: 6, height: 3.5, depth: 0.1, hung: true,
  weightKg: 640, hangsFrom: ['r1'], cols: 12, rows: 7, lineId: 'l1', note: '', drawing: 'a',
}
/** A PA hang that is a line array (ADR 0343), and the same as an app from before there were any sends it: with nothing said of its boxes. */
const HANG = {
  ...LAID, id: 'h1', kind: 'speaker' as const, name: 'Left hang', up: 5, width: 1.1, height: 1.44, depth: 0.57, weightKg: 305, cols: null, rows: null, lineId: null,
  array: { box: 'J' as const, boxes: ['J8', 'J8', 'J8', 'J12'], splays: [0, 1, 2], tilt: 2 },
}
const { array: _boxes, ...HANG_BEFORE } = HANG
/** Seats that rise towards the back (ADR 0347), and the same as an app from before they could sends them. */
const RAKED = { ...LAID, id: 'st1', kind: 'seats' as const, name: 'Stalls', up: 0, width: 20, height: 0.9, depth: 27, hung: false, weightKg: null, hangsFrom: [], cols: null, rows: null, lineId: null, rise: 5.4 }
const { rise: _rise, ...RAKED_BEFORE } = RAKED
/** A hang of three boxes, as it's typed in from a design. */
const FLY = {
  id: 'hang', jobId: 'gala', name: 'Main left', design: 'Rigging plot v1', box: 'J' as const, boxes: ['J8', 'J8', 'J12'], splays: [1, 3],
  frame: 'J Flying frame, hole 7', frameAngle: 2.5, top: 9.2, bottom: null, weightKg: 245, points: [{ name: 'Front', loadKg: 140 }, { name: 'Rear', loadKg: null }], note: '',
}
const TICKED = '2026-01-02T09:00:00.000Z'
const LOAD_OUT = { id: 'out', projectId: 'gala', name: 'Load out', start: day(6), end: day(7), venueId: 'nb', notes: '' }
const DELIVERY = { id: 'd1', kind: 'other' as const, what: 'Delivery', ref: null, group: '', qty: 1, days: 1, unitCents: 15000, vat: '13.5' as const }

const TRACKERS_ON = [m('trackers.use', { on: true }), m('trackers.home', { home: { lat: 53.3249, lng: -6.3368 }, radiusM: 300 })]
const REPORT = { date: new Date().toISOString(), device: { sn: '416581', imei: '351234567890123' }, sqn: 1, reason: 1, lat: 53.325, lng: -6.337, posAcc: 20, analogues: [{ id: 1, val: 3600 }] }

/** The crew chief's call over two days, with room for Eimear beside Aoife, offered both. */
const twoPlaces = [m('call.update', { id: 'chief', needed: 2 }), m('offer.send', { id: 'eimear-chief', callId: 'chief', personId: 'eimear', override: false })]
/** Her Yes in Google to the first day only (ADR 0152). */
const saidYesToOne = m('offer.respond', { id: 'eimear-chief', answer: 'accept', days: [day(3)], asked: [day(4)], note: '' })
/** The gala cancelled, its crew calls with it, then set going again (ADR 0164). */
const stoppedAndGoing = [m('project.update', { id: 'gala', status: 'cancelled' }), m('project.update', { id: 'gala', status: 'confirmed' })]
/** The gala cancelled from Cancel this job, what it sends waiting (ADR 0220), and the gala as it was, which Undo puts back. */
const stoppedToUndo = m('project.update', { id: 'gala', status: 'cancelled', officeNotes: 'Cancelled Mon 30 Nov: The venue double-booked', waits: true })
const galaAsItWas = {
  id: 'gala',
  status: 'confirmed' as const,
  officeNotes: '',
  calls: ['sound', 'chief', 'now'],
  offers: [
    { id: 'eimear-sound', status: 'offered' as const, asked: [] },
    { id: 'dara-sound', status: 'confirmed' as const, asked: [] },
    { id: 'aoife-chief', status: 'confirmed' as const, asked: [] },
    { id: 'dara-now', status: 'confirmed' as const, asked: [] },
  ],
}

const CASES: Case[] = [
  // People and crew.
  c('person.upsert', { id: 'dara', name: 'Dara Quinn', kind: 'freelancer', email: 'dara@example.ie', phone: '+353861111111', skills: ['Audio', 'LX'], dayRateCents: 35000, notes: 'Prefers mornings', department: 'audio', level: 4, knownAs: 'D' }, { as: 'an edit' }),
  c('person.upsert', { id: 'niamh', name: 'Niamh Walsh', kind: 'freelancer', email: 'niamh@example.com', phone: null, skills: [], dayRateCents: null, notes: '' }, { as: 'someone new', ignore: ['linkToken'] }),
  c('person.level', { id: 'eimear', level: 5 }),
  c('person.grade', { id: 'dara', skill: 'audio', grade: 4 }),
  c('person.skill', { id: 'dara', skill: 'Rigger' }),
  c('person.role', { id: 'aoife', role: 'office' }),
  c('person.archive', { id: 'eimear', archived: true }, { before: [m('offer.cancel', { id: 'eimear-sound' })] }),
  c('person.contact', { id: 'eimear', phone: '+353869999999' }),
  c('person.whatsapp', { id: 'eimear', on: false }),
  c('unavailability.add', { id: newId(), personId: 'dara', start: day(12), end: day(13), note: 'Wedding' }),
  c('unavailability.remove', { id: 'away' }),
  c('call.create', { id: 'lx', projectId: 'gala', phaseId: 'show', project: 'Autumn Gala', phase: 'Show', venue: 'Northbank', role: 'LX op', start: day(5), end: day(5), callTime: '09:00', needed: 1, dayRateCents: 30000, details: 'Bring a torch', replyBy: day(2), department: 'lighting' }, { known: [CALL_NAMES] }),
  c('call.update', { id: 'sound', needed: 3, callTime: '07:30', details: 'Load in at the back' }),
  c('call.cancel', { id: 'chief' }, { before: [m('offer.cancel', { id: 'aoife-chief' })] }),
  // A job cancelled takes its crew, marked with the day, and they can be asked for again once it's going again (ADR 0164).
  c('project.update', { id: 'gala', status: 'cancelled' }, { as: 'cancelled, its crew with it' }),
  // Cancelled from Cancel this job, what it sends waits, and Undo puts it all back meanwhile (ADR 0220).
  c('project.update', { id: 'gala', status: 'cancelled', waits: true }, { as: 'cancelled from Cancel this job, what it sends waiting' }),
  c('project.undoStop', galaAsItWas, { before: [stoppedToUndo] }),
  c('project.undoStop', galaAsItWas, { as: 'cancelled and undone with no signal', queued: [stoppedToUndo] }),
  c('call.reopen', { id: 'sound' }, { before: [...stoppedAndGoing] }),
  c('call.reopen', { id: 'sound' }, { as: 'cancelled, going again and asked for again with no signal', queued: [...stoppedAndGoing] }),
  c('phase.update', { id: 'show', start: day(6), end: day(6) }, { as: 'a day later while its job is cancelled, its crew call with it', before: [stoppedAndGoing[0]!] }),
  c('call.department', { ids: ['sound', 'chief'], department: 'audio' }),
  c('offer.send', { id: 'cian-sound', callId: 'sound', personId: 'cian', override: false }),
  c('offer.respond', { id: 'eimear-sound', answer: 'accept', days: null, note: 'See you there' }, { as: 'accepted' }),
  c('offer.respond', { id: 'eimear-sound', answer: 'decline', note: 'Away' }, { as: 'declined' }),
  c('offer.respond', { id: 'eimear-sound', answer: 'counter', counterRateCents: 36000, days: null, note: '' }, { as: 'countered' }),
  c('offer.respond', { id: 'dara-sound', answer: 'pullOut', note: 'Sick' }, { as: "can't make it" }),
  c('offer.confirm', { id: 'eimear-sound' }, { before: [m('offer.respond', { id: 'eimear-sound', answer: 'accept', days: null, note: '' })] }),
  c('offer.confirm', { id: 'eimear-sound' }, { as: 'a counter noted and agreed with no signal', queued: [m('offer.respond', { id: 'eimear-sound', answer: 'counter', counterRateCents: 36000, days: null, note: 'Long days' })] }),
  // A Yes in Google counts for its own day, and the days it didn't answer stay asked (ADR 0152).
  c('offer.respond', { id: 'eimear-chief', answer: 'accept', days: [day(3)], asked: [day(4)], note: '' }, { as: 'a yes to one day, with the other still asked', before: twoPlaces }),
  c('offer.respond', { id: 'eimear-chief', answer: 'undecided', days: [day(4)], note: '' }, { as: 'a no to the day said yes to, with the other still asked', before: [...twoPlaces, saidYesToOne] }),
  c('offer.confirm', { id: 'eimear-chief' }, { as: 'a yes with a day still asked', before: [...twoPlaces, saidYesToOne] }),
  c('phase.update', { id: 'build', start: day(4), end: day(5), moveCrew: true }, { as: 'a day later, with a day still asked of someone', before: [...twoPlaces, saidYesToOne] }),
  // Saying no to a rate keeps the offer, at the rate offered, for every day.
  c('offer.refuse', { id: 'eimear-sound' }, { before: [m('offer.respond', { id: 'eimear-sound', answer: 'counter', counterRateCents: 36000, days: null, note: '' })] }),
  c('offer.refuse', { id: 'eimear-sound' }, { as: 'a rate noted and said no to with no signal', queued: [m('offer.respond', { id: 'eimear-sound', answer: 'counter', counterRateCents: 36000, days: null, note: '' })] }),
  c('offer.cancel', { id: 'eimear-sound' }),
  // Undo just after Offer takes it back as if never made, and its WhatsApp with it (ADR 0162).
  c('offer.undo', { id: 'cian-sound' }, { before: [m('offer.send', { id: 'cian-sound', callId: 'sound', personId: 'cian', override: false })] }),
  c('offer.undo', { id: 'cian-sound' }, { as: 'offered and undone with no signal', queued: [m('offer.send', { id: 'cian-sound', callId: 'sound', personId: 'cian', override: false })] }),
  c('offer.seen', { id: 'eimear-sound' }, { before: [m('offer.respond', { id: 'eimear-sound', answer: 'decline', note: '' })] }),
  // A No on Google to a booked day, noted with them kept booked (27 November 2026).
  c('offer.seen', { id: 'eimear-sound', days: [day(3)] }, { as: 'a booked No noted', before: [m('offer.respond', { id: 'eimear-sound', answer: 'accept', days: null, note: '' }), m('offer.confirm', { id: 'eimear-sound' })] }),
  c('person.merge', { id: 'dara', from: ['niamh'] }, { before: [person('niamh', 'Dara Q', 'freelancer', { email: 'dq@example.com' })] }),
  c('person.mainEmail', { id: 'dara', email: 'dq@example.com' }, { before: [person('niamh', 'Dara Q', 'freelancer', { email: 'dq@example.com' }), m('person.merge', { id: 'dara', from: ['niamh'] })] }),

  // Jobs.
  c('client.upsert', { id: 'bw', name: 'Brightwater Events Ltd', contacts: [{ name: 'Orla Byrne', role: 'Producer', email: 'orla@example.com', phone: '+35315550000' }], notes: 'Pays in 30 days' }),
  c('venue.upsert', { id: 'nb', name: 'Northbank Centre', address: 'North Wall Quay, Dublin 1', notes: 'Dock at the back' }, { known: [CALL_NAMES] }),
  c('venue.pin', { id: 'nb', pin: { lat: 53.3478, lng: -6.2297 } }),
  // The server writes the defaults a device leaves out; every reader goes through kindOf and kitDaysOf, which give the same.
  c('project.create', { id: 'new', name: 'Winter Ball', clientId: 'bw', venueId: 'nb', status: 'enquiry', notes: '' }, { ignore: ['kind', 'prepDays', 'returnDays'] }),
  c('project.update', { id: 'gala', name: 'Autumn Gala 2026', status: 'quoted', notes: 'Black tie' }, { known: [CALL_NAMES] }),
  c('project.update', { id: 'gala', prepDays: 2, returnDays: 0 }, { as: 'days to get kit ready' }),
  c('project.update', { id: 'gala', officeNotes: 'Pays late: chase the deposit' }, { as: 'office notes' }),
  c('project.update', { id: 'gala', cabled: [{ line: 'head', panel: 'nt39', cols: 16, rows: 7, stands: 'hung', nth: 1, like: 1, of: 2, data: 'left' }, { line: 'floor', panel: 'nt39', cols: 4, rows: 4, stands: 'ground', nth: 1, like: 1, of: 2, power: 'fewest' }] }, { as: 'its LED screens cabled the office’s way' }),
  c('project.update', { id: 'gala', cabled: [] }, { as: 'its LED screens back to the plan’s own cabling', before: [m('project.update', { id: 'gala', cabled: [{ line: 'head', panel: 'nt39', cols: 16, rows: 7, stands: 'hung', nth: 1, like: 1, of: 1, data: 'left', power: 'bottom' }] })] }),
  c('project.update', { id: 'gala', kind: 'hire', hire: { handover: 'delivery', outTime: '09:00', backTime: '18:00', address: 'Ballybrit, Galway', pin: { lat: 53.2985, lng: -8.9839 } } }, { as: 'a dry hire delivered' }),
  c('phase.add', { id: 'out', projectId: 'gala', name: 'Load out', start: day(6), end: day(6), venueId: 'nb', notes: '' }),
  c('phase.update', { id: 'show', name: 'Show day', start: day(6), end: day(6), moveCrew: true }, { known: [CALL_NAMES] }),
  c('phase.remove', { id: 'launch' }),
  c('project.merge', { id: 'gala', from: ['dup'], name: 'Autumn Gala' }, {
    before: [m('project.create', { id: 'dup', name: 'Autumn Gala (2)', clientId: 'bw', venueId: null, status: 'confirmed', notes: '' }), m('phase.add', { id: 'dupday', projectId: 'dup', name: 'Prep', start: day(2), end: day(2), venueId: null, notes: '' })],
  }),

  // Stock.
  c('model.create', { id: 'sharpy', name: 'Clay Paky Sharpy', department: 'lighting', category: 'Moving heads', tracking: 'serialised', isCase: false, valueCents: 400000, notes: '' }),
  // Add products (ADR 0203).
  c('model.add', { id: 'sm58', name: 'Shure SM58', department: 'audio', category: 'Microphones', tracking: 'serialised', isCase: false, valueCents: 11000, notes: '', patMonths: null, aliases: ['58'], weightKg: 0.3, lengthM: null }),
  c('model.add', { id: 'nl4', name: 'NL4 cable', department: 'audio', category: 'Cables', tracking: 'bulk', isCase: false, valueCents: null, notes: '', lengthM: 10, patMonths: null }, { as: 'a cable by length' }),
  c('model.checked', { id: 'xlr' }),
  c('model.finished', { id: 'xlr' }),
  c('model.fill', { id: 'y10p', category: 'Speakers', weightKg: 12.4, powerW: 200, aliases: ['Y10', 'Y10P'] }, { as: 'filled in where it had nothing' }),
  c('model.update', { id: 'xlr', name: 'XLR 10m', category: 'Cable', valueCents: 1500 }),
  c('model.remove', { id: 'unused' }, { before: [m('model.create', { id: 'unused', name: 'Old desk', department: 'audio', category: 'Desks', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })] }),
  c('model.mistake', { id: 'unused' }, { before: [m('model.create', { id: 'unused', name: 'Old desk', department: 'audio', category: 'Desks', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })] }),
  // Two that look alike, said not to be the same product (ADR 0231).
  c('model.notSame', { id: 'xlr', other: 'y10p' }),
  // A category renamed on every product in it, however each wrote it (ADR 0265).
  c('category.rename', { from: 'Pipe & Drpae', to: 'Pipe & Drape' }, {
    before: [
      m('model.create', { id: 'drape1', name: 'Pipe & Drape Black', department: 'staging', category: 'Pipe & Drpae', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }),
      m('model.create', { id: 'drape2', name: 'Pipe & Drape White', department: 'staging', category: 'pipe & drpae', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }),
      m('model.create', { id: 'drape3', name: 'Drape bases', department: 'staging', category: 'Pipe & Drape', tracking: 'bulk', isCase: false, valueCents: null, notes: '' }),
    ],
  }),
  // Racks (ADR 0074).
  c('model.create', { id: 'monrack', name: 'Monitor rack', department: 'audio', category: 'Racks', tracking: 'serialised', isCase: true, isRack: true, code: 'RK-MON', units: 12, depthMm: 450, weightKg: 18.25, powerW: null, valueCents: null, notes: '' }, { as: 'a rack' }),
  c('model.update', { id: 'rack', isRack: true, units: 12, depthMm: 500, code: ' RK-AMP ' }, { as: 'made a rack, its kit no longer free on its own' }),
  c('model.update', { id: 'y10p', units: 2, depthMm: 300, weightKg: 12.4, powerW: 0 }, { as: 'a size' }),
  c('rackSlot.set', { id: 's1', rackId: 'rack', modelId: 'y10p', top: 3, side: 'front', qty: 1, notes: ' Top ' }, { as: 'on the rails', before: [m('model.update', { id: 'rack', isRack: true, units: 4 })] }),
  c('rackSlot.set', { id: 's2', rackId: 'rack', modelId: 'xlr', top: null, side: 'front', qty: 6, notes: '' }, { as: 'loose', before: [m('model.update', { id: 'rack', isRack: true })] }),
  c('rackSlot.set', { id: 's3', rackId: 'rack', modelId: 'y10p', top: 2, side: 'front', qty: 1, notes: '', across: 'right', label: ' Mon 1 ', group: ' Monitors ', colour: 'green' }, { as: 'labelled across', before: [m('model.update', { id: 'rack', isRack: true, units: 4 }), m('model.update', { id: 'y10p', rackMount: true, units: 1, rackWidth: 'half' })] }),
  c('rackSlot.set', { id: 's4', rackId: 'rack', modelId: 'xlr', top: null, side: 'front', qty: 4, notes: '', inSlotId: 'dr' }, { as: 'in a drawer', before: [m('model.update', { id: 'rack', isRack: true, units: 4 }), m('model.create', { id: 'drw', name: 'Drawer', department: 'audio', category: 'Rack parts', tracking: 'bulk', isCase: false, valueCents: null, notes: '', rackMount: true, units: 2, rackPart: 'drawer' }), m('rackSlot.set', { id: 'dr', rackId: 'rack', modelId: 'drw', top: 3, side: 'front', qty: 1, notes: '' })] }),
  c('rackSlot.remove', { id: 's1' }, { before: [m('model.update', { id: 'rack', isRack: true }), m('rackSlot.set', { id: 's1', rackId: 'rack', modelId: 'y10p', top: 1, side: 'rear', qty: 1, notes: '' })] }),
  // Dry hire stock (ADR 0075).
  c('model.create', { id: 'haze', name: 'MDG ATMe', department: 'lighting', category: 'Haze', tracking: 'serialised', isCase: false, dryHire: true, supplier: ' PRG ', hireDayCents: 4500, valueCents: 350000, notes: '' }, { as: 'dry hire' }),
  c('model.update', { id: 'unused', dryHire: true, supplier: 'Stage Hire Co' }, { as: 'made dry hire', before: [m('model.create', { id: 'unused', name: 'Old desk', department: 'audio', category: 'Desks', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })] }),
  c('kit.add', { id: 'hazer', projectId: 'gala', phaseId: null, modelId: 'haze', qty: 2, subhireQty: 0, supplier: '', notes: '' }, { as: 'dry hire, never short', before: [m('model.create', { id: 'haze', name: 'MDG ATMe', department: 'lighting', category: 'Haze', tracking: 'serialised', isCase: false, dryHire: true, supplier: 'PRG', hireDayCents: null, valueCents: null, notes: '' })] }),
  c('model.create', { id: 'xta', name: 'XTA DP448', department: 'audio', category: 'Processing', tracking: 'serialised', isCase: false, valueCents: null, notes: '', rackMount: true, units: 1, rackWidth: 'half', depthMm: 300 }, { as: 'rack-mount' }),
  c('model.create', { id: 'fx', name: 'FX rack', department: 'audio', category: 'Racks', tracking: 'serialised', isCase: true, isRack: true, valueCents: null, notes: '', units: 8, depthMm: 500, caseWidthMm: 600, caseHeightMm: 520, caseDepthMm: 650, castors: true, powerLimitA: 16 }, { as: 'a rack case' }),
  c('model.create', { id: 'bl', name: '1U blank', department: 'audio', category: 'Rack parts', tracking: 'bulk', isCase: false, valueCents: null, notes: '', rackMount: true, units: 1, rackPart: 'blank' }, { as: 'a rack part' }),
  c('model.update', { id: 'unused', rackMount: true, units: 1, rackPart: 'vent' }, { as: 'made a rack part', before: [m('model.create', { id: 'unused', name: 'Old vent', department: 'audio', category: 'Rack parts', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })] }),
  c('model.update', { id: 'unused', rackMount: true, units: 2, rackWidth: 'third' }, { as: 'made rack-mount', before: [m('model.create', { id: 'unused', name: 'Old desk', department: 'audio', category: 'Desks', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })] }),
  c('place.upsert', { id: 'van-shelf', name: 'Van shelf', notes: '' }),
  c('place.upsert', { id: 'van-shelf', name: '  Van shelf ', notes: ' Top ' }, { as: 'untidy text' }),
  c('place.remove', { id: 'bay' }),
  c('asset.add', { id: 'a3', modelId: 'y10p', number: 'SH-000004', serial: 'Y3', placeId: 'bay', caseId: null, notes: '', fromCount: false }),
  c('asset.update', { id: 'a1', serial: 'Y1-B', notes: 'New grille' }),
  c('asset.update', { id: 'a1', serial: ' Y1-B ', notes: 'New grille  ' }, { as: 'untidy text' }),
  c('asset.move', { id: 'a1', placeId: null, caseId: 'r1' }, { as: 'into a case' }),
  c('asset.move', { id: 'a1', placeId: 'bay', caseId: null }, { as: 'to a place' }),
  c('asset.relabel', { id: 'a1', number: 'SH-000009' }),
  c('asset.retire', { id: 'a2', reason: 'scrapped', note: 'Beyond repair' }),
  c('asset.reinstate', { id: 'a2' }, { before: [m('asset.retire', { id: 'a2', reason: 'lost', note: '' })] }),
  c('stock.set', { modelId: 'xlr', placeId: 'bay', caseId: null, qty: 5 }),
  c('stock.move', { modelId: 'xlr', fromPlaceId: 'wh', fromCaseId: null, toPlaceId: 'bay', toCaseId: null, qty: 4 }),

  // Kit on jobs, and from the notes.
  c('kit.add', { id: 'more', projectId: 'gala', phaseId: 'build', modelId: 'y10p', qty: 1, subhireQty: 0, supplier: '', notes: '' }),
  c('kit.add', { id: 'short', projectId: 'gala', phaseId: null, modelId: 'y10p', qty: 6, subhireQty: 2, supplier: ' PRG ', notes: 'Side fill' }, { as: 'short, some subhired' }),
  c('kit.update', { id: 'pa', qty: 3, phaseId: 'show', supplier: 'PRG', subhireQty: 1 }),
  c('kit.remove', { id: 'cables' }),
  c('kit.fromNotes', {
    jobs: [{ projectId: 'enq', sum: 'set below', lines: [{ id: 'n1', phaseId: null, modelId: 'y10p', qty: 4, notes: '' }, { id: 'n2', phaseId: null, modelId: 'xlr', qty: 10, notes: '' }] }],
    names: [{ text: 'Mystery haze machine', modelId: null }],
  }),

  // Labels, moves, faults and inspections.
  // The numbers are the server's to give out (ADR 0015): a device shows the run without them, and the next free number as it knew it.
  c('labels.reserve', { id: 'run2', count: 5, name: 'Cases', notes: '' }, { ignore: ['first', 'firstNumber', 'lastNumber', 'next'] }),
  c('labels.update', { id: 'run1', name: 'Speakers and subs', notes: 'Roll 2' }),
  c('labels.printed', { id: 'run1', upTo: 3 }),
  c('labels.cancel', { id: 'run1' }),
  c('move.record', { id: newId(), projectId: 'gala', direction: 'out', assetId: 'a1', modelId: 'y10p', qty: 1, at: new Date().toISOString() }, { as: 'an item out' }),
  c('move.record', { id: newId(), projectId: 'gala', direction: 'out', assetId: null, modelId: 'xlr', qty: 6, at: new Date().toISOString() }, { as: 'counted kit out' }),
  c('fault.report', { id: 'f2', kind: 'missing', assetId: null, modelId: 'xlr', qty: 2, projectId: 'gala', usable: false, note: 'Not back from the gala', at: new Date().toISOString() }),
  c('fault.update', { id: 'f1', usable: false, note: 'Grille dented, cone torn', repair: 'Sent to d&b' }),
  c('fault.update', { id: 'f1', usable: false, note: '  Grille dented ', repair: ' Sent to d&b ' }, { as: 'untidy text' }),
  c('fault.close', { id: 'f1', outcome: 'fixed', at: new Date().toISOString() }),
  c('inspection.record', { id: newId(), assetId: 'a1', kind: 'pat', passed: true, at: new Date().toISOString(), by: 'Cian', note: '' }),
  c('inspection.record', { id: newId(), assetId: 'a1', kind: 'pat', passed: false, at: new Date().toISOString(), by: 'Cian', note: 'Earth fault' }, { as: 'failed' }),
  // Certificates on items (ADR 0094).
  c('itemCertificate.save', { id: 'pat-cert', kind: 'pat', title: 'PAT certificate', day: today, expires: null, assetIds: ['a1'], link: 'https://example.com/pat' }),
  c('itemCertificate.remove', { id: 'pat-cert' }, { before: [m('itemCertificate.save', { id: 'pat-cert', kind: 'pat', title: 'PAT certificate', day: today, expires: null, assetIds: ['a1'], link: 'https://example.com/pat' })] }),
  // Trackers (ADR 0107): one reporting from the warehouse, with trackers on and the warehouse on the map.
  c('trackers.use', { on: true }),
  c('trackers.home', { home: { lat: 53.3249, lng: -6.3368 }, radiusM: 250 }, { before: TRACKERS_ON, reports: [REPORT] }),
  // The warehouse's address (ADR 0180), from Admin › Company, then a change that leaves it out and keeps it.
  c('trackers.home', { home: { lat: 53.3249, lng: -6.3368 }, radiusM: 300, address: ' Unit 4, Park West\nDublin 12 ' }, { as: 'with its address' }),
  c('trackers.home', { home: null, radiusM: 300 }, { as: 'keeping its address', before: [m('trackers.home', { home: { lat: 53.3249, lng: -6.3368 }, radiusM: 300, address: 'Unit 4, Park West' })] }),
  c('tracker.attach', { id: 'digital-matter:416581', assetId: 'a1' }, { before: TRACKERS_ON, reports: [REPORT] }),
  c('tracker.attach', { id: 'digital-matter:416581', assetId: null }, { as: 'taken off', before: TRACKERS_ON, reports: [REPORT], queued: [m('tracker.attach', { id: 'digital-matter:416581', assetId: 'a1' })] }),
  c('tracker.name', { id: 'digital-matter:416581', name: ' Desk case ' }, { before: TRACKERS_ON, reports: [REPORT] }),
  c('tracker.archive', { id: 'digital-matter:416581', archived: true }, { before: TRACKERS_ON, reports: [REPORT] }),
  // Who's counting where (ADR 0177): a count begun, and one discarded.
  c('count.begin', { id: 'cs1', placeId: 'wh', caseId: null, by: 'cian', startedAt: new Date().toISOString() }),
  c('count.end', { id: 'cs1' }, { before: [m('count.begin', { id: 'cs1', placeId: 'wh', caseId: null, by: 'cian', startedAt: new Date().toISOString() })] }),
  c('count.record', {
    id: newId(),
    placeId: 'wh',
    caseId: null,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    by: 'cian',
    items: [
      { assetId: 'a1', said: 'found', scanned: true },
      { assetId: 'a2', said: 'not-found', scanned: false },
    ],
    unknown: [],
    products: [{ modelId: 'xlr', recorded: 20, counted: 18, away: 0 }],
    summary: { expected: 3, found: 1, notFound: 1, elsewhere: 0, unexpected: 0, uncounted: 1, short: 2, over: 0 },
  }),

  // Timesheets.
  c('timesheet.send', { id: 'dara-then', days: [day(-3)], extras: [], note: 'Only the first day' }),
  c('timesheet.approve', { id: 'dara-then', days: [day(-3), day(-2)], dayRateCents: 32000, extras: [{ what: 'Parking', cents: 1500 }], officeNote: '' }),
  c('timesheet.reopen', { id: 'dara-then' }, { before: [m('timesheet.approve', { id: 'dara-then', days: [day(-3), day(-2)], dayRateCents: 32000, extras: [], officeNote: '' })] }),

  // The office.
  c('office.update', { name: 'Session Hire', phone: '+35315551234', email: 'office@sessionhire.com' }),
  // The company's details for quotes (ADR 0181): with no office row yet, then over one, clearing what's left empty.
  c('company.details', { tradingName: null, legalName: ' Session Hire Productions Limited ', croNumber: '612345', registeredAddress: 'Unit 4\nDublin 12', directors: 'Aoife Byrne', vatNumber: ' IE 1234567T ', address: '' }),
  c('company.details', { tradingName: 'Session Hire', legalName: null, croNumber: null, registeredAddress: null, directors: null, vatNumber: null, address: 'Unit 9\nDublin 24' }, { as: 'over the office', before: [m('office.update', { name: 'Session Hire', phone: '+35315551234', email: 'office@sessionhire.com', vatNumber: 'IE 1234567T' })] }),
  c('reading.heads', { rates: true }),
  c('messages.prompt', { on: false }),
  c('timesheets.use', { on: true }),
  c('assistant.use', { on: true }),
  c('links.check', { on: true }),
  c('links.signIn', { on: true }),
  c('whatsapp.use', { mode: 'test', testTo: ['+353 87 123 4567'] }),
  c('cables.printer', { address: '192.168.1.60' }),
  c('cables.colours', { colours: [{ upToM: 2, colour: 'red' }, { upToM: 10, colour: 'green' }] }),
  c('logo.blackWhite', { on: true }),
  c('applications.use', { on: true }),
  c('applications.email', { on: true }),
  c('applications.ppsn', { on: false }),
  c('use.record', { on: false }),
  c('push.use', { on: true }),
  c('push.dayCards', { on: true }),

  // Applications to join (ADR 0190).
  c('application.take', { id: 'fionn', personId: 'fionn-byrne' }, { applied: ['fionn', 'saoirse'], ignore: ['linkToken'] }),
  c('application.drop', { id: 'fionn' }, { applied: ['fionn', 'saoirse'] }),

  // Leave and time in lieu.
  // Forty days on is next year from late November, whose leave the office opens first (it's shut until then).
  c('leave.request', { id: 'more-hol', personId: 'aoife', type: 'annual', ...leaveSpanFrom(40), note: 'Family' }, Number(leaveSpanFrom(40).start.slice(0, 4)) > year ? { before: [m('leave.open', { year: year + 1, by: 'aoife' })] } : undefined),
  c('leave.cancel', { id: 'hol', by: 'aoife' }),
  c('leave.decide', { id: 'hol', approved: true, reason: '', by: 'cian' }, { as: 'approved' }),
  c('leave.decide', { id: 'hol', approved: false, reason: 'Busy week', by: 'cian' }, { as: 'turned down' }),
  c('lieu.log', { id: 'sat', personId: 'aoife', day: day(-5), days: 1, note: 'Saturday load out' }),
  c('lieu.cancel', { id: 'sat', by: 'aoife' }, { before: [m('lieu.log', { id: 'sat', personId: 'aoife', day: day(-5), days: 1, note: '' })] }),
  c('lieu.decide', { id: 'sat', approved: true, reason: '', by: 'cian' }, { before: [m('lieu.log', { id: 'sat', personId: 'aoife', day: day(-5), days: 1, note: '' })] }),
  c('leave.open', { year: year + 1, by: 'aoife' }),
  c('leave.allowance', { personId: 'aoife', year, days: 23, carriedOver: 2, note: 'Two carried over', by: 'cian' }),

  // Running late, on the day.
  c('late.say', { id: 'late1', offerId: 'dara-now', day: today, by: '30', arriveAt: null, note: 'Traffic' }),
  c('late.arrived', { id: 'late1' }, { before: [m('late.say', { id: 'late1', offerId: 'dara-now', day: today, by: '15', arriveAt: null, note: '' })] }),
  c('late.seen', { id: 'late1' }, { before: [m('late.say', { id: 'late1', offerId: 'dara-now', day: today, by: '15', arriveAt: null, note: '' })] }),

  // Documents and venues' and clients' files.
  c('document.save', { id: 'ins', personId: 'dara', kind: 'insurance', title: 'Public liability', expires: day(200) }),
  c('document.save', { id: 'card', personId: 'dara', kind: 'safe-pass', title: 'Safe Pass card', expires: day(200) }, { as: 'a certificate’s card' }),
  // Checked already, so nothing is left to check.
  c('document.check', { id: 'ins', expires: day(250) }, { leaves: ['expires'], before: [m('document.save', { id: 'ins', personId: 'dara', kind: 'insurance', title: 'Public liability', expires: day(200) })] }),
  c('document.remove', { id: 'ins' }, { before: [m('document.save', { id: 'ins', personId: 'dara', kind: 'insurance', title: 'Public liability', expires: day(200) })] }),
  c('attachment.save', { id: 'spec', owner: 'client', ownerId: 'bw', kind: 'brief', title: 'Brief', link: 'https://example.com/brief' }),
  c('attachment.remove', { id: 'plan' }),
  // Marks on a venue's 3D plan (ADR 0325), which go with it.
  c('venueMark.save', { ...RIGGING, name: '  R1 ', source: ' House rigging  plan ' }, { plans: ['hall'] }),
  c('venueMark.save', { ...RIGGING, loadKg: null, points: [[9_000, 0]] }, { as: 'changed', plans: ['hall'], before: [m('venueMark.save', RIGGING)] }),
  c('venueMark.save', { ...RIGGING, id: 'in', kind: 'route', name: 'L1', points: [[0, 0], [0, 5_000]], height: null, loadKg: null, source: '' }, { as: 'a load-in route', plans: ['hall'] }),
  c('venueMark.remove', { id: 'r1', planId: 'hall' }, { plans: ['hall'], before: [m('venueMark.save', RIGGING)] }),
  c('attachment.remove', { id: 'hall' }, { as: 'a 3D plan with marks on it', plans: ['hall'], before: [m('venueMark.save', RIGGING)] }),

  // A job laid out in its venue (ADR 0335), which goes with the plan too.
  c('jobRoom.add', { id: 'room1', projectId: 'gala', planId: 'hall' }, { plans: ['hall'] }),
  c('jobRoom.add', { id: 'room2', projectId: 'gala', planId: 'hall' }, { as: 'a room it is in already', plans: ['hall'], before: [m('jobRoom.add', { id: 'room1', projectId: 'gala', planId: 'hall' })] }),
  c('jobRoom.remove', { id: 'room1', projectId: 'gala' }, { plans: ['hall'], before: [m('jobRoom.add', { id: 'room1', projectId: 'gala', planId: 'hall' })] }),
  c('layoutItem.save', { ...LAID, name: ' Main  screen ' }, { plans: ['hall'] }),
  c('layoutItem.save', { ...LAID, at: [0, 0], weightKg: null, hangsFrom: [], hung: false }, { as: 'moved', plans: ['hall'], before: [m('layoutItem.save', LAID)] }),
  c('layoutItem.save', HANG, { as: 'a line array', plans: ['hall'] }),
  c('layoutItem.save', { ...HANG_BEFORE, name: 'Stage left' }, { as: 'a line array, by an app from before there were any', plans: ['hall'], before: [m('layoutItem.save', HANG)] }),
  c('layoutItem.save', { ...HANG_BEFORE, kind: 'other' }, { as: 'a line array made something else', plans: ['hall'], before: [m('layoutItem.save', HANG)] }),
  c('layoutItem.save', { ...HANG, array: null }, { as: 'a line array made a speaker sized by hand', plans: ['hall'], before: [m('layoutItem.save', HANG)] }),
  c('layoutItem.save', RAKED, { as: 'seats that rise', plans: ['hall'] }),
  c('layoutItem.save', { ...RAKED_BEFORE, name: 'Stalls, moved' }, { as: 'seats that rise, by an app from before they could', plans: ['hall'], before: [m('layoutItem.save', RAKED)] }),
  c('layoutItem.save', { ...RAKED_BEFORE, kind: 'deck' }, { as: 'seats that rise made a stage', plans: ['hall'], before: [m('layoutItem.save', RAKED)] }),
  c('layoutItem.save', { ...HANG, array: { ...HANG.array, box: 'K2' as const, boxes: ['K2', 'K2'], splays: [0.25], side: '90L' as const } }, { as: 'a line array set wider to one side', plans: ['hall'] }),
  c('layoutItem.remove', { id: 's1', projectId: 'gala' }, { plans: ['hall'], before: [m('layoutItem.save', LAID)] }),
  c('attachment.remove', { id: 'hall' }, { as: 'a 3D plan with a job laid out in it', plans: ['hall'], before: [m('layoutItem.save', LAID), m('jobRoom.add', { id: 'room1', projectId: 'gala', planId: 'hall' })] }),

  // What a venue looks like (ADR 0337), which goes with its plan as well.
  c('venueSight.save', { ...SPOT, name: ' Front  of house ', at: [1_000, 9_000], note: '' }, { plans: ['hall'], sights: ['mix'] }),
  c('venueSight.remove', { id: 'mix', planId: 'hall' }, { plans: ['hall'], sights: ['mix'] }),
  c('attachment.remove', { id: 'hall' }, { as: 'a 3D plan with a 360 photo on it', plans: ['hall'], sights: ['mix'] }),

  // Money.
  c('quote.save', { id: 'q2', projectId: 'gala', lines: [{ id: 'l1', kind: 'kit', what: 'd&b Y10P', ref: 'y10p', group: 'Audio', qty: 4, days: 3, unitCents: 4500, vat: '23' }, { id: 'l2', kind: 'other', what: 'Delivery', ref: null, group: '', qty: 1, days: 1, unitCents: 15000, vat: '13.5' }], discountPct: 5, notes: 'Second go' }, { as: 'a new version' }),
  c('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' }, { as: 'a first draft' }),
  c('quote.save', { id: 'q3', projectId: 'enq', lines: [{ ...DELIVERY, discountPct: 20 }], discountPct: 0, agreedCents: 10000, notes: '' }, { as: 'a price agreed' }),
  c('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' }, { as: 'keeping the price agreed', before: [m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, agreedCents: 10000, notes: '' })] }),
  // Two people on one draft (ADR 0113): a change made elsewhere since this save's base stays, with this save's own.
  c(
    'quote.save',
    { id: 'q3', projectId: 'enq', lines: [DELIVERY, { ...DELIVERY, id: 'd2', what: 'Collection' }], discountPct: 0, notes: '', base: draftBase({ lines: [DELIVERY], discountPct: 0, notes: '', validDays: 30, depositPct: null, agreedCents: null, mealsProvided: false, travelKm: null }) },
    { as: 'taking in a change made elsewhere', leaves: ['lines', 'discountPct', 'notes'], before: [m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' }), m('quote.save', { id: 'q3', projectId: 'enq', lines: [{ ...DELIVERY, qty: 2 }], discountPct: 5, notes: 'Doors at 7' })] }
  ),
  c('quote.sent', { id: 'q3', on: today }, { before: [m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' })] }),
  c('quote.sent', { id: 'q3', on: today }, { as: 'numbered after the next number set', before: [m('quoting.update', { nextNumber: 1115, terms: 'Half up front.', bank: 'IBAN IE00 0000' }), m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '', validDays: 14, depositPct: 50 })] }),
  c('quoting.update', { nextNumber: 1115, terms: 'Half up front.', bank: 'IBAN IE00 0000' }),
  c('quoting.email', { on: true }),
  c('quoting.damageEmail', { on: true }),
  c('quoting.quoteCc', { people: ['sean', 'dara'] }),
  c('quoting.quoteCc', { people: [] }, { as: 'cleared', before: [m('quoting.quoteCc', { people: ['sean'] })] }),
  c('quoting.online', { on: true }),
  c('quoting.ownKit', { costPct: 15 }),
  c('quoting.marginTarget', { pct: 2.5 }),
  c('quoting.delivery', { centsPerKm: 150 }),
  c('quoting.delivery', { baseCents: 6000, baseKm: 20, centsPerKm: 150 }, { as: 'a set amount for the first km' }),
  c('quoting.delivery', { baseCents: null, baseKm: null, centsPerKm: 150 }, { as: 'the set amount taken off', before: [m('quoting.delivery', { baseCents: 6000, baseKm: 20, centsPerKm: 150 })] }),
  c('quoting.delivery', { centsPerKm: null }, { as: 'taken off', before: [m('quoting.delivery', { centsPerKm: 150 })] }),
  c('quoting.reducedDays', { pct: 60 }),
  c('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today }),
  c('quoting.travel', { travelFromKm: 80, fuelCentsPerLitre: 174.9, litresPer100Km: 9.5, perDiemCents: null, on: today }, { as: 'the fuel price the same', before: [m('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: day(-3) })] }),
  c('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 214.8, litresPer100Km: 10, perDiemCents: null, on: today, fuelMonth: 'October 2026', fuelAuto: false }, { as: 'read from the AA, kept from then on' }),
  c('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 180, litresPer100Km: 10, perDiemCents: null, on: today }, { as: 'a price typed over the AA’s', before: [m('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 214.8, litresPer100Km: 10, perDiemCents: null, on: today, fuelMonth: 'October 2026' })] }),
  c('quoting.update', { nextNumber: null, terms: '', bank: '' }, { as: 'keeping travel', before: [m('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today })] }),
  c('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY, { ...DELIVERY, id: 't1', what: 'Travel, 120 km each way from Dublin', group: 'Travel and subsistence', per: 'once', extra: 'travel' }], discountPct: 0, notes: '', mealsProvided: true, travelKm: 120 }, { as: 'with travel, meals provided' }),
  c('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today, stayFromKm: 200, roomCents: 9500 }, { as: 'with a room price (ADR 0156)' }),
  c('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today, stayFromKm: 200, roomCents: null }, { as: 'a room price taken off', before: [m('quoting.travel', { travelFromKm: 50, fuelCentsPerLitre: 174.9, litresPer100Km: 10, perDiemCents: 3908, on: today, stayFromKm: 180, roomCents: 9500 })] }),
  c('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY, { ...DELIVERY, id: 'a1', what: 'Crew accommodation, 4 crew nights', group: 'Travel and subsistence', qty: 4, extra: 'accommodation' }], discountPct: 0, notes: '', accommodationProvided: true }, { as: 'with rooms, the job putting the crew up' }),
  c('quote.answer', { id: 'q1', answer: 'accepted', on: today }, { as: 'accepted' }),
  c('quote.answer', { id: 'q1', answer: 'declined', on: today }, { as: 'declined' }),
  c('quote.answer', { id: 'q1', answer: 'declined', on: today, why: 'price', note: '  Went 10% cheaper  ' }, { as: 'declined, why' }),
  c('quote.answer', { id: 'q1', answer: 'accepted', on: today, why: 'price' }, { as: 'accepted, why left out', leaves: ['why'] }),
  c('quote.answer', { id: 'q1', answer: 'none', on: today }, { as: 'taken back, why gone', leaves: ['on'], before: [m('quote.answer', { id: 'q1', answer: 'declined', on: today, why: 'dates' })] }),
  c('quote.answer', { id: 'q1', answer: 'none', on: today }, { as: 'taken back', leaves: ['on'], before: [m('quote.answer', { id: 'q1', answer: 'accepted', on: today })] }),
  c('quote.invoiced', { id: 'q1', on: today, ref: 'SH-1042' }, { before: [m('quote.answer', { id: 'q1', answer: 'accepted', on: today })] }),
  c('quote.invoiced', { id: 'q1', on: today, ref: '  SH-77  ' }, { as: 'untidy text', before: [m('quote.answer', { id: 'q1', answer: 'accepted', on: today })] }),
  // Deleting a version (ADR 0135): gone from the device at once, as from the server, once its number or "delete" is typed.
  c('quote.delete', { id: 'q1', typed: ' 1 ' }, { as: 'a sent one, by its number' }),
  c('quote.delete', { id: 'q3', typed: 'Delete' }, { as: 'a draft, by the word', before: [m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' })] }),
  // Dropping an amendment (ADR 0173): the draft made after one went goes from the device at once, as from the server.
  // What the client sees (ADR 0295): chosen on a draft, the line items and their prices.
  c('quote.shows', { id: 'q3', shows: 'lines' }, { before: [m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' })] }),
  c('quote.drop', { id: 'q4' }, {
    as: 'an amendment',
    before: [m('quote.save', { id: 'q3', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' }), m('quote.sent', { id: 'q3', on: today }), m('quote.save', { id: 'q4', projectId: 'enq', lines: [DELIVERY], discountPct: 0, notes: '' })],
  }),
  c('quote.paid', { id: 'q1', on: today }, { before: [m('quote.answer', { id: 'q1', answer: 'accepted', on: today }), m('quote.invoiced', { id: 'q1', on: today, ref: 'SH-1042' })] }),
  // The job a version is for (ADR 0307): kept as it goes, as it was on a draft until its lines have the job's days, and the office's word that one stands though the job has moved.
  c('quote.save', { ...PA_QUOTE, notes: 'Doors at 7' }, { as: 'a draft whose job has grown since', before: [m('quote.save', PA_QUOTE), m('phase.add', LOAD_OUT)] }),
  c('quote.save', { ...PA_QUOTE, lines: [{ ...PA_QUOTE.lines[0]!, days: 8 }] }, { as: 'a draft brought up to the days of its job', before: [m('quote.save', PA_QUOTE), m('phase.add', LOAD_OUT)] }),
  c('quote.sent', { id: 'q2', on: today }, { as: 'once its job has grown', before: [m('quote.save', PA_QUOTE), m('phase.add', LOAD_OUT)] }),
  c('quote.answer', { id: 'q2', answer: 'accepted', on: today }, { as: 'from a draft, once its job has grown', before: [m('quote.save', PA_QUOTE), m('phase.add', LOAD_OUT)] }),
  c('quote.save', { ...PA_QUOTE, id: 'q3' }, { as: 'an amendment, once its job has grown', before: [m('quote.save', PA_QUOTE), m('quote.sent', { id: 'q2', on: today }), m('phase.add', LOAD_OUT)] }),
  c('phase.add', LOAD_OUT, { as: 'under a quote that has gone', before: [m('quote.save', PA_QUOTE), m('quote.sent', { id: 'q2', on: today })] }),
  c('quote.stands', { id: 'q2', for: 'x1' }, { before: [m('quote.save', PA_QUOTE), m('quote.sent', { id: 'q2', on: today }), m('phase.add', LOAD_OUT)] }),
  c('quote.stands', { id: 'q2', for: null }, { as: 'taken back', before: [m('quote.save', PA_QUOTE), m('quote.sent', { id: 'q2', on: today }), m('quote.stands', { id: 'q2', for: 'x1' })] }),
  c('price.product', { modelId: 'xlr', dayCents: 300 }),
  c('price.product', { modelId: 'y10p', dayCents: null }, { as: 'taken off' }),
  // Every product by the one rule (ADR 0222), whatever rule an older device sends.
  c('price.product', { modelId: 'xlr', dayCents: 1200, rate: 'weekly' }, { as: 'from an older device, saying a rule' }),
  c('package.save', { id: 'mics', name: 'Mic package', department: 'audio', dayCents: 10000, rate: 'weekly', items: [{ modelId: 'xlr', qty: 4 }], notes: 'with clips' }),
  c('package.remove', { id: 'mics' }, { before: [m('package.save', { id: 'mics', name: 'Mic package', department: 'audio', dayCents: 10000, rate: 'daily', items: [], notes: '' })] }),
  c('price.role', { role: '  Sound   No.1 ', dayCents: 35000 }),
  c('role.defaults', { role: 'sound no.1', payCents: 28000, gradeNeeded: 4, department: 'audio', needsCertificates: ['ipaf', 'safe-pass'], grades: [{ grade: 5, dayCents: 45000, payCents: 33000 }, { grade: 2, payCents: null }] }),
  c('price.client', { clientId: 'bw', pct: 10 }),
  c('cost.paid', { id: 'dara-then', on: today }, { before: [m('timesheet.approve', { id: 'dara-then', days: [day(-3), day(-2)], dayRateCents: 32000, extras: [], officeNote: '' })] }),
  // A damage statement's charges and VAT (ADR 0252).
  c('damage.charge', { id: 'f1', ask: 'amount', cents: 18000 }),
  c('damage.charge', { id: 'f1', ask: null, cents: null }, { as: 'back to the usual', before: [m('damage.charge', { id: 'f1', ask: 'none', cents: null })] }),
  c('damage.vat', { projectId: 'gala', on: true }),
  // Sent from the office's own mail or by hand (user flows of 14 December 2026).
  c('damage.sentOtherwise', { projectId: 'gala', on: true }),
  c('damage.sentOtherwise', { projectId: 'gala', on: false }, { as: 'taken back', before: [m('damage.vat', { projectId: 'gala', on: true }), m('damage.sentOtherwise', { projectId: 'gala', on: true })] }),
  // A job with no invoice in the app (ADR 0306).
  c('billing.said', { projectId: 'past', how: 'elsewhere' }),
  c('billing.said', { projectId: 'past', how: 'nothing' }, { as: 'something else after', before: [m('billing.said', { projectId: 'past', how: 'elsewhere' })] }),
  c('billing.said', { projectId: 'past', how: null }, { as: 'taken back', before: [m('billing.said', { projectId: 'past', how: 'nothing' })] }),

  // Vans.
  c('vehicle.save', { id: 'van', name: 'Big Van', registration: '241-d-101', kind: 'van', seats: 2, payloadKg: 1100, notes: 'Roof rack', checks }, { as: 'an edit' }),
  c('vehicle.save', { id: 'luton', name: 'Luton', registration: '231-D-55', kind: 'luton', seats: 3, payloadKg: 1000, notes: '', checks }, { as: 'a new one' }),
  c('vehicle.offRoad', { id: 'van', out: { since: day(3), until: day(4), note: 'Clutch' } }),
  c('jobPhoto.save', { id: 'stage', caption: 'Main stage at dusk', tags: ['Stage', 'Lighting'] }, { photos: ['stage'] }),
  c('jobPhoto.remove', { id: 'stage' }, { photos: ['stage', 'crowd'] }),
  // A vehicle's papers and faults (ADR 0353).
  c('vehicleDocument.save', { id: 'cert', vehicleId: 'van', kind: 'insurance', title: ' Insurance certificate ', link: 'https://example.com/ins.pdf', shown: true, runsOut: day(300) }, { as: 'which moves its check on' }),
  c('vehicleDocument.save', { id: 'cert', vehicleId: 'van', kind: 'receipt', title: 'Receipt', link: 'https://example.com/r.pdf', shown: false }, { as: 'changed', before: [m('vehicleDocument.save', { id: 'cert', vehicleId: 'van', kind: 'insurance', title: 'Insurance', link: 'https://example.com/ins.pdf', shown: true })] }),
  c('vehicleDocument.remove', { id: 'cert' }, { before: [m('vehicleDocument.save', { id: 'cert', vehicleId: 'van', kind: 'insurance', title: 'Insurance', link: 'https://example.com/ins.pdf', shown: true })] }),
  c('vehicleFault.report', { id: 'bulb', vehicleId: 'van', note: ' Brake light out ', safe: false, reporter: ' Aoife ' }),
  c('vehicleFault.close', { id: 'bulb', closed: true, repair: ' New bulb ' }, { before: [m('vehicleFault.report', { id: 'bulb', vehicleId: 'van', note: 'Brake light out', safe: true, reporter: 'Aoife' })] }),
  c('vehicleFault.close', { id: 'bulb', closed: false, repair: '' }, { as: 'open again', before: [m('vehicleFault.report', { id: 'bulb', vehicleId: 'van', note: 'Brake light out', safe: true, reporter: 'Aoife' }), m('vehicleFault.close', { id: 'bulb', closed: true, repair: 'New bulb' })] }),
  c('vehicle.archive', { id: 'van', archived: true }, { before: [m('vehicleBooking.remove', { id: 'run' })] }),
  c('vehicleBooking.add', { id: 'run2', vehicleId: 'van', projectId: 'gala', phaseId: 'show', start: day(5), end: day(5), driverId: null, notes: '', override: false }),
  c('vehicleBooking.update', { id: 'run', start: day(4), end: day(4), driverId: null, notes: 'Collect from Bay A1' }),
  c('vehicleBooking.remove', { id: 'run' }),

  // A job's steps (ADR 0073).
  c('jobStep.set', { projectId: 'gala', step: 'deprep', ownerId: 'aoife' }, { as: 'given to someone' }),
  c('jobStep.set', { projectId: 'gala', step: 'kit', done: true, by: 'cian' }, { as: 'ticked' }),
  c('jobStep.set', { projectId: 'gala', step: 'kit', dueOn: '2026-10-06' }, { as: 'given a day it is due by' }),
  c('jobStep.set', { projectId: 'gala', step: 'kit', done: false, ownerId: null }, { as: 'the tick and the name taken off', before: [m('jobStep.set', { projectId: 'gala', step: 'kit', ownerId: 'cian', done: true })] }),

  // The Board's order (ADR 0143).
  c('jobRank.set', { stage: 'planning', ids: ['gala'] }, { as: 'put in order' }),
  c('jobRank.set', { stage: 'planning', ids: ['gala'], clear: true }, { as: 'back to date order', before: [m('jobRank.set', { stage: 'planning', ids: ['gala'] })] }),

  // Suppliers (ADR 0253): a name and its details; renaming one renames it on a job's kit.
  c('supplier.upsert', { id: 'murt', name: '  Murt   Hire ', contacts: [{ name: 'Ciarán Murphy', role: 'Hire desk', email: null, phone: '+353 87 123 4567' }], address: ' Unit 4\nDublin 12 ', website: 'murt.example', hires: ' Hazers ', notes: ' Collect before 4 ' }),
  c('supplier.upsert', { id: 'murt', name: 'Murt Hire', contacts: [], address: '', website: '', hires: '', notes: '' }, { as: 'renamed', before: [m('supplier.upsert', { id: 'murt', name: 'Murt', contacts: [], address: '', website: '', hires: '', notes: '' })] }),
  c('supplier.remove', { id: 'murt' }, { before: [m('supplier.upsert', { id: 'murt', name: 'Murt', contacts: [], address: '', website: '', hires: '', notes: '' })] }),
  // Orders to suppliers (ADR 0254): the server gives the number.
  c('subhireOrder.create', { id: 'po', projectId: 'gala', supplier: ' Murt   Hire ', delivery: 'collect', inDay: '2026-09-11', backDay: '2026-09-14', lines: [{ modelId: 'y10p', qty: 2, cents: 12000 }], notes: ' Back gate ' }, { ignore: ['number'] }),
  c('subhireOrder.update', { id: 'po', lines: [{ modelId: 'y10p', qty: 3 }], status: 'confirmed', supplierRef: ' MH-1 ', inDay: '2026-09-10' }, { as: 'confirmed, price kept', before: [m('subhireOrder.create', { id: 'po', projectId: 'gala', supplier: 'Murt Hire', delivery: 'deliver', inDay: null, backDay: null, lines: [{ modelId: 'y10p', qty: 2, cents: 12000 }], notes: '' })] }),
  c('subhireOrder.remove', { id: 'po' }, { before: [m('subhireOrder.create', { id: 'po', projectId: 'gala', supplier: 'Murt Hire', delivery: 'deliver', inDay: null, backDay: null, lines: [{ modelId: 'y10p', qty: 2, cents: 12000 }], notes: '' })] }),
  // The kit itself (ADR 0255).
  c('subhireOrder.count', { id: 'po', stage: 'in', lines: [{ modelId: 'y10p', qty: 2 }] }, { as: 'booked in', before: [m('subhireOrder.create', { id: 'po', projectId: 'gala', supplier: 'Murt Hire', delivery: 'deliver', inDay: null, backDay: null, lines: [{ modelId: 'y10p', qty: 2, cents: 12000 }], notes: '' })] }),
  c('subhireOrder.count', { id: 'po', stage: 'returned', lines: [{ modelId: 'y10p', qty: 2, damaged: 1, note: ' One cracked lens ' }] }, {
    as: 'back to them, one damaged',
    before: [m('subhireOrder.create', { id: 'po', projectId: 'gala', supplier: 'Murt Hire', delivery: 'deliver', inDay: null, backDay: null, lines: [{ modelId: 'y10p', qty: 2, cents: 12000 }], notes: '' }), m('subhireOrder.count', { id: 'po', stage: 'in', lines: [{ modelId: 'y10p', qty: 2 }] })],
  }),
  // A sub-hire over several shows (ADR 0258): no job, both days.
  c('subhireOrder.create', { id: 'long', projectId: null, supplier: ' Murt Hire ', delivery: 'deliver', inDay: '2026-09-01', backDay: '2026-10-31', lines: [{ modelId: 'y10p', qty: 4 }], notes: '' }, { as: 'over several shows', ignore: ['number'] }),
  // Jobs' debriefs (ADR 0257): a new one, and one changed; who wrote it stays theirs.
  c('debrief.save', { id: 'gala-aoife', jobId: 'gala', by: 'aoife', wrong: '  A DI box   failed ', unused: '2 of the 8 XLRs', venue: 'Lift is out of order' }),
  c('debrief.save', { id: 'gala-aoife', jobId: 'gala', wrong: '', unused: '', venue: 'Lift fixed' }, { as: 'changed', before: [m('debrief.save', { id: 'gala-aoife', jobId: 'gala', by: 'aoife', wrong: 'A DI box failed', unused: '', venue: '' })] }),
  // A job's fly sheets (ADR 0390): saved, changed, issued, issued again with a tick that no longer counts, ticked, opened and removed.
  c('flySheet.save', { ...FLY, name: '  Main   left ', note: ' Keep clear of the truss ' }),
  c('flySheet.save', { ...FLY, splays: [1, 4] }, { as: 'changed once issued', before: [m('flySheet.save', FLY), m('flySheet.issue', { id: 'hang', rev: 1, checked: true, by: 'aoife' })] }),
  c('flySheet.issue', { id: 'hang', rev: 1, checked: true, by: 'aoife' }, { before: [m('flySheet.save', FLY)] }),
  c('flySheet.issue', { id: 'hang', rev: 2, checked: true, by: 'aoife' }, {
    as: 'again, with a line changed',
    before: [m('flySheet.save', FLY), m('flySheet.issue', { id: 'hang', rev: 1, checked: true, by: 'aoife' }), m('flySheet.tick', { id: 'hang', row: 'b3', on: true, version: 1, by: 'aoife', at: TICKED }), m('flySheet.save', { ...FLY, splays: [1, 4] })],
  }),
  c('flySheet.tick', { id: 'hang', row: 'b2', on: true, version: 1, by: 'aoife', at: TICKED }, { before: [m('flySheet.save', FLY), m('flySheet.issue', { id: 'hang', rev: 1, checked: true, by: 'aoife' })] }),
  c('flySheet.open', { id: 'hang', version: 1, by: 'aoife', at: TICKED }, { before: [m('flySheet.save', FLY), m('flySheet.issue', { id: 'hang', rev: 1, checked: true, by: 'aoife' })] }),
  c('flySheet.remove', { id: 'hang' }, { before: [m('flySheet.save', FLY)] }),
  // The shared to-do list (ADR 0286): a task written, changed, given, marked, ticked and removed; and a worked-out one given.
  c('task.save', { id: 'haze', title: '  Order   haze fluid ', note: ' Two 5 litre drums ', jobId: 'gala', ownerId: 'aoife', dueOn: day(2), by: 'aoife' }),
  c('task.save', { id: 'haze', title: 'Order haze', note: '', jobId: null, ownerId: null, dueOn: null }, { as: 'changed', before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' })] }),
  c('task.give', { id: 'haze', ownerId: 'aoife', by: 'aoife' }, { before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' })] }),
  c('task.give', { id: 'fault.f1', ownerId: 'aoife', by: 'aoife' }, { as: 'a worked-out task given' }),
  c('task.first', { id: 'haze', first: true, by: 'aoife' }, { before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' })] }),
  c('task.first', { id: 'step.gala.prep', first: true, by: 'aoife' }, { as: "a job's own task marked" }),
  c('task.dismiss', { id: 'haze', dismissed: true, said: 'Other words', by: 'aoife' }, { before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' })] }),
  c('task.dismiss', { id: 'haze', dismissed: false, by: 'aoife' }, { as: 'brought back', before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' }), m('task.dismiss', { id: 'haze', dismissed: true, by: 'aoife' })] }),
  c('task.dismiss', { id: 'fault.f1', dismissed: true, said: 'Fix 2 × SM58', by: 'aoife' }, { as: 'a worked-out task dismissed' }),
  c('task.dismiss', { id: 'fault.f1', dismissed: false, by: 'aoife' }, { as: 'nothing kept to bring back' }),
  c('task.dismiss', { id: 'step.gala.prep', dismissed: true, said: 'Pick the kit', by: 'aoife' }, { as: "a job's own task dismissed", before: [m('task.first', { id: 'step.gala.prep', first: true, by: 'aoife' })] }),
  c('task.done', { id: 'haze', done: true, by: 'aoife' }, { before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' })] }),
  c('task.done', { id: 'haze', done: false, by: 'aoife' }, { as: 'not done again', before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' }), m('task.done', { id: 'haze', done: true, by: 'aoife' })] }),
  c('task.remove', { id: 'haze' }, { before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: 'gala', ownerId: null, dueOn: null, by: 'aoife' })] }),
  // What Claude raises (ADR 0287): a question and a thing to follow up, raised again for nothing, and a question answered twice.
  c('task.raise', { id: 'ask-1', raised: 'question', title: ' What time is load-in? ', note: '', jobId: 'gala', threadId: 'thread-1', opens: 'quote', dueOn: day(0) }),
  c('task.raise', { id: 'follow-1', raised: 'follow-up', title: 'Chase the quote for the gala', note: 'Sent a week ago.', jobId: null, threadId: null, opens: 'quote', dueOn: null }, { as: 'a thing to follow up' }),
  c('task.raise', { id: 'ask-1', raised: 'question', title: 'Reworded', note: '', jobId: null, threadId: 'thread-1', opens: null, dueOn: null }, { as: 'raised again', before: [m('task.raise', { id: 'ask-1', raised: 'question', title: 'What time is load-in?', note: '', jobId: 'gala', threadId: 'thread-1', opens: 'quote', dueOn: null })] }),
  c('task.answer', { id: 'ask-1', answer: '  From 8am, by the back lane ', by: 'aoife' }, { before: [m('task.raise', { id: 'ask-1', raised: 'question', title: 'What time is load-in?', note: '', jobId: 'gala', threadId: 'thread-1', opens: 'quote', dueOn: null })] }),
  // How long tasks take (ADR 0288): the usual times, a written task's own, a worked-out one's, and back to the usual.
  c('todo.times', { times: { written: 20, 'step.prep': 4 } }),
  c('todo.hours', { minutes: 450, people: { aoife: 240 } }),
  c('task.plan', { id: 'haze', planOn: day(2), ownerId: 'aoife', said: 'Something else', by: 'aoife' }, { before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: null, ownerId: null, dueOn: null, by: 'aoife' })] }),
  c('task.plan', { id: 'haze', planOn: null, by: 'aoife' }, { as: 'off the plan', before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: null, ownerId: 'aoife', dueOn: null, by: 'aoife' }), m('task.plan', { id: 'haze', planOn: day(2), by: 'aoife' })] }),
  c('task.plan', { id: 'fault.f1', planOn: day(1), ownerId: 'aoife', said: ' Fix 2 × SM58 ', by: 'aoife' }, { as: 'a worked-out task planned' }),
  c('task.plan', { id: 'step.gala.prep', planOn: day(1), said: 'Pick the gala', by: 'aoife' }, { as: "a job's own task planned" }),
  c('task.give', { id: 'fault.f1', ownerId: 'aoife', said: 'Fix 2 × SM58', by: 'aoife' }, { as: 'a worked-out task given, with what it was called' }),
  c('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: null, ownerId: null, dueOn: null, minutes: 45, by: 'aoife' }, { as: 'with how long it takes' }),
  c('task.time', { id: 'fault.f1', minutes: 90, by: 'aoife' }, { as: 'a worked-out task timed' }),
  // A task that comes round again (ADR 0291): ticked, it moves on to its next day; not done again puts the tick back.
  c('task.save', { id: 'bins', title: 'Put the bins out', note: '', jobId: null, ownerId: 'aoife', dueOn: day(-1), repeat: 'week', by: 'aoife' }, { as: 'repeating' }),
  c('task.done', { id: 'bins', done: true, on: day(0), by: 'aoife' }, { as: 'a repeating task ticked', before: [m('task.save', { id: 'bins', title: 'Put the bins out', note: '', jobId: null, ownerId: 'aoife', dueOn: day(-1), repeat: 'week', by: 'aoife' }), m('task.plan', { id: 'bins', planOn: day(0), by: 'aoife' })] }),
  c('task.done', { id: 'bins', done: true, on: day(0), by: 'aoife' }, { as: 'a repeating task with no day ticked', before: [m('task.save', { id: 'bins', title: 'Put the bins out', note: '', jobId: null, ownerId: null, dueOn: null, repeat: 'month', by: 'aoife' })] }),
  c('task.done', { id: 'bins', done: false, on: day(0), by: 'aoife' }, { as: "a repeating task's tick put back", before: [m('task.save', { id: 'bins', title: 'Put the bins out', note: '', jobId: null, ownerId: 'aoife', dueOn: day(-1), repeat: 'fortnight', by: 'aoife' }), m('task.done', { id: 'bins', done: true, on: day(0), by: 'aoife' })] }),
  c('task.time', { id: 'haze', minutes: null, by: 'aoife' }, { as: 'back to the usual', before: [m('task.save', { id: 'haze', title: 'Order haze fluid', note: '', jobId: null, ownerId: null, dueOn: null, minutes: 45, by: 'aoife' })] }),
  // Hours on site (ADR 0284): today's, and a past day's changed.
  c('siteTime.set', { offerId: 'dara-now', day: today, arrived: '07:55', left: null }),
  c('siteTime.set', { offerId: 'dara-then', day: day(-3), arrived: '08:10', left: '21:30' }, { as: 'changed', before: [m('siteTime.set', { offerId: 'dara-then', day: day(-3), arrived: '08:00', left: null })] }),
  // Consumables (ADR 0285): marked, unmarked, and what a job used of what went out, which then isn't out with it.
  c('consumable.set', { modelId: 'xlr', used: true, reorderAt: 10 }),
  c('consumable.set', { modelId: 'xlr', used: false, reorderAt: null }, { as: 'kit that comes back again', before: [m('consumable.set', { modelId: 'xlr', used: true, reorderAt: 10 })] }),
  c('consumable.used', { id: 'used-1', projectId: 'gala', modelId: 'xlr', qty: 4 }, {
    as: 'used on a job',
    before: [m('consumable.set', { modelId: 'xlr', used: true, reorderAt: 10 }), m('move.record', { id: 'xlr-out', projectId: 'gala', direction: 'out', assetId: null, modelId: 'xlr', qty: 6, at: new Date().toISOString() })],
  }),
  // The purchase list (ADR 0077).
  c('purchase.ask', { id: 'nl4t', title: '  NL4T connectors ', details: '20', link: 'thomann.de/ie/nl4t.htm', department: 'audio', by: 'aoife' }),
  c('purchase.update', { id: 'nl4t', details: '24, and 4 spare', link: '' }, { before: [m('purchase.ask', { id: 'nl4t', title: 'NL4T connectors', details: '20', link: '', department: 'Audio', by: 'aoife' })] }),
  c('purchase.status', { id: 'nl4t', status: 'ordered', notes: 'From Thomann' }, { before: [m('purchase.ask', { id: 'nl4t', title: 'NL4T connectors', details: '20', link: '', department: 'Audio', by: 'aoife' })] }),
  c('purchase.vote', { requestId: 'nl4t', vote: true, by: 'cian' }, { as: 'a vote', before: [m('purchase.ask', { id: 'nl4t', title: 'NL4T connectors', details: '20', link: '', department: 'Audio', by: 'aoife' })] }),
  c('purchase.vote', { requestId: 'nl4t', vote: false, by: 'cian' }, { as: 'a vote taken back', before: [m('purchase.ask', { id: 'nl4t', title: 'NL4T connectors', details: '20', link: '', department: 'Audio', by: 'aoife' }), m('purchase.vote', { requestId: 'nl4t', vote: true, by: 'cian' })] }),
  c('purchase.remove', { id: 'nl4t' }, { before: [m('purchase.ask', { id: 'nl4t', title: 'NL4T connectors', details: '20', link: '', department: 'Audio', by: 'aoife' }), m('purchase.vote', { requestId: 'nl4t', vote: true, by: 'aoife' })] }),
  c('purchase.bringIn', {
    requests: [
      { id: 'buy-1', title: 'Mic cable', details: '60 × 10 m', link: '', department: 'Audio', askedBy: 'dara', askedByName: 'Dara', askedOn: day(-180), status: 'ordered', notes: 'On the April order' },
      { id: 'nl4t', title: 'NL4T', details: '', link: '', department: null, askedBy: null, askedByName: 'Smokey', askedOn: day(-180), status: 'asked', notes: '' },
    ],
  }, { as: 'a list, with one already in', before: [m('purchase.ask', { id: 'nl4t', title: 'NL4T connectors', details: '20', link: '', department: 'Audio', by: 'aoife' })] }),
]

/**
 * Not run here, as a waiting copy can't show them the way the server does,
 * by design: a new private link is made on the server, so a device has no
 * secret to show (person.newLink); an erasure takes a person's details from
 * every table on the server, and a device shows them erased while it waits
 * (person.erase, ADR 0027, tested in erasure.test.ts); and stopping a
 * freelancer's own calendar is read by the server only (ownCalendar.stop);
 * and filling prices in from Current RMS works from the copy of its prices
 * kept on the server only (price.fromRms, ADR 0132, tested in
 * rms-prices.test.ts), as does filling clients and venues in from it
 * (rms.fillMembers, ADR 0136, rms-members.test.ts), so the device waits for
 * the server's answer. Combining products (model.merge, ADR 0231) moves
 * stock, kit, quotes, packages and prices at once, which only the server
 * holds all of, so it too waits (merge-products.test.ts). A job's load-out
 * check (loadOut.check, ADR 0302) is made on a person's own link, by the
 * server: no device sends it (load-outs.test.ts).
 */
const NOT_LAID_OVER: CommandName[] = ['person.newLink', 'person.erase', 'ownCalendar.stop', 'price.fromRms', 'rms.fillMembers', 'price.rulesFromRms', 'model.merge', 'loadOut.check']

/**
 * Each case builds a company of its own, a few seconds apiece, so the cases
 * are dealt across parity-1 to parity-4.test.ts, which run side by side
 * rather than one after another. Part 1 also checks every command is covered.
 */
export const PARTS = 4

export function parity(part: number) {
  describe(`a change shown while it waits, and once the server has it (part ${part} of ${PARTS})`, () => {
    if (part === 1)
      it('covers every command', async () => {
        const covered = new Set<string>([...CASES.map((k) => k.name), ...NOT_LAID_OVER])
        expect(COMMAND_NAMES.filter((n) => !covered.has(n))).toEqual([])
      })

    CASES.forEach((k, i) => {
      if (i % PARTS !== part - 1) return
      it(`${k.name}${k.as ? `, ${k.as}` : ''}`, async () => {
        const drift = await run(k)
        expect(drift, drift.join('\n')).toEqual([])
      })
    })
  })
}
