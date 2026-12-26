import { drawingChanged, drawingOf, MAY_BE_MOVED, onFloor, type PlanSettings, type VenueMark } from '@sh/shared'

/**
 * A venue's 3D plan as crew get it (ADR 0330): the building as it's drawn.
 * Layers the office has hidden, and the name of the file it came from,
 * stay behind, as nothing shows them.
 */

interface VenueFile {
  venue: { id: string; kind?: string; fileName?: string; metresPerUnit?: number; origin?: [number, number]; zUp?: boolean; layers?: { name: string; use?: string }[] }
  plan?: { name: string }[]
}

export function planForCrew(file: Buffer): VenueFile {
  const whole = JSON.parse(file.toString('utf8')) as VenueFile
  const layers = whole.venue.layers ?? []
  const hidden = new Set(layers.flatMap((l) => (l.use === 'hidden' ? [l.name] : [])))
  return {
    ...whole,
    venue: { ...whole.venue, fileName: '', layers: layers.filter((l) => !hidden.has(l.name)) },
    ...(whole.plan ? { plan: whole.plan.filter((l) => !hidden.has(l.name)) } : {}),
  }
}

/** What the page crew open draws: the building, its marks in metres on its floor, and what to say if the drawing isn't the one they were marked on. */
export interface CrewPlan {
  file: VenueFile
  marks: { kind: VenueMark['kind']; name: string; at: [number, number][]; height: number }[]
  moved: string
}

export function crewPlan(file: Buffer, marks: readonly VenueMark[]): CrewPlan {
  const plan = planForCrew(file)
  const { id, kind, metresPerUnit = 1, origin = [0, 0], zUp = false } = plan.venue
  const settings: PlanSettings = { id, kind: kind === 'model' ? 'model' : 'plan', metresPerUnit, origin, zUp }
  const now = drawingOf(settings)
  const moved = marks.filter((m) => m.drawing !== now)
  return {
    file: plan,
    marks: marks.map((m) => ({
      kind: m.kind,
      name: m.name,
      at: m.points.map((p) => {
        const { right, toward } = onFloor(settings, p)
        return [right, toward]
      }),
      height: m.height ?? 0,
    })),
    moved: moved.length ? `${drawingChanged(moved, marks)} ${MAY_BE_MOVED}` : '',
  }
}
