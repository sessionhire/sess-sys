import type { CommandArgs, Mutation } from '../commands.ts'
import { byLayoutKind, type JobRoom, type LayoutItem } from '../venue-layout.ts'

/** Jobs laid out in their venues (ADR 0335) as a device sees them, its own waiting changes laid over what the server has sent. */

export interface LayoutItemView extends LayoutItem {
  pending: boolean
}

export interface VenueLayoutView {
  /** What a job has laid out, in one room when it's named, by kind and name. */
  of(projectId: string, planId?: string): LayoutItemView[]
  /** The rooms a job is in: said, or with something of its in them. `id` only where it's said, which is what takes it back. */
  rooms(projectId: string): { id?: string; planId: string }[]
  /** Every job with something laid out in a room, most things first. */
  jobsIn(planId: string): { projectId: string; items: number }[]
}

export function venueLayoutView(
  entities: { layoutItem?: Record<string, LayoutItem>; jobRoom?: Record<string, JobRoom> },
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number
): VenueLayoutView {
  const items = new Map<string, LayoutItemView>()
  const rooms = new Map<string, JobRoom>()
  // Snapshots saved before these existed have no table for them.
  for (const i of Object.values(entities.layoutItem ?? {})) items.set(i.id, { ...i, pending: false })
  for (const r of Object.values(entities.jobRoom ?? {})) rooms.set(r.id, r)
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'layoutItem.save') {
      const a = m.args as CommandArgs<'layoutItem.save'>
      // As the server keeps it: only a speaker is an array, and a save that says nothing of one leaves it as it was.
      const array = a.kind !== 'speaker' ? null : a.array !== undefined ? a.array : (items.get(a.id)?.array ?? null)
      // The same of how far a block of seats rises towards the back.
      const rise = a.kind !== 'seats' ? 0 : a.rise !== undefined ? a.rise : (items.get(a.id)?.rise ?? 0)
      // And of what a screen's panels weigh.
      const panelsKg = a.kind !== 'screen' ? null : a.panelsKg !== undefined ? a.panelsKg : (items.get(a.id)?.panelsKg ?? null)
      items.set(a.id, { ...a, array, rise, panelsKg, pending: true })
    } else if (m.name === 'layoutItem.remove') items.delete((m.args as CommandArgs<'layoutItem.remove'>).id)
    else if (m.name === 'jobRoom.add') {
      const a = m.args as CommandArgs<'jobRoom.add'>
      if (![...rooms.values()].some((r) => r.projectId === a.projectId && r.planId === a.planId)) rooms.set(a.id, a)
    } else if (m.name === 'jobRoom.remove') rooms.delete((m.args as CommandArgs<'jobRoom.remove'>).id)
    else if (m.name === 'attachment.remove') {
      // A room goes with what was laid out in it.
      const { id } = m.args as CommandArgs<'attachment.remove'>
      for (const i of items.values()) if (i.planId === id) items.delete(i.id)
      for (const r of rooms.values()) if (r.planId === id) rooms.delete(r.id)
    }
  }
  const sorted = [...items.values()].sort(byLayoutKind)
  return {
    of: (projectId, planId) => sorted.filter((i) => i.projectId === projectId && (!planId || i.planId === planId)),
    rooms(projectId) {
      const found = new Map<string, { id?: string; planId: string }>()
      for (const r of rooms.values()) if (r.projectId === projectId) found.set(r.planId, { id: r.id, planId: r.planId })
      for (const i of sorted) if (i.projectId === projectId && !found.has(i.planId)) found.set(i.planId, { planId: i.planId })
      return [...found.values()]
    },
    jobsIn(planId) {
      const n = new Map<string, number>()
      for (const i of sorted) if (i.planId === planId) n.set(i.projectId, (n.get(i.projectId) ?? 0) + 1)
      return [...n].map(([projectId, count]) => ({ projectId, items: count })).sort((a, b) => b.items - a.items || a.projectId.localeCompare(b.projectId))
    },
  }
}
