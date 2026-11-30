import type { ModelView } from './sync/stock-view.ts'

/**
 * Products the office adds, for the warehouse to finish (ADR 0223). The
 * office adds a product while quoting or planning, knowing its name and
 * little else; the warehouse has it in hand and fills in the rest. What's
 * missing is worked out from the product as it stands, so a product leaves
 * the list by itself once nothing is, and Finished takes it off whatever
 * it still lacks.
 */

export type FinishGap = 'photo' | 'weight' | 'power' | 'size' | 'stock'

type Finishable = Pick<ModelView, 'photo' | 'weightKg' | 'powerW' | 'lengthM' | 'rackMount' | 'units' | 'depthMm' | 'total' | 'tracking'>

/** What a product still lacks for the warehouse, in the order they'd fill it in with it in hand. */
export function finishGaps(m: Finishable): FinishGap[] {
  const gaps: FinishGap[] = []
  if (!m.photo) gaps.push('photo')
  if (m.weightKg === null || m.weightKg === undefined) gaps.push('weight')
  // A cable (one with a length, ADR 0202) draws nothing; anything else says so with a 0.
  if ((m.powerW === null || m.powerW === undefined) && (m.lengthM === null || m.lengthM === undefined)) gaps.push('power')
  if (m.rackMount && (m.units === null || m.units === undefined || m.depthMm === null || m.depthMm === undefined)) gaps.push('size')
  if (m.total === 0) gaps.push('stock')
  return gaps
}

/** A gap in a few words, as on the list and the product's page: "a photo", "labels" or "a count". */
export function finishGapWords(gap: FinishGap, m: Pick<ModelView, 'tracking'>): string {
  switch (gap) {
    case 'photo':
      return 'a photo'
    case 'weight':
      return 'its weight'
    case 'power':
      return 'its power'
    case 'size':
      return 'its rack units and depth'
    case 'stock':
      return m.tracking === 'bulk' ? 'a count' : 'labels'
  }
}

/** Stock › To finish: products the office added that still lack something, the longest waiting first (by product number). */
export function toFinish<M extends Finishable & Pick<ModelView, 'toFinish' | 'mistake' | 'codeNumber' | 'name'>>(models: Iterable<M>): M[] {
  return [...models]
    .filter((m) => m.toFinish && !m.mistake && finishGaps(m).length > 0)
    .sort((a, b) => (a.codeNumber ?? Infinity) - (b.codeNumber ?? Infinity) || a.name.localeCompare(b.name))
}
