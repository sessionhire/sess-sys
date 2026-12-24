import { z } from 'zod'
import type { FileType } from './documents.ts'
import { text } from './plain.ts'

/**
 * Bugs and ideas about the app itself (ADR 0317), sent by freelancers from their own page and read by the office and
 * directors under Admin › Reports. Kept on the server only: devices never hold a copy.
 */

export const REPORT_KINDS = ['bug', 'idea'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

/** As whoever sends one chooses it, and as the office's list names it. */
export const REPORT_KIND_ASKS: Record<ReportKind, string> = { bug: "Something isn't working", idea: 'I have an idea' }
export const REPORT_KIND_LABELS: Record<ReportKind, string> = { bug: 'Bug', idea: 'Idea' }

/** Where one is at (ADR 0322), in the order it goes. Whoever sent it sees the same words on their page. */
export const REPORT_STATES = ['open', 'looking', 'building', 'done', 'no'] as const
export type ReportState = (typeof REPORT_STATES)[number]
export const REPORT_STATE_LABELS: Record<ReportState, string> = { open: 'Sent', looking: 'Looking into it', building: 'Being built', done: 'Live', no: 'Not doing' }
/** Nothing more is coming on it: it's in the app, or it isn't going to be. */
export const reportOver = (state: ReportState) => state === 'done' || state === 'no'
/** How long the sender's own page says one is live or not being done, near its foot. */
export const REPORT_NEWS_DAYS = 14

export const REPORT_LENGTH = 2000
/** The most screenshots with one (ADR 0319), and the kinds every browser can show: an iPhone makes a JPEG of its own kind of photo for these. */
export const REPORT_SHOTS = 3
export const SHOT_TYPES = ['jpeg', 'png', 'webp'] as const satisfies readonly FileType[]
export type ShotType = (typeof SHOT_TYPES)[number]

/** What the form on their page sends. */
export const reportSent = z.object({
  kind: z.enum(REPORT_KINDS, { message: "Say whether something isn't working or you have an idea." }),
  what: text(REPORT_LENGTH, 'It').pipe(z.string().min(1, 'Say what it is first.')),
})

/** What the office says of one. */
export const reportSettled = z.object({ state: z.enum(REPORT_STATES) })

export interface AppReport {
  id: string
  kind: ReportKind
  what: string
  state: ReportState
  sentAt: string
  /** When it was last said where it's at; null until then. */
  movedAt: string | null
  /** Its screenshots, by id, in the order sent. */
  shots: string[]
}

/** GET /api/reports: those still going, newest first, then the latest live or not being done. */
export interface AppReports {
  reports: (AppReport & {
    from: { id: string; name: string } | null
    /** What they sent it on: "Safari on iPhone". */
    device: string | null
    /** Its issue on GitHub (ADR 0322), once there is one. */
    issue: { number: number; url: string } | null
  })[]
}

/** Where the office's devices read one of a report's screenshots. */
export const reportShotPath = (report: string, shot: string) => `/api/reports/${encodeURIComponent(report)}/shots/${encodeURIComponent(shot)}`
