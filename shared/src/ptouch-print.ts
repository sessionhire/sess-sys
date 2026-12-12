import {
  PTOUCH_PROBLEMS,
  ptouchJob,
  ptouchModel,
  ptouchStatusRequest,
  readPtouchStatus,
  type PtouchDots,
  type PtouchStatus,
  type PtouchTape,
} from './ptouch.ts'

/**
 * Printing on a P-touch, whichever way the bytes go (ADR 0277, 0278): the
 * apps' plugin, Chrome's USB, or the relay by the printer. Each gives the
 * same four calls, and this says the same thing through all of them: asks
 * how the printer is first, stops with what's wrong in the crew's words,
 * then sends the labels and waits for each to be printed and cut.
 */

export interface PtouchLink {
  open(): Promise<void>
  write(bytes: Uint8Array): Promise<void>
  /** Up to `bytes` read within `timeoutMs`, perhaps none. */
  read(bytes: number, timeoutMs: number): Promise<Uint8Array>
  close(): Promise<void>
}

/**
 * How a print went: done, or what stopped it in the crew's words, with how many labels the printer said were done
 * before it stopped when any were; and the cassette the printer said it has, when it did.
 */
export type PtouchOutcome = { ok: true; loaded?: PtouchTape } | { ok: false; words: string; loaded?: PtouchTape; printed?: number }

export interface PtouchPrintOptions {
  /** What to say when it can't be opened; by default, to check it's on and reachable. */
  unreachable?: (e: unknown) => string
  /** For tests: how long to give a printer that never answers to take the last of the labels. */
  settleMs?: number
}

async function nextStatus(link: PtouchLink, timeoutMs: number): Promise<PtouchStatus | undefined> {
  const bytes = await link.read(32, timeoutMs)
  return bytes.length ? readPtouchStatus(bytes) : undefined
}

/**
 * Prints labels on a P-touch: stops with what's wrong (no cassette, cover
 * open, the wrong tube or printer) before sending anything; then sends the
 * labels and waits for each. A printer that gives no status is sent the
 * labels all the same. The link is closed at the end.
 */
export async function ptouchPrint(
  link: PtouchLink,
  name: string,
  labels: readonly PtouchDots[],
  tape: PtouchTape,
  options: PtouchPrintOptions = {}
): Promise<PtouchOutcome> {
  try {
    await link.open()
  } catch (e) {
    return { ok: false, words: options.unreachable?.(e) ?? `Couldn’t reach ${name}. Turn it on, check it’s on the same Wi-Fi or cable, and try again.` }
  }
  try {
    await link.write(ptouchStatusRequest(tape.model))
    const before = await nextStatus(link, 2500)
    if (before) {
      if (before.model !== tape.model)
        return { ok: false, words: `${name} is a ${ptouchModel(before.model).name}, not the ${ptouchModel(tape.model).name} picked.`, loaded: before.tape }
      if (before.problems.length) return { ok: false, words: PTOUCH_PROBLEMS[before.problems[0]!], loaded: before.tape }
      if (before.tape && before.tape.id !== tape.id)
        return { ok: false, words: `${name} has ${before.tape.name.toLowerCase()} in it, not ${tape.name.toLowerCase()}.`, loaded: before.tape }
    }
    await link.write(ptouchJob(labels, { tape, media: before?.tape ? before.media : undefined }))
    if (!before) {
      // No answers from this printer: give it a moment to take the last of it before the link closes.
      await new Promise((r) => setTimeout(r, options.settleMs ?? 2000))
      return { ok: true }
    }
    let done = 0
    while (done < labels.length) {
      // A label on a tube prints at 30 mm a second; a minute without a word means something is wrong.
      const s = await nextStatus(link, 60_000)
      if (!s) return { ok: false, words: `${name} stopped answering. Check what it printed.`, loaded: before.tape, printed: done }
      if (s.type === 0x02 || s.problems.length)
        return {
          ok: false,
          words: s.problems.length ? PTOUCH_PROBLEMS[s.problems[0]!] : 'The printer stopped with a problem. Look at its lights, open and close its lid, and try again.',
          loaded: s.tape ?? before.tape,
          printed: done,
        }
      if (s.type === 0x01) done++
    }
    return { ok: true, loaded: before.tape }
  } catch {
    return { ok: false, words: `The link to ${name} dropped. Check what it printed, and try again.` }
  } finally {
    await link.close().catch(() => undefined)
  }
}

/** A label's dots, one bit each, eight to a byte, top bit first: an eighth of the size to send. */
export function packDots(dots: PtouchDots): { width: number; height: number; bits: Uint8Array } {
  const bits = new Uint8Array(Math.ceil((dots.width * dots.height) / 8))
  for (let i = 0; i < dots.data.length; i++) if (dots.data[i]) bits[i >> 3]! |= 0x80 >> (i & 7)
  return { width: dots.width, height: dots.height, bits }
}

export function unpackDots({ width, height, bits }: { width: number; height: number; bits: Uint8Array }): PtouchDots {
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = (bits[i >> 3]! >> (7 - (i & 7))) & 1
  return { width, height, data }
}

/** What a print through the relay answers: the cassette as its id. */
export type PtouchRelayPrinted = { ok: true; loaded?: string } | { ok: false; words: string; loaded?: string; printed?: number }
