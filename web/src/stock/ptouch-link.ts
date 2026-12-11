import { PTOUCH_PROBLEMS, ptouchJob, ptouchStatusRequest, readPtouchStatus, type PtouchDots, type PtouchStatus, type PtouchTape } from '@sh/shared'
import { inApp } from '../native.ts'
import { canUseSerial, serialPtouch } from './ptouch-serial.ts'

/**
 * The way to a Brother P-touch over Bluetooth (ADR 0277). A web page can't
 * reach a Bluetooth printer that isn't Bluetooth Low Energy, so the iPhone
 * and Android apps carry the bytes: the app's Ptouch plugin lists the
 * printers paired with the phone, opens one, writes and reads, and closes.
 * On a computer, Chrome reaches one paired with it as a serial port
 * (ptouch-serial.ts), behind the same five calls.
 * What is said to the printer, and what its answers mean, is all here and in
 * shared/src/ptouch.ts, so both apps say the same.
 */

export interface PtouchPrinter {
  /** The phone's own name for the link: Android's Bluetooth address, the iPhone's accessory number. */
  id: string
  /** As the printer names itself, such as PT-E560BT1234. */
  name: string
}

interface PtouchPlugin {
  printers(): Promise<{ printers: PtouchPrinter[] }>
  /** Somewhere to pair one: the iPhone's own accessory picker; Android's Bluetooth settings. */
  find(): Promise<void>
  open(options: { id: string }): Promise<void>
  write(options: { data: string }): Promise<void>
  /** Up to `bytes` read within `timeoutMs`, perhaps none. */
  read(options: { bytes: number; timeoutMs: number }): Promise<{ data: string }>
  close(): Promise<void>
}

let plugin: PtouchPlugin | undefined | null

/** Where this device prints from: the phone app, Chrome on a computer, or nowhere (Safari, Firefox). */
export const ptouchWhere = (): 'app' | 'desk' | undefined => (inApp() ? 'app' : canUseSerial() ? 'desk' : undefined)

/** The app's Ptouch plugin, Chrome's serial port on a desk, or undefined in another browser or an older copy of the app. */
export async function ptouchPlugin(): Promise<PtouchPlugin | undefined> {
  if (plugin !== undefined) return plugin ?? undefined
  if (!inApp()) return (plugin = canUseSerial() ? serialPtouch : null) ?? undefined
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core')
    plugin = Capacitor.isPluginAvailable('Ptouch') ? registerPlugin<PtouchPlugin>('Ptouch') : null
  } catch {
    plugin = null
  }
  return plugin ?? undefined
}

const toBase64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0))

/** How a print went: done, or what stopped it in the crew's words; and the cassette the printer said it has, when it did. */
export type PtouchOutcome = { ok: true; loaded?: PtouchTape } | { ok: false; words: string; loaded?: PtouchTape }

/** Reads the printer's next 32-byte status, or undefined when none comes in time. */
async function nextStatus(p: PtouchPlugin, timeoutMs: number): Promise<PtouchStatus | undefined> {
  const { data } = await p.read({ bytes: 32, timeoutMs })
  return data ? readPtouchStatus(fromBase64(data)) : undefined
}

/**
 * Prints labels on a paired P-touch: asks how it is first, and stops with
 * what's wrong (no cassette, cover open, the wrong tube) before sending
 * anything; then sends the labels and waits for each to be printed and cut.
 * A printer that gives no status is sent the labels all the same.
 */
export async function printOnPtouch(printer: PtouchPrinter, labels: readonly PtouchDots[], tape: PtouchTape): Promise<PtouchOutcome> {
  const p = await ptouchPlugin()
  if (!p) return { ok: false, words: 'Print on the Brother from the Session Hire app on a phone, or from Chrome on a computer.' }
  try {
    await p.open({ id: printer.id })
  } catch {
    return { ok: false, words: `Couldn’t reach ${printer.name}. Turn it on, keep it close by, and try again.` }
  }
  try {
    await p.write({ data: toBase64(ptouchStatusRequest()) })
    const before = await nextStatus(p, 2500)
    if (before) {
      if (before.problems.length) return { ok: false, words: PTOUCH_PROBLEMS[before.problems[0]!], loaded: before.tape }
      if (before.tape && before.tape.id !== tape.id)
        return { ok: false, words: `${printer.name} has ${before.tape.name.toLowerCase()} in it, not ${tape.name.toLowerCase()}.`, loaded: before.tape }
    }
    await p.write({ data: toBase64(ptouchJob(labels, { tape, media: before?.tape ? before.media : undefined })) })
    if (!before) {
      // No answers from this printer: give it a moment to take the last of it before the link closes.
      await new Promise((r) => setTimeout(r, 2000))
      return { ok: true }
    }
    let done = 0
    while (done < labels.length) {
      // A label on a tube prints at 30 mm a second; a minute without a word means something is wrong.
      const s = await nextStatus(p, 60_000)
      if (!s) return { ok: false, words: `${printer.name} stopped answering. Check what it printed.`, loaded: before.tape }
      if (s.type === 0x02 || s.problems.length)
        return {
          ok: false,
          words: s.problems.length ? PTOUCH_PROBLEMS[s.problems[0]!] : 'The printer stopped with a problem. Check its screen.',
          loaded: s.tape,
        }
      if (s.type === 0x01) done++
    }
    return { ok: true, loaded: before.tape }
  } catch {
    return { ok: false, words: `The link to ${printer.name} dropped. Check what it printed, and try again.` }
  } finally {
    await p.close().catch(() => undefined)
  }
}
