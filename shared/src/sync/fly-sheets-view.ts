import type { CommandArgs, Mutation } from '../commands.ts'
import { bySheetName, contentOf, issuedRows, takesTick, type FlySheet } from '../fly-sheet.ts'

/** Jobs' fly sheets (ADR 0390) as a device sees them, its own waiting changes laid over what the server has sent. */

export interface FlySheetView extends FlySheet {
  pending: boolean
}
export interface FlySheetsView {
  /** A job's, by name. For someone who doesn't make them, only what's been issued. */
  of(jobId: string): FlySheetView[]
}

export function flySheetsView(entities: { flySheet?: Record<string, FlySheet> }, outbox: readonly (Mutation & { appliedSeq?: number })[], cursor: number): FlySheetsView {
  const all = new Map<string, FlySheetView>()
  // Snapshots saved before these existed have no table for them.
  for (const s of Object.values(entities.flySheet ?? {})) all.set(s.id, { ...s, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'flySheet.save') {
      const a = m.args as CommandArgs<'flySheet.save'>
      const was = all.get(a.id)
      all.set(a.id, { id: a.id, jobId: was?.jobId ?? a.jobId, ...contentOf(a), rev: (was?.rev ?? 0) + 1, issued: was?.issued ?? null, ticks: was?.ticks ?? [], opened: was?.opened ?? [], pending: true })
    } else if (m.name === 'flySheet.remove') all.delete((m.args as CommandArgs<'flySheet.remove'>).id)
    else if (m.name === 'flySheet.issue') {
      const a = m.args as CommandArgs<'flySheet.issue'>
      const was = all.get(a.id)
      if (was && was.rev === a.rev) all.set(a.id, { ...was, issued: { ...issuedRows(was, was.issued), at: m.createdAt, by: a.by ?? null, sheet: contentOf(was) }, pending: true })
    } else if (m.name === 'flySheet.tick') {
      const { id, by, ...t } = m.args as CommandArgs<'flySheet.tick'>
      const was = all.get(id)
      if (was?.issued && takesTick(was.issued, was.ticks.find((x) => x.row === t.row), t))
        all.set(id, { ...was, ticks: [...was.ticks.filter((x) => x.row !== t.row), { ...t, by: by ?? null }], pending: true })
    } else if (m.name === 'flySheet.open') {
      const { id, by, version, at } = m.args as CommandArgs<'flySheet.open'>
      const was = all.get(id)
      if (was && by) all.set(id, { ...was, opened: [...was.opened.filter((o) => o.personId !== by), { personId: by, version, at }] })
    }
  }
  const byJob = new Map<string, FlySheetView[]>()
  for (const s of [...all.values()].sort(bySheetName)) byJob.set(s.jobId, [...(byJob.get(s.jobId) ?? []), s])
  return { of: (jobId) => byJob.get(jobId) ?? [] }
}
