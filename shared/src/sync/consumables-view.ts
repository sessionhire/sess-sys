import type { CommandArgs, Mutation } from '../commands.ts'
import type { Consumable, ConsumableUse } from '../consumables.ts'

/**
 * Consumables (ADR 0285) as a device sees them: the products marked as used up on jobs, and what each job used, with
 * this device's own waiting changes laid over them.
 */

export interface ConsumableView extends Consumable {
  pending: boolean
}
export interface ConsumableUseView extends ConsumableUse {
  pending: boolean
}

export interface ConsumablesView {
  /** The products marked as used up on jobs. */
  all: ConsumableView[]
  /** Every settling of what a job used, oldest first. */
  uses: ConsumableUseView[]
  /** A product, if it's marked as used up on jobs. */
  of(modelId: string): ConsumableView | undefined
  /** What a job has used, a settling at a time. */
  usesOf(projectId: string): ConsumableUseView[]
  /** How many of a product a job has used. */
  usedOn(projectId: string, modelId: string): number
  /** How many of a product were used on jobs settled on or after a day. */
  usedSince(modelId: string, day: string): number
}

const WAITING = '9999-12-31T00:00:00.000Z'

export function consumablesView(
  entities: { consumable?: Record<string, Consumable>; consumableUse?: Record<string, ConsumableUse> },
  outbox: readonly (Mutation & { appliedSeq?: number })[],
  cursor: number,
): ConsumablesView {
  const marked = new Map<string, ConsumableView>()
  for (const c of Object.values(entities.consumable ?? {})) marked.set(c.id, { ...c, pending: false })
  const uses = new Map<string, ConsumableUseView>()
  for (const u of Object.values(entities.consumableUse ?? {})) uses.set(u.id, { ...u, pending: false })
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'consumable.set') {
      const a = m.args as CommandArgs<'consumable.set'>
      if (a.used) marked.set(a.modelId, { id: a.modelId, reorderAt: a.reorderAt, setAt: marked.get(a.modelId)?.setAt ?? WAITING, pending: true })
      else marked.delete(a.modelId)
    } else if (m.name === 'consumable.used') {
      const a = m.args as CommandArgs<'consumable.used'>
      if (uses.has(a.id)) continue
      uses.set(a.id, { id: a.id, projectId: a.projectId, modelId: a.modelId, qty: a.qty, by: null, at: new Date(m.createdAt).toISOString(), pending: true })
    }
  }
  const byJob = new Map<string, ConsumableUseView[]>()
  const ordered = [...uses.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  for (const u of ordered) {
    const list = byJob.get(u.projectId)
    if (list) list.push(u)
    else byJob.set(u.projectId, [u])
  }
  const all = [...marked.values()].sort((a, b) => a.id.localeCompare(b.id))
  return {
    all,
    uses: ordered,
    of: (modelId) => marked.get(modelId),
    usesOf: (projectId) => byJob.get(projectId) ?? [],
    usedOn: (projectId, modelId) => (byJob.get(projectId) ?? []).filter((u) => u.modelId === modelId).reduce((n, u) => n + u.qty, 0),
    usedSince: (modelId, day) => [...uses.values()].filter((u) => u.modelId === modelId && u.at.slice(0, 10) >= day).reduce((n, u) => n + u.qty, 0),
  }
}
