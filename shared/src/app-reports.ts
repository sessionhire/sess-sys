import { z } from 'zod'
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

/** Where one is at. Whoever sent it sees the same words on their page. */
export const REPORT_STATES = ['open', 'done', 'no'] as const
export type ReportState = (typeof REPORT_STATES)[number]
export const REPORT_STATE_LABELS: Record<ReportState, string> = { open: 'Open', done: 'Done', no: 'Not doing' }

export const REPORT_LENGTH = 2000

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
}

/** GET /api/reports: those still open, newest first, then the latest settled. */
export interface AppReports {
  reports: (AppReport & {
    from: { id: string; name: string } | null
    /** What they sent it on: "Safari on iPhone". */
    device: string | null
  })[]
}
