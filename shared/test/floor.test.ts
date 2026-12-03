import { describe, expect, it } from 'vitest'
import { applyChange, emptySnapshot, MemoryStorage, SyncClient, type Transport } from '../src/sync/client.ts'
import { floored } from '../src/sync/client-snapshot.ts'
import type { Change } from '../src/protocol.ts'

/**
 * A record that arrives without a field every screen reads without asking
 * is made safe to draw on the device (audit of 3 December 2026, R8): the
 * fourteen fields that blanked a screen when taken away. A job's day with
 * no date at all has no honest stand-in, and is left out. What is there is
 * never changed, and a copy kept by an older build is made safe as it's
 * opened.
 */

const put = (entity: string, id: string, data: Record<string, unknown>) => ({ seq: 1, entity, id, op: 'put', data: { id, ...data } }) as unknown as Change

describe('a record that arrives without a field every screen reads', () => {
  it('is given empty words, an empty list, or the least it could claim', () => {
    const state = emptySnapshot('device')
    applyChange(state, put('client', 'c1', {}))
    applyChange(state, put('venue', 'v1', {}))
    applyChange(state, put('project', 'p1', {}))
    applyChange(state, put('phase', 'ph1', { start: '2026-12-10', end: '2026-12-11' }))
    applyChange(state, put('model', 'm1', {}))
    applyChange(state, put('quote', 'q1', { lines: null }))
    applyChange(state, put('setting', 'office', {}))
    applyChange(state, put('setting', 'messages', {}))
    const t = state.entities as unknown as Record<string, Record<string, Record<string, unknown>>>
    expect(t.client!.c1).toEqual({ id: 'c1', name: '', contacts: [] })
    expect(t.venue!.v1).toEqual({ id: 'v1', name: '', address: '' })
    // A job with no status claims the least: an enquiry.
    expect(t.project!.p1).toEqual({ id: 'p1', name: '', notes: '', status: 'enquiry' })
    expect(t.phase!.ph1).toEqual({ id: 'ph1', start: '2026-12-10', end: '2026-12-11', name: '', notes: '' })
    expect(t.model!.m1).toEqual({ id: 'm1', name: '', category: '' })
    expect(t.quote!.q1).toEqual({ id: 'q1', lines: [], notes: '' })
    expect(t.setting!.office).toEqual({ id: 'office', name: '' })
    expect(t.setting!.messages).toEqual({ id: 'messages', name: '' })
    // Each record has a list of its own, not one shared between them.
    applyChange(state, put('client', 'c2', {}))
    expect(t.client!.c2!.contacts).not.toBe(t.client!.c1!.contacts)
  })

  it('keeps everything that is there, and leaves other kinds of record alone', () => {
    const client = { id: 'c1', name: 'Aviva Stadium', contacts: [{ name: 'Órla' }], terms: 30 }
    expect(floored('client', structuredClone(client))).toEqual(client)
    // An empty name is an answer, not a gap.
    expect(floored('project', { id: 'p1', name: '', notes: '', status: 'confirmed' })).toEqual({ id: 'p1', name: '', notes: '', status: 'confirmed' })
    expect(floored('person', { id: 'x' })).toEqual({ id: 'x' })
    expect(floored('toString', { id: 'x' })).toEqual({ id: 'x' })
    expect(floored('client', null)).toBeNull()
  })

  it("gives a job's day with one date missing the other, and leaves out one with neither", () => {
    const state = emptySnapshot('device')
    const t = state.entities as unknown as Record<string, Record<string, Record<string, unknown>>>
    applyChange(state, put('phase', 'a', { end: '2026-12-11' }))
    applyChange(state, put('phase', 'b', { start: '2026-12-10' }))
    expect(t.phase!.a).toMatchObject({ start: '2026-12-11', end: '2026-12-11' })
    expect(t.phase!.b).toMatchObject({ start: '2026-12-10', end: '2026-12-10' })
    // A day with no date can't be drawn on any screen: it's not kept, and the one it replaced goes too.
    applyChange(state, put('phase', 'c', { name: 'Build' }))
    expect(t.phase!.c).toBeUndefined()
    applyChange(state, put('phase', 'a', { name: 'Show' }))
    expect(t.phase!.a).toBeUndefined()
  })

  it('is made safe in a copy an older build kept, as the app opens, and stays so', async () => {
    const storage = new MemoryStorage()
    const old = emptySnapshot('device')
    const tables = old.entities as unknown as Record<string, Record<string, unknown>>
    tables.model!.m1 = { id: 'm1', name: 'Gloshine LM2.9' }
    tables.model!.m2 = { id: 'm2', name: 'XLR 10 m', category: 'Cable' }
    tables.phase!.gone = { id: 'gone', projectId: 'j', name: 'Build' }
    await storage.save(old, 'all')
    // The next thing the server sends, to another table, is what next saves the copy.
    const server = {
      push: async () => ({ results: [] }),
      pull: async () => ({ changes: [put('place', 'b1', { name: 'Bay 1', notes: '' })], cursor: 1, more: false, head: 1 }),
    } as unknown as Transport
    const client = await new SyncClient({ storage, transport: server }).open()
    await client.sync()
    const kept = (await storage.load())!.entities as unknown as Record<string, Record<string, unknown>>
    expect(kept.model!.m1).toEqual({ id: 'm1', name: 'Gloshine LM2.9', category: '' })
    expect(kept.model!.m2).toEqual({ id: 'm2', name: 'XLR 10 m', category: 'Cable' })
    expect(kept.phase).toEqual({})
  })
})
