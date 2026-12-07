import { z } from 'zod'
import { attachmentLink } from './attachments.ts'
import { text } from './plain.ts'

/**
 * Help on site (Colly, 7 December 2026; ADR 0248): what someone standing in
 * front of a piece of kit that won't behave needs from its label. Each
 * product keeps a link to its manual and its own set-up notes, written by
 * whoever runs the stock for whoever is on site; an item's page, which is
 * what a scan opens, shows them first, with what went wrong with others of
 * the same product before and what fixed it.
 *
 * The manual is a link, as a job's shared folder is (ADR 0196), not a file
 * kept here: the maker's own page stays current, and nothing is copied.
 * The set-up notes are kept on the device with the rest of the stock list,
 * so they are there with no signal; the manual needs one.
 */

/**
 * A product's manual: a web address, or empty for none. Its host is a name with a dot in it and nothing a browser would
 * have to escape: one browser reads "https://the blue folder" as an address and another doesn't, so it's settled here.
 */
export const manualLink = z.union([
  z.literal(''),
  attachmentLink.refine((s) => /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]|$)/i.test(s), "That link doesn't look right. Copy the whole address, starting https://."),
])

export const MOST_SETUP_NOTES = 4000
/** A product's set-up notes: how to rig, patch and start it, and what to check when it won't work. */
export const setupNotes = text(MOST_SETUP_NOTES, 'The set-up notes')

/** A manual's link in a few words: where it goes, never fetched. "manuals.shure.com", or "a PDF on shure.com". */
export function manualWhere(link: string): string {
  try {
    const u = new URL(link)
    const host = u.hostname.replace(/^www\./, '')
    return /\.pdf$/i.test(u.pathname) ? `a PDF on ${host}` : host
  } catch {
    return ''
  }
}

type PastFault = { id: string; kind: string; modelId: string; assetId: string | null; note: string; repair: string; outcome: string | null; closedAt: string | null; at: string }

/** Something that went wrong with one of a product before, and what was done about it. */
export interface PastFix {
  id: string
  /** What was wrong, as reported. */
  note: string
  /** What was done about it. */
  repair: string
  /** When it was sorted out. */
  closedAt: string
  /** The item it was on; null for counted kit. */
  assetId: string | null
}

/** The most past fixes shown before "more". */
export const FIXES_SHOWN = 3

/**
 * What fixed a product's faults before, newest first: damage that was fixed
 * or turned out not to be a fault, where someone wrote both what was wrong
 * and what was done, as only the two together help the next person. Kit
 * that went missing or was written off teaches nothing on site.
 */
export function pastFixes(faults: readonly PastFault[], modelId: string): PastFix[] {
  return faults
    .filter((f) => f.modelId === modelId && f.kind === 'damaged' && (f.outcome === 'fixed' || f.outcome === 'not-faulty') && f.closedAt && f.note.trim() && f.repair.trim())
    .sort((a, b) => b.closedAt!.localeCompare(a.closedAt!) || b.id.localeCompare(a.id))
    .map((f) => ({ id: f.id, note: f.note.trim(), repair: f.repair.trim(), closedAt: f.closedAt!, assetId: f.assetId }))
}

/** Whether a product has any help to show: a manual, set-up notes or a past fix. */
export const hasHelp = (m: { manualLink?: string; setupNotes?: string }, fixes: readonly PastFix[]) => !!m.manualLink || !!m.setupNotes?.trim() || fixes.length > 0
