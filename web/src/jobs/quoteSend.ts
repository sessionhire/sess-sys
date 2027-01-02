import { useSyncExternalStore } from 'react'

/**
 * The draft quote's Send, by job, so the job's Next button can be it (ADR 0166): with the quote finished, Next says Send quote
 * and a press of it does what the draft's own Send does, the email to the client with the PDF on it, or, while quotes don't go
 * by email, the numbered PDF to send. The draft says what its Send would do while it's open on the Quote tab; from another tab,
 * Next opens the Quote tab and asks the draft to send as it opens.
 */
export interface DraftSend {
  /** What the press says: "Send quote", "Generate PDF", or what stops it ("Send: 2 lines to finish"). */
  label: string
  /** Nothing stops it: the quote is whole and saved, or saving. */
  ready: boolean
  /** The email to the client is open under the quote, so its own Send is the press. */
  composing: boolean
  /** Its press is under way: marking it sent, before the PDF opens. */
  busy?: boolean
  press: () => void
  /** What it comes to before VAT, in words, for the phone's quote bar (ADR 0261). */
  net: string
  /** How the draft stands, in the strip's words: "Saved", "Saving…", "Line 3 not saved"; empty while there's nothing to say. */
  saved: string
  /** The lines are at the most a quote holds, so nothing more can be added. */
  full: boolean
  /** Opens the way to add kit, crew or one of the rarer things at the foot of the lines, and goes there (ADR 0261). */
  add: (what: QuoteAdd) => void
}

/** What the phone's quote bar adds from its Edit side (ADR 0261): kit, crew, or the rest under More. */
export type QuoteAdd = 'kit' | 'crew' | 'more'

const sends = new Map<string, DraftSend>()
const heard = new Set<() => void>()
const tell = () => {
  for (const f of heard) f()
}

/** Said by a draft while it's open; `undefined` once it closes. */
export function setDraftSend(jobId: string, send: DraftSend | undefined) {
  const was = sends.get(jobId)
  if (!send) {
    if (!was) return
    sends.delete(jobId)
    return tell()
  }
  if (
    was &&
    was.label === send.label &&
    was.ready === send.ready &&
    was.composing === send.composing &&
    !!was.busy === !!send.busy &&
    was.net === send.net &&
    was.saved === send.saved &&
    was.full === send.full
  ) {
    // The same words: keep the newest press without redrawing Next.
    sends.set(jobId, send)
    return
  }
  sends.set(jobId, send)
  tell()
}

/** The draft's Send for a job, while its draft is open on the Quote tab. */
export function useDraftSend(jobId: string): DraftSend | undefined {
  return useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => sends.get(jobId)
  )
}

/** Next pressed away from the Quote tab: the draft sends once it opens there. */
const asked = new Set<string>()
export const askToSend = (jobId: string) => void asked.add(jobId)

/** Whether Next asked the draft to send as it opened; asked once. */
export function takeAskToSend(jobId: string): boolean {
  return asked.delete(jobId)
}

/**
 * Where the email to the client is while it goes (ADR 0171), by job, so Next says the same as the email's own Send: saving
 * the changes, sending, checking whether it went. Nothing while the box is only open.
 */
const going = new Map<string, string>()
export function setSendingWords(jobId: string, words: string | undefined) {
  if (going.get(jobId) === words) return
  if (words) going.set(jobId, words)
  else going.delete(jobId)
  tell()
}
export function useSendingWords(jobId: string): string | undefined {
  return useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => going.get(jobId)
  )
}

/**
 * Next asked for the email again, its last one having bounced (ADR 0172): the job's Quote tab opens the email on the
 * current version with the addresses it went to, to put right. A count, so each press is heard once.
 */
const againAsked = new Map<string, number>()
export function askToEmailAgain(jobId: string) {
  againAsked.set(jobId, (againAsked.get(jobId) ?? 0) + 1)
  tell()
}
export function useEmailAgainAsked(jobId: string): number {
  return useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => againAsked.get(jobId) ?? 0
  )
}

/**
 * Which side of the phone's quote bar is out, by job (ADR 0261): Edit, with Add kit, Add crew and More, or Client, with the
 * Send and the PDF. Kept for the visit, so a person who turned it is still where they left it when they come back to the tab.
 */
export type QuoteMode = 'edit' | 'client'
const modes = new Map<string, QuoteMode>()
/** The draft each job's side was last kept for. */
const draftOf = new Map<string, string>()

/**
 * The side a job's quote is on, on a phone: the bar's and the page's (ADR 0262). It starts on Edit, where the quote is changed,
 * and stays as it's left for the visit; a Send brings Client out. A draft whose email to the client was left part written
 * (`startOn`, ADR 0380) opens on Client, where that email is.
 */
export function useQuoteMode(jobId: string, draftId?: string, startOn?: QuoteMode): [QuoteMode, (mode: QuoteMode) => void] {
  // Another draft of the job's, its next version say, opens on Edit as any quote does. Said by the draft's page as it's drawn,
  // before the side is read, so the page and the bar never draw the last draft's side.
  if (draftId !== undefined && draftOf.get(jobId) !== draftId) {
    draftOf.set(jobId, draftId)
    if (startOn && startOn !== 'edit') modes.set(jobId, startOn)
    else modes.delete(jobId)
  }
  const mode = useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => modes.get(jobId) ?? 'edit'
  )
  return [
    mode,
    (next) => {
      if ((modes.get(jobId) ?? 'edit') === next) return
      modes.set(jobId, next)
      tell()
    },
  ]
}
