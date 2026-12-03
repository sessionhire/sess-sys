import { ENTITY_NAMES } from '../model.ts'
import type { Change } from '../protocol.ts'
import type { Snapshot, Storage } from './client-types.ts'

/**
 * The device's copy of the server's data: an empty one, one kept in memory
 * for tests, and a change from the server applied to it.
 */

export function emptySnapshot(clientId: string): Snapshot {
  return {
    clientId,
    cursor: 0,
    entities: Object.fromEntries(ENTITY_NAMES.map((n) => [n, {}])) as Snapshot['entities'],
    outbox: [],
    problems: [],
  }
}

export class MemoryStorage implements Storage {
  private snapshot: Snapshot | undefined
  async load() {
    return this.snapshot ? structuredClone(this.snapshot) : undefined
  }
  async save(snapshot: Snapshot, changed?: ReadonlySet<string> | 'all') {
    if (!this.snapshot || !changed || changed === 'all') {
      this.snapshot = structuredClone(snapshot)
      return
    }
    // The tables not changed are as they were kept.
    const { entities, ...rest } = snapshot
    const kept = { ...this.snapshot.entities } as Record<string, unknown>
    for (const name of changed) kept[name] = structuredClone((entities as Record<string, unknown>)[name])
    this.snapshot = { ...structuredClone(rest), entities: kept as Snapshot['entities'] }
  }
}

export function applyChange(state: Snapshot, change: Change) {
  const entity: string = change.entity
  const id: string = change.id
  // A name a plain object treats specially would reach every object, not a table or a row.
  if (entity === '__proto__' || entity === 'constructor' || entity === 'prototype') return
  if (id === '__proto__' || id === 'constructor' || id === 'prototype') return
  const tables = state.entities as Record<string, Record<string, unknown>>
  // A change for an entity this build doesn't know is kept under its name, not
  // dropped: a phone open during a deploy that adds one would otherwise move its
  // cursor past those rows and never see them. The views only read the tables
  // they know, and the next build reads the rest like any other table.
  // Snapshots saved before a module existed have no table for it yet.
  if (!Object.hasOwn(tables, entity)) tables[entity] = {}
  const table = tables[entity]!
  if (change.op === 'delete') return void delete table[id]
  const safe = floored(entity, change.data)
  // A record that can't be drawn at all (FLOORS) is left out, and an older one under its id goes with it.
  if (safe === undefined) delete table[id]
  else table[id] = safe
}

/**
 * What a record is given when it arrives without a field every screen reads without asking: its words empty, its
 * lists empty, a job with no status an enquiry (the least it could claim), a job's day with one date missing the other.
 * The audit of 3 December 2026 took one field at a time off every record of eight kinds: fourteen of the 85 blanked a
 * screen, and eight of those every screen there is, each on a `.trim()`, a `.filter()` or a sort of nothing (R8; the
 * same fault as a product kept from before lengths were asked for, 1.248.1). A record on the server is never changed
 * by this: it is the device's own copy that is made safe to draw. Each answers whether the record can be drawn at all:
 * a job's day with no date can't, and is left out of the copy.
 */
type Loose = Record<string, unknown>
const gone = (v: unknown) => v === undefined || v === null
/** How many fields have been filled in, so a pass over a kept copy can tell whether it changed anything. */
let filled = 0
const fill = (r: Loose, field: string, value: unknown) => {
  if (!gone(r[field]) || gone(value)) return
  r[field] = value
  filled++
}
const words = (r: Loose, ...fields: string[]) => fields.forEach((f) => fill(r, f, ''))
const list = (r: Loose, field: string) => fill(r, field, [])
const FLOORS: Readonly<Record<string, (r: Loose) => boolean>> = {
  setting: (r) => (words(r, 'name'), true),
  client: (r) => (words(r, 'name'), list(r, 'contacts'), true),
  venue: (r) => (words(r, 'name', 'address'), true),
  project: (r) => (words(r, 'name', 'notes'), fill(r, 'status', 'enquiry'), true),
  phase: (r) => {
    words(r, 'name', 'notes')
    fill(r, 'start', r.end)
    fill(r, 'end', r.start)
    return !gone(r.start)
  },
  model: (r) => (words(r, 'name', 'category'), true),
  quote: (r) => (words(r, 'notes'), list(r, 'lines'), true),
}

/**
 * The record with its missing must-haves filled in (FLOORS), or undefined when it can't be drawn at all. As it was
 * when it lacks none, or isn't a kind with any.
 */
export function floored<T>(entity: string, data: T): T | undefined {
  const floor = Object.hasOwn(FLOORS, entity) ? FLOORS[entity] : undefined
  if (!floor || typeof data !== 'object' || data === null) return data
  return floor(data as Loose) ? data : undefined
}

/**
 * A copy kept by a build from before the floors: every record of the kinds that have one is made safe as the copy is
 * opened. Answers which tables changed, so they're kept again.
 */
export function floorAll(state: Snapshot): string[] {
  const changed: string[] = []
  const tables = state.entities as Record<string, Record<string, unknown> | undefined>
  for (const entity of Object.keys(FLOORS)) {
    const table = tables[entity]
    if (!table) continue
    const before = filled
    let any = false
    for (const [id, record] of Object.entries(table)) {
      if (floored(entity, record) !== undefined) continue
      delete table[id]
      any = true
    }
    any ||= filled !== before
    if (any) changed.push(entity)
  }
  return changed
}
