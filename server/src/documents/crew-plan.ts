import { isGlb, settingsOf, withSettings, type VenueFile } from './venue-file.ts'
import { drawingChanged, drawingOf, laidOut, MAY_BE_MOVED, onFloor, type LaidOut, type LayoutItem, type PlanSettings, type VenueMark, type VenueSight } from '@sh/shared'

/**
 * A venue's 3D plan as crew get it (ADR 0330): the building as it's drawn.
 * Layers the office has hidden, and the name of the file it came from,
 * stay behind, as nothing shows them.
 */

export function planForCrew(file: Buffer): Buffer {
  // A model has no layers to hide: only the name of the file it came from goes.
  if (isGlb(file)) return withSettings(file, { ...settingsOf(file), fileName: '' })
  const whole = JSON.parse(file.toString('utf8')) as VenueFile
  const layers = whole.venue.layers ?? []
  const hidden = new Set(layers.flatMap((l) => (l.use === 'hidden' ? [l.name] : [])))
  return Buffer.from(JSON.stringify({
    ...whole,
    venue: { ...whole.venue, fileName: '', layers: layers.filter((l) => !hidden.has(l.name)) },
    ...(whole.plan ? { plan: whole.plan.filter((l) => !hidden.has(l.name)) } : {}),
  }))
}

/** What the page crew open draws: the building, its marks in metres on its floor, and what to say if the drawing isn't the one they were marked on. */
export interface CrewPlan {
  /** The building, or null for a model, which the page asks for on its own as it's far too large to write out in here. */
  file: VenueFile | null
  marks: { kind: VenueMark['kind']; name: string; at: [number, number][]; height: number }[]
  /** What their job has where in it (ADR 0335). */
  layout: LaidOut[]
  /** What it looks like (ADR 0337), in metres from its middle; each one's file is asked for on its own. */
  sights: PlacedSight[]
  moved: string
}
export interface PlacedSight extends Pick<VenueSight, 'id' | 'kind' | 'name' | 'up' | 'turn' | 'size' | 'bytes'> {
  x: number
  z: number
}

/** What of a plan's settings places on it need. */
export function planSettings(file: Buffer): PlanSettings {
  const { id, kind, metresPerUnit = 1, origin = [0, 0], zUp = false } = settingsOf(file)
  return { id, kind: kind === 'model' ? 'model' : 'plan', metresPerUnit, origin, zUp }
}

export function crewPlan(file: Buffer, marks: readonly VenueMark[], layout: readonly LayoutItem[] = [], sights: readonly VenueSight[] = []): CrewPlan {
  const settings = planSettings(file)
  const now = drawingOf(settings)
  const all = [...marks, ...layout, ...sights]
  const moved = all.filter((m) => m.drawing !== now)
  return {
    file: isGlb(file) ? null : (JSON.parse(planForCrew(file).toString('utf8')) as VenueFile),
    marks: marks.map((m) => ({
      kind: m.kind,
      name: m.name,
      at: m.points.map((p) => {
        const { right, toward } = onFloor(settings, p)
        return [right, toward]
      }),
      height: m.height ?? 0,
    })),
    layout: layout.map((i) => laidOut(settings, i)),
    sights: sights.map((s) => {
      const { right: x, toward: z } = onFloor(settings, s.at)
      return { id: s.id, kind: s.kind, name: s.name, up: s.up, turn: s.turn, size: s.size, bytes: s.bytes, x, z }
    }),
    moved: moved.length ? `${drawingChanged(moved, all)} ${MAY_BE_MOVED}` : '',
  }
}
