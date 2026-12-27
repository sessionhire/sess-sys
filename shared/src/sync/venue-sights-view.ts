import type { CommandArgs, Mutation } from '../commands.ts'
import { bySight, type VenueSight } from '../venue-sights.ts'

/** 360 photos and scans of how venues look (ADR 0337) as a device sees them, its own waiting changes laid over what the server has sent. */

export interface VenueSightView extends VenueSight {
  pending: boolean
}
export interface VenueSightsView {
  /** A plan's, photos first, then by name as a person counts. */
  of(planId: string): VenueSightView[]
}

export function venueSightsView(entities: { venueSight?: Record<string, VenueSight> }, outbox: readonly (Mutation & { appliedSeq?: number })[], cursor: number): VenueSightsView {
  const all = new Map<string, VenueSightView>()
  // Snapshots saved before these existed have no table for them.
  for (const s of Object.values(entities.venueSight ?? {})) all.set(s.id, { ...s, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'venueSight.save') {
      const a = m.args as CommandArgs<'venueSight.save'>
      const was = all.get(a.id)
      if (was) all.set(a.id, { ...was, ...a, pending: true })
    } else if (m.name === 'venueSight.remove') all.delete((m.args as CommandArgs<'venueSight.remove'>).id)
    else if (m.name === 'attachment.remove') {
      const { id } = m.args as CommandArgs<'attachment.remove'>
      for (const s of all.values()) if (s.planId === id) all.delete(s.id)
    }
  }
  const byPlan = new Map<string, VenueSightView[]>()
  for (const s of [...all.values()].sort(bySight)) byPlan.set(s.planId, [...(byPlan.get(s.planId) ?? []), s])
  return { of: (planId) => byPlan.get(planId) ?? [] }
}
