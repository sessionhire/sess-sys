import type { Attachment } from './attachments.ts'
import { dayLabel } from './crew-days.ts'
import { irishToday } from './day.ts'
import { fileTypeOf, NO_FILE, WEB_FILE, type FileType } from './documents.ts'
import { irishClock } from './dates.ts'

/**
 * A job's rigging plot (ADR 0342): the PDF the array was designed on, d&b's own ArrayCalc file, or both. The app keeps the
 * ArrayCalc file and passes it on, and never reads what is in it: crew open it in d&b's free ArrayCalc Viewer.
 */

/** The two files ArrayCalc makes that its viewer opens: the export for the viewer, and the whole project. */
const ARRAYCALC = { dbev: 'dbev', dbpr: 'dbpr' } as const satisfies Record<string, FileType>
export type ArrayCalcType = keyof typeof ARRAYCALC
export const isArrayCalc = (t: FileType | undefined): t is ArrayCalcType => !!t && t in ARRAYCALC
/** The one anyone can read comes first of two with the same title. */
export const readFirst = (a: Pick<Attachment, 'file'>, b: Pick<Attachment, 'file'>) => Number(isArrayCalc(a.file?.type)) - Number(isArrayCalc(b.file?.type))
/** By name, for a file field: neither has a type a browser knows. */
export const ARRAYCALC_ACCEPT = '.dbev,.dbpr'
/** Which of them a file is by its name, the only thing that says so. */
export const arrayCalcTypeOf = (name: string | undefined): ArrayCalcType | undefined => {
  const ext = /\.([a-z0-9]+)$/i.exec(name?.trim() ?? '')?.[1]?.toLowerCase()
  return ext === 'dbev' || ext === 'dbpr' ? ext : undefined
}

export const ARRAYCALC_GOES = 'That\'s an ArrayCalc file. It goes on a job, as a Rigging plot: choose that under What is it, then pick the file again.'
export const NOT_A_RIGGING_PLOT = "That isn't a file the app can keep as a rigging plot. Send the PDF, a photo, or the file from ArrayCalc, whose name ends .dbev or .dbpr."
export const ARRAYCALC_KIND = "An ArrayCalc file can only be a job's rigging plot. Add the other document afresh instead."

/** The most this device or the server will take for a web page, whatever its name says. */
const WEB_PAGE = /^\s*<(!doctype\s+html|html|svg|script|head|body|iframe)\b/i

/**
 * What a file put on a job's rigging plot is: a PDF or a photo by its first bytes, whatever it's called, or an ArrayCalc file by
 * its name. d&b don't publish how theirs start, so nothing is said of that; a web page called one is refused, and one is only ever
 * sent on as a download.
 */
export function riggingFileTypeOf(head: Uint8Array, name: string | undefined): { type: FileType } | { refused: string } {
  if (head.length === 0) return { refused: NO_FILE }
  const seen = fileTypeOf(head)
  if ('type' in seen) return seen
  if (WEB_PAGE.test(String.fromCharCode(...head).replace(/^\uFEFF|^\xEF\xBB\xBF/, ''))) return { refused: WEB_FILE }
  const type = arrayCalcTypeOf(name)
  return type ? { type } : { refused: NOT_A_RIGGING_PLOT }
}

type Plot = Pick<Attachment, 'id' | 'owner' | 'kind' | 'title' | 'file' | 'crew'> & { addedAt?: string }
const isPlot = (d: Pick<Plot, 'owner' | 'kind'>) => d.owner === 'job' && d.kind === 'rigging'
/** When what it opens last changed: its file, or the link as it was added. */
const since = (d: Plot) => d.file?.at ?? d.addedAt ?? ''
/** One design in one form: the same title, as the ArrayCalc file or as something to read. */
const formOf = (title: string, arrayCalc: boolean) => `${title.trim().replace(/\s+/g, ' ').toLowerCase()}|${arrayCalc ? 'arraycalc' : 'read'}`
const sameAs = (d: Plot) => formOf(d.title, isArrayCalc(d.file?.type))

/**
 * The rigging plots crew no longer see, each with the one that took its place: of those for the crew with the same title, only the
 * newest PDF (or photo, or link) and the newest ArrayCalc file are the design (ADR 0342). Another title is another stage or hang,
 * so none of those is ever hidden by one that isn't about it.
 */
export function replacedPlots<T extends Plot>(docs: readonly T[]): Map<string, T> {
  const newest = new Map<string, T>()
  const plots = docs.filter((d) => isPlot(d) && d.crew)
  for (const d of plots) {
    const best = newest.get(sameAs(d))
    // Every order ends on the id, so the sheet and every device agree.
    if (!best || since(d) > since(best) || (since(d) === since(best) && d.id > best.id)) newest.set(sameAs(d), d)
  }
  return new Map(plots.flatMap((d) => (newest.get(sameAs(d)) === d ? [] : [[d.id, newest.get(sameAs(d))!]])))
}

/** The one crew see now that a new one with this title, in this form, would take the place of. */
export function plotToReplace<T extends Plot>(docs: readonly T[], next: { id?: string | undefined; title: string; arrayCalc: boolean }): T | undefined {
  const others = docs.filter((d) => isPlot(d) && d.crew && d.id !== next.id)
  const already = replacedPlots(others)
  return others.find((d) => !already.has(d.id) && sameAs(d) === formOf(next.title, next.arrayCalc))
}

/** "added Wed 30 Dec, 14:05": said by each of a job's rigging plots, so a print in a pocket can be told from the one here. */
export function plotAdded(d: Plot, today?: string): string | undefined {
  const at = isPlot(d) ? since(d) : ''
  const when = new Date(at)
  return Number.isNaN(when.getTime()) ? undefined : `added ${dayLabel(irishToday(when), today)}, ${irishClock(when)}`
}

/** d&b's free app that opens an ArrayCalc file, and where each phone gets it. */
export const ARRAYCALC_VIEWER = {
  name: 'ArrayCalc Viewer',
  iphone: 'https://apps.apple.com/app/id1181023656',
  android: 'https://play.google.com/store/apps/details?id=com.dbaudio.ArrayCalcViewer',
} as const
