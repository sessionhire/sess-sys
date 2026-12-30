import {
  arraysToPlace,
  headsKit,
  layoutInWords,
  pictureStands,
  STOPPED,
  type JobView,
  type PlanPoint,
  type PlanSettings,
  type VenueMarkView,
  laidOut,
  onFloor,
  onPlan,
  type LayoutItemView,
  type View,
} from '@sh/shared'
import type { PlanLayer, PlanLine, VenueDef } from '../venue/types'
import type { JobLayout, OfferedScreen } from './VenueLayout.tsx'

/** What a job brings to one of its venue's rooms (ADR 0335), from what this device holds. */

/** The LED screens on the job's quote that aren't laid out yet, each with its size, its panels' weight and where the quote's picture has it. */
export function screensToPlace(view: View, job: JobView, planId: string): OfferedScreen[] {
  // The version being put together, or the one that counts; none for whoever isn't sent the money.
  const q = view.money.draftOf(job.id) ?? view.money.currentOf(job.id)
  if (!q) return []
  const placed = view.venueLayout.of(job.id)
  const places = q.picture && q.picture.plan === planId && pictureStands(q, job.venue?.id) ? q.picture.places : []
  const names = new Set(placed.map((i) => i.name))
  let n = 0
  return q.lines.flatMap((l) => {
    const model = l.screen && view.warehouse.models.find((m) => m.id === l.screen!.panel)
    if (!l.screen || !model?.panel) return []
    const { cols, rows, stands } = l.screen
    // The two sums the screen builder does (led-screen.ts), whose code only comes down with it.
    const [width, height] = [(cols * model.panel.widthMm) / 1000, (rows * model.panel.heightMm) / 1000]
    const weightKg = model.weightKg ? cols * rows * model.weightKg : null
    const many = Math.max(1, Math.round(l.qty))
    const first = n
    n += many
    const done = placed.filter((i) => i.lineId === l.id).length
    return Array.from({ length: Math.max(0, many - done) }, (_, i) => {
      let name = 'LED screen'
      for (let k = 2; names.has(name); k++) name = `LED screen ${k}`
      names.add(name)
      return {
        key: `${l.id} ${done + i}`,
        lineId: l.id,
        name,
        width,
        height,
        cols,
        rows,
        hung: stands === 'hung',
        weightKg,
        place: places[first + done + i],
      }
    })
  })
}

/** A quote's kit by name, for finding its line array boxes: each line by its product's name where it has one, and never a package's or a screen's own line, whose kit is the lines under it. */
export function kitNamed(view: View, job: JobView): { name: string; qty: number }[] {
  // The version being put together, or the one that counts; none for whoever isn't sent the money.
  const q = view.money.draftOf(job.id) ?? view.money.currentOf(job.id)
  if (!q) return []
  return q.lines.flatMap((l) =>
    l.kind !== 'kit' || l.words || headsKit(l) ? [] : [{ name: (l.modelId && view.warehouse.models.find((m) => m.id === l.modelId)?.name) || l.what, qty: l.qty }],
  )
}

/** Everything the open plan needs to lay the job out in it. */
export function jobLayoutIn(view: View, job: JobView, planId: string, mayLay: boolean): JobLayout {
  const others = view.venueLayout
    .jobsIn(planId)
    .filter((j) => j.projectId !== job.id)
    .flatMap((j) => {
      const found = view.jobs.jobs.find((x) => x.id === j.projectId)
      return found && !STOPPED.includes(found.status)
        ? [{ id: found.id, name: found.name, start: found.span?.start ?? '', items: view.venueLayout.of(found.id, planId) }]
        : []
    })
    .sort((a, b) => b.start.localeCompare(a.start))
  return {
    jobId: job.id,
    items: view.venueLayout.of(job.id, planId),
    mayLay,
    screens: mayLay ? screensToPlace(view, job, planId) : [],
    arrays: mayLay ? arraysToPlace(kitNamed(view, job), view.venueLayout.of(job.id)) : [],
    others,
  }
}

export const LAID = (items: readonly LayoutItemView[]) => `Laid out for this job: ${layoutInWords(items)}`

/**
 * The same as lines on two more layers of the drawing, for the Crewbox: it draws a venue's lines and nothing else, so it
 * shows what goes where with no change to it, on a box that may be older than this.
 */
export function layoutLayers(settings: PlanSettings, items: readonly LayoutItemView[], marks: readonly VenueMarkView[]): PlanLayer[] {
  const at = (right: number, toward: number): PlanPoint => onPlan(settings, { right, toward })
  const line = (points: PlanPoint[], closed: boolean): PlanLine => ({ points: points.flat(), closed })
  const things = items.map((i) => {
    const o = laidOut(settings, i)
    const a = (o.turn * Math.PI) / 180
    const corner = (x: number, z: number) => at(o.x + x * Math.cos(a) + z * Math.sin(a), o.z - x * Math.sin(a) + z * Math.cos(a))
    const [w, d] = [o.w / 2, o.d / 2]
    return line([corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)], true)
  })
  const signs = marks.flatMap((m) => {
    if (m.points.length > 1) return [line([...m.points], false)]
    const p = m.points[0] && onFloor(settings, m.points[0])
    // A cross half a metre over: a single point draws nothing.
    return p
      ? [line([at(p.right - 0.25, p.toward), at(p.right + 0.25, p.toward)], false), line([at(p.right, p.toward - 0.25), at(p.right, p.toward + 0.25)], false)]
      : []
  })
  return [
    { name: 'Job layout', lines: things },
    { name: 'Marked on it', lines: signs },
  ].filter((l) => l.lines.length)
}

/** A drawing with those layers on it. Another drawing by its id, so one job's is never taken for another's. */
export const withLayers = (def: VenueDef, layers: readonly PlanLayer[], jobId: string): VenueDef =>
  layers.length
    ? { ...def, id: `${def.id}-${jobId}`, layers: [...def.layers, ...layers.map((l) => ({ name: l.name, use: 'lines' as const, height: 0.01 }))] }
    : def
