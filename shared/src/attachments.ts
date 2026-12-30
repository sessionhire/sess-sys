import { z } from 'zod'
import { FILE_TOO_BIG, fileTypeOf, MAX_FILE_BYTES, type FileType, type StoredFileInfo } from './documents.ts'
import { needed } from './plain.ts'
import { ARRAYCALC_GOES, arrayCalcTypeOf, riggingFileTypeOf } from './rigging-plot.ts'

/**
 * Documents kept on a venue, a client or a job (ADRs 0032 and 0196): a
 * venue's tech spec, floor plan and health and safety pack; a client's
 * contract, purchase orders and brief; a job's stage plot, run sheet and
 * rider. A job's and a venue's can be for the crew too, and are then on
 * the call sheet of everyone who has said yes to a call there. Each is a file, kept as people's documents are (ADR
 * 0029), or a link to where it's shared (a Dropbox or Google Drive page),
 * or both. The code calls them attachments, to keep them apart from
 * people's documents, which run out and are personal data; these are
 * neither.
 */

const id = z.string().min(1).max(64)

/** What a document can be kept on. */
export const ATTACHMENT_OWNERS = ['venue', 'client', 'job'] as const
export type AttachmentOwner = (typeof ATTACHMENT_OWNERS)[number]

/** The kinds each can have, in the order they're offered. */
export const ATTACHMENT_KINDS_OF = {
  venue: ['tech-spec', 'floor-plan', 'plan-3d', 'rigging', 'power', 'access', 'health-safety', 'folder', 'other'],
  client: ['contract', 'purchase-order', 'brief', 'brand', 'insurance-terms', 'folder', 'other'],
  job: ['stage-plot', 'rigging', 'run-sheet', 'rider', 'site-plan', 'folder', 'other'],
} as const satisfies Record<AttachmentOwner, readonly string[]>

export const ATTACHMENT_KINDS = [...new Set([...ATTACHMENT_KINDS_OF.job, ...ATTACHMENT_KINDS_OF.venue, ...ATTACHMENT_KINDS_OF.client])] as [
  (typeof ATTACHMENT_KINDS_OF)[AttachmentOwner][number],
  ...(typeof ATTACHMENT_KINDS_OF)[AttachmentOwner][number][],
]
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number]

export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = {
  'stage-plot': 'Stage plot',
  'run-sheet': 'Run sheet',
  rider: 'Rider',
  'site-plan': 'Site plan',
  'tech-spec': 'Tech spec',
  'floor-plan': 'Floor plan',
  'plan-3d': '3D plan',
  rigging: 'Rigging',
  power: 'Power',
  access: 'Access and load-in',
  'health-safety': 'Health and safety',
  contract: 'Contract',
  'purchase-order': 'Purchase order',
  brief: 'Brief',
  brand: 'Brand guidelines',
  'insurance-terms': 'Insurance they ask for',
  folder: 'Shared folder',
  other: 'Something else',
}

/** What a kind is called on what it's kept on: a job's rigging is its plot (ADR 0342), a venue's anything about its rigging. */
export const attachmentKindLabel = (kind: AttachmentKind, owner: AttachmentOwner) => (kind === 'rigging' && owner === 'job' ? ATTACHMENT_TITLES.rigging : ATTACHMENT_KIND_LABELS[kind])

/** Where a kind comes in the list of what it's kept on, in the order they're offered there. */
export const attachmentKindOrder = (d: Pick<Attachment, 'owner' | 'kind'>) => (ATTACHMENT_KINDS_OF[d.owner] as readonly AttachmentKind[]).indexOf(d.kind)

/** The title each kind starts with, which can be changed; one for something else is typed. */
export const ATTACHMENT_TITLES: Record<AttachmentKind, string> = {
  'stage-plot': 'Stage plot',
  'run-sheet': 'Run sheet',
  rider: 'Tech rider',
  'site-plan': 'Site plan',
  'tech-spec': 'Tech spec',
  'floor-plan': 'Floor plan',
  'plan-3d': '3D plan',
  rigging: 'Rigging plot',
  power: 'Power spec',
  access: 'Access and load-in',
  'health-safety': 'Health and safety pack',
  contract: 'Contract',
  'purchase-order': 'Purchase order',
  brief: 'Brief',
  brand: 'Brand guidelines',
  'insurance-terms': 'Insurance requirements',
  folder: 'Shared folder',
  other: '',
}

/** A venue's building in 3D (ADR 0311): the one kind whose file is a venue file, which the app draws. */
export const PLAN_3D = 'plan-3d' satisfies AttachmentKind
export const NOT_A_PLAN_3D = "That isn't a venue file. Add it from the venue's page, which makes one from a DWG, a DXF or a GLB."
export const PLAN_3D_KIND = "A 3D plan can't be made into another kind of document, nor another into a 3D plan. Add it afresh instead."

/** How every venue file starts, as the app, Pixel Map Maker and Throw Calc write one; and how a model kept as itself does (ADR 0334). */
const VENUE_HEAD = '{"format":"letissier/venue"'
const MODEL_HEAD = 'glTF'

/** A building can take more room than a PDF (ADR 0334): 40 MB, once it's been made as small as it goes. */
export const MAX_PLAN_BYTES = 40 * 1024 * 1024
export const PLAN_TOO_BIG = 'That comes to more than 40 MB, the most a 3D plan can be. Export only the parts of the building you need, or a simpler model.'
/** The most a file of this kind can be, and what's said of one that's more. */
export const mostBytesOf = (kind: string | undefined): { most: number; tooBig: string } => (kind === PLAN_3D ? { most: MAX_PLAN_BYTES, tooBig: PLAN_TOO_BIG } : { most: MAX_FILE_BYTES, tooBig: FILE_TOO_BIG })

/** An earlier file of a 3D plan, kept so a correction or a new drawing can be undone (ADR 0334). */
export interface PlanVersion {
  id: string
  bytes: number
  /** When it was put there. */
  at: string
  /** When another took its place, and what did. */
  leftAt: string
  why: 'new-file' | 'corrected' | 'put-back'
}
export const PLAN_VERSIONS_KEPT = 8
/** One of them put back, as it's written in the history. */
export const VENUE_PUT_BACK_ACTION = 'venuePlan.putBack'

/**
 * What a file put on a document of this kind is, by its first bytes: a venue file for a 3D plan, a PDF or a photo for any other.
 * A job's rigging plot can be an ArrayCalc file too, which only its name says (ADR 0342).
 */
export function attachmentFileTypeOf(kind: string | undefined, head: Uint8Array, { owner, name }: { owner?: string; name?: string } = {}): { type: FileType } | { refused: string } {
  if (kind === 'rigging' && owner === 'job') return riggingFileTypeOf(head, name)
  if (kind !== PLAN_3D) {
    const found = fileTypeOf(head)
    return 'refused' in found && head.length > 0 && arrayCalcTypeOf(name) ? { refused: ARRAYCALC_GOES } : found
  }
  const starts = (s: string) => String.fromCharCode(...head.subarray(0, s.length)) === s
  return starts(VENUE_HEAD) || starts(MODEL_HEAD) ? { type: 'venue' } : { refused: NOT_A_PLAN_3D }
}

/** A link the app will open: a web address, never one that runs code (javascript:) or opens something else. */
export const attachmentLink = z
  .string()
  .trim()
  .max(2000, 'The link can be up to 2,000 characters.')
  .refine((s) => {
    try {
      const u = new URL(s)
      return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname
    } catch {
      return false
    }
  }, "That link doesn't look right. Copy the whole address, starting https://.")

export interface Attachment {
  id: string
  /** What it's kept on, and which one. */
  owner: AttachmentOwner
  ownerId: string
  kind: AttachmentKind
  title: string
  /** Where it's shared, if that's how it came. */
  link: string | null
  /** The file's type and size, never its name or where it's kept; null for a link alone. */
  file: StoredFileInfo | null
  /**
   * For the crew too (ADR 0196): on the call sheet of everyone who has said yes to a call on the job or at the venue, and
   * read by staff crew and freelancers in the app. Off, only the office, directors and heads see it. A client's never is.
   */
  crew: boolean
  addedAt: string
}

/** Whether a document of this owner's starts as one for the crew: a job's and a venue's do, a client's never can. */
export const CREW_BY_DEFAULT: Record<AttachmentOwner, boolean> = { job: true, venue: true, client: false }

export interface AttachmentEntities {
  attachment: Attachment
}
export const ATTACHMENT_ENTITY_NAMES = ['attachment'] as const

/** What a document on a venue or client is, as typed: the same on the form and an upload's details. */
export const attachmentDetails = z
  .object({
    id,
    owner: z.enum(ATTACHMENT_OWNERS),
    ownerId: id,
    kind: z.enum(ATTACHMENT_KINDS),
    title: needed(100, 'The title', 'A title'),
    link: attachmentLink.nullable(),
    // Absent from a change a device saved before ADR 0196: what the owner's start as.
    crew: z.boolean().optional(),
  })
  .refine((a) => (ATTACHMENT_KINDS_OF[a.owner] as readonly string[]).includes(a.kind), { message: "That kind of document isn't one for here.", path: ['kind'] })
  .refine((a) => !(a.owner === 'client' && a.crew), { message: "A client's documents are only for the office: they can carry the prices agreed.", path: ['crew'] })
export type AttachmentDetails = z.infer<typeof attachmentDetails>

export const attachmentCommandSchemas = {
  /** Add a document as a link, or change one's details; a file it has stays. Works with no signal. */
  'attachment.save': attachmentDetails,
  /** Remove it; its file is deleted from the storage. */
  'attachment.remove': z.object({ id }),
} as const

/** Said while the server has no storage for files: a link works meanwhile (ADR 0032). */
export const FILES_WAIT_LINK =
  "Files wait on the storage bucket being set up (the BACKUP_S3_ settings on the server in Railway, docs/backups.md). Meanwhile, keep a link to where it's shared, such as Dropbox or Google Drive."

/** What the server records a file put on one as: not a command, as it carries the file. */
export const ATTACHMENT_FILE_ACTION = 'attachment.file'

/** A title as it reads mid-sentence: "the Heritage's floor plan"; one typed keeps its capitals, as they may be a name. */
export const attachmentTitleInSentence = (title: string) =>
  Object.values(ATTACHMENT_TITLES).some((t) => t && title.startsWith(t)) ? title.charAt(0).toLowerCase() + title.slice(1) : title

/**
 * What a link is, as far as its address says, with nothing fetched: "Google Drive folder", "Google Doc", "Dropbox", or
 * "link to example.com". Said under its title and on the call sheet, so a crew member knows it opens in Drive.
 */
export function linkLabel(link: string): string {
  let u: URL
  try {
    u = new URL(link)
  } catch {
    return `link to ${link}`
  }
  const host = u.hostname.replace(/^www\./, '')
  if (host === 'drive.google.com') {
    if (/\/folders\//.test(u.pathname)) return 'Google Drive folder'
    if (/^\/file\//.test(u.pathname)) return 'Google Drive file'
    return 'Google Drive'
  }
  if (host === 'docs.google.com') {
    if (u.pathname.startsWith('/document/')) return 'Google Doc'
    if (u.pathname.startsWith('/spreadsheets/')) return 'Google Sheet'
    if (u.pathname.startsWith('/presentation/')) return 'Google Slides'
    if (u.pathname.startsWith('/forms/')) return 'Google Form'
    return 'Google Drive'
  }
  if (host === 'dropbox.com' || host.endsWith('.dropbox.com')) return 'Dropbox'
  return `link to ${host}`
}

/** Whether a link is to a folder (Google Drive or Dropbox), so a new one can be called a shared folder. */
export function isFolderLink(link: string): boolean {
  try {
    const u = new URL(link)
    const host = u.hostname.replace(/^www\./, '')
    return (host === 'drive.google.com' && /\/folders\//.test(u.pathname)) || ((host === 'dropbox.com' || host.endsWith('.dropbox.com')) && /^\/(sh|scl\/fo)\//.test(u.pathname))
  } catch {
    return false
  }
}

/** Where a link goes, for a line under its title: "dropbox.com". */
export function linkHost(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '')
  } catch {
    return link
  }
}
