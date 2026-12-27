import { clientTurns, drawingOf, type LaidOut, type QuotePicture } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { attachmentFileKeyOf } from '../documents/attachments.ts'
import { planSettings } from '../documents/crew-plan.ts'
import { FileGone, FileLocked, type DocumentFiles } from '../documents/files.ts'
import { isGlb, settingsOf, withSettings, type VenueFile } from '../documents/venue-file.ts'
import type { Standing } from './accept-page.ts'
import type { Sheet } from './quote-pdf.ts'

/**
 * What a client gets of a venue to turn in 3D (ADR 0336). A link can be passed on, so it's put together from nothing rather
 * than by taking things out: of a drawing, only its walls and its stages, under names of ours. What's marked on it, the job's
 * layout, the layers, the file's name and the plan's own never go.
 */

/** The drawing and size its screens were placed in: a place in metres means nothing in another. */
export function placedIn(file: Buffer): string {
  const s = planSettings(file)
  return [drawingOf(s), s.metresPerUnit, ...s.origin].join(' ')
}

/** Whether the client may turn it: while the quote shows its picture, and still has something to say to them. */
export const mayTurn = (sheet: Sheet, standing: Standing): boolean =>
  !!sheet.picture && !!sheet.q.picture && clientTurns(sheet.q.picture) !== 'nothing' && (standing === 'open' || standing === 'accepted' || standing === 'lapsed')

export function drawingForClient(file: Buffer): VenueFile {
  const { venue, plan = [] } = JSON.parse(file.toString('utf8')) as { venue: Omit<VenueFile['venue'], 'layers'> & { layers?: { name: string; use?: string; height?: number }[] }; plan?: { name: string; lines?: unknown }[] }
  const shown = (venue.layers ?? []).flatMap((l, i) => (l.use === 'walls' || l.use === 'platform' ? [{ was: l.name, name: `${l.use === 'walls' ? 'Walls' : 'Stage'} ${i + 1}`, use: l.use, height: l.height ?? 0 }] : []))
  return {
    format: 'letissier/venue',
    version: 1,
    venue: { id: 'venue', name: '', kind: 'plan', fileName: '', metresPerUnit: venue.metresPerUnit ?? 1, origin: venue.origin ?? [0, 0], zUp: false, layers: shown.map(({ was: _, ...l }) => l) },
    plan: shown.flatMap((l) => plan.filter((p) => p.name === l.was).map((p) => ({ name: l.name, lines: p.lines }))),
  }
}

/** A model is one piece, so it goes whole: only when the office said the room does. */
export function modelForClient(file: Buffer): Buffer {
  const { metresPerUnit = 1, origin = [0, 0], zUp = false } = settingsOf(file)
  return withSettings(file, { id: 'venue', name: '', kind: 'model', fileName: '', metresPerUnit, origin, zUp, layers: [] })
}

/** The room round the screens, or nothing when it isn't to be shown, isn't there, or isn't the one they were placed in. */
export async function clientRoom(q: Queryable, files: DocumentFiles | undefined, p: QuotePicture): Promise<{ drawing?: VenueFile; model?: Buffer } | undefined> {
  if (clientTurns(p) !== 'room' || !p.placedIn || !files?.on) return undefined
  const key = await attachmentFileKeyOf(q, p.plan)
  if (!key) return undefined
  try {
    const file = await files.read(key)
    if (placedIn(file) !== p.placedIn) return undefined
    return isGlb(file) ? { model: file } : { drawing: drawingForClient(file) }
  } catch (err) {
    if (err instanceof FileGone || err instanceof FileLocked) return undefined
    throw err
  }
}

/** The screens where they stand, with the job's name on them. With no room round them, what they stood on is gone, so they come down by its height. */
export function clientScreens(p: QuotePicture, job: string, inRoom: boolean): LaidOut[] {
  const screens = p.screens ?? []
  const stood = p.places.filter((_, i) => !screens[i]?.hung).map((at) => at.up)
  const down = inRoom || !stood.length ? 0 : Math.min(...stood)
  return p.places.flatMap((at, i) => {
    const s = screens[i]
    return s ? [{ kind: 'screen' as const, name: job, x: at.x, z: at.z, up: Math.max(0, at.up - down), turn: at.turn, w: s.w, h: s.h, d: 0.1, hung: s.hung, cols: s.cols, rows: s.rows, weightKg: null, note: '' }] : []
  })
}
