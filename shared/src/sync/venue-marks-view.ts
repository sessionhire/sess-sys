import type { CommandArgs, Mutation } from '../commands.ts'
import { VENUE_MARK_KINDS, type VenueMark } from '../venue-marks.ts'

/** Marks on venues' 3D plans (ADR 0325) as a device sees them, its own waiting changes laid over what the server has sent. */

export interface VenueMarkView extends VenueMark {
  pending: boolean
}

export interface VenueMarksView {
  /** Every plan's, in the order `of` gives them. */
  all: VenueMarkView[]
  /** A plan's, by kind, then name as a person counts: R2 before R10. */
  of(planId: string): VenueMarkView[]
}

export function venueMarksView(entities: { venueMark?: Record<string, VenueMark> }, outbox: readonly (Mutation & { appliedSeq?: number })[], cursor: number): VenueMarksView {
  const all = new Map<string, VenueMarkView>()
  // Snapshots saved before these existed have no table for them.
  for (const m of Object.values(entities.venueMark ?? {})) all.set(m.id, { ...m, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'venueMark.save') {
      const a = m.args as CommandArgs<'venueMark.save'>
      all.set(a.id, { ...a, pending: true })
    } else if (m.name === 'venueMark.remove') all.delete((m.args as CommandArgs<'venueMark.remove'>).id)
    else if (m.name === 'attachment.remove') {
      // A plan goes with what's marked on it.
      const { id } = m.args as CommandArgs<'attachment.remove'>
      for (const mark of all.values()) if (mark.planId === id) all.delete(mark.id)
    }
  }
  const byPlan = new Map<string, VenueMarkView[]>()
  // Every order ends on the id, so two devices agree.
  const sorted = [...all.values()].sort(
    (a, b) => VENUE_MARK_KINDS.indexOf(a.kind) - VENUE_MARK_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name, 'en-IE', { numeric: true }) || a.id.localeCompare(b.id)
  )
  for (const m of sorted) byPlan.set(m.planId, [...(byPlan.get(m.planId) ?? []), m])
  return { all: sorted, of: (planId) => byPlan.get(planId) ?? [] }
}
