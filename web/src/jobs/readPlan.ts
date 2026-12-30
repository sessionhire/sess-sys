import { layerOfferNote, type LayerOffer } from '@sh/shared'
import { importVenue } from '../venue/importVenue'
import { marksOnLayers } from '../venue/plan'
import { packModel, packVenue } from '../venue/file'
import { squeeze } from './squeeze.ts'

/** Room for what a model is before it's packed small: its shapes come out at about half, its photographs as they are (ADR 0334). */
const MOST_MODEL_BYTES = 24 * 1024 * 1024

export interface ReadPlan {
  /** As it's kept: a drawing as JSON, a model as the GLB it is with the venue's settings in it. */
  file: ArrayBuffer
  notes: string[]
}

/** The venue file for a drawing, a model or a venue file picked. `venue` names it, unless it's a venue file with a name of its own. */
export async function readPlan(name: string, bytes: ArrayBuffer, venue: string): Promise<ReadPlan> {
  const { def, geometry, notes } = await importVenue(name, bytes, MOST_MODEL_BYTES)
  const named = /\.json$/i.test(name) ? def : { ...def, name: venue }
  // Layers named for rigging points, power or doors are offered as marks where the plan is marked (ADR 0325, point 9): said here, added there.
  if (geometry.kind === 'plan') return { file: new TextEncoder().encode(JSON.stringify(packVenue(named, geometry))).buffer as ArrayBuffer, notes: [...notes, ...(marksOnLayers(named, geometry.layers) as LayerOffer[]).map(layerOfferNote)] }
  // Packing it is worth having, not worth failing over: where this device can't, it goes as it is.
  const glb = await squeeze(geometry.glb).catch(() => geometry.glb)
  return { file: packModel({ ...named, kind: 'model' }, glb), notes }
}
