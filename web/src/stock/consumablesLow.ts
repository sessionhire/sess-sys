import { runningLow, type ModelView, type View } from '@sh/shared'

/** On hand now (ADR 0285): counted in stock, less what is out with jobs. */
export const onHand = (view: View, m: ModelView) => Math.max(0, m.countedTotal - view.moves.countedOut(m.id))

/** How many consumables are at or below the level to order more at, for Stock's More list. */
export function consumablesLow(view: View): number {
  if (!view.consumables.all.length) return 0
  const models = new Map(view.warehouse.models.map((m) => [m.id, m]))
  return view.consumables.all.filter((c) => {
    const m = models.get(c.id)
    return !!m && !m.mergedInto && runningLow(c, onHand(view, m))
  }).length
}
