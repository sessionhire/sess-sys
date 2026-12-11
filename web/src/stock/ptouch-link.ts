import { PTOUCH_PROBLEMS, ptouchJob, ptouchModel, ptouchStatusRequest, readPtouchStatus, type PtouchDots, type PtouchStatus, type PtouchTape } from '@sh/shared'
import { inApp } from '../native.ts'
import { canUseUsb, usbPtouch } from './ptouch-usb.ts'

/**
 * The way to a Brother P-touch (ADR 0277). A web page can't open a socket to
 * a printer on the Wi-Fi, nor reach one over Bluetooth Classic, so the
 * iPhone and Android apps carry the bytes: the app's Ptouch plugin opens the
 * PT-P900W by its address on the Wi-Fi, or lists the PT-E560BTs paired with
 * the phone and opens one, then writes and reads, and closes. On a computer,
 * Chrome reaches either over its USB cable (ptouch-usb.ts), behind the same
 * calls. What is said to the printer, and what its answers mean, is all here
 * and in shared/src/ptouch.ts, so every way says the same.
 */

export interface PtouchPrinter {
  /** The link's own name: net:host:port on the Wi-Fi, Android's Bluetooth address, the iPhone's accessory number, or usb-n on a desk. */
  id: string
  /** As the printer names itself, such as PT-E560BT1234, or its address on the Wi-Fi. */
  name: string
}

interface PtouchPlugin {
  printers(): Promise<{ printers: PtouchPrinter[] }>
  /** Somewhere to pair one: the iPhone's own accessory picker; Android's Bluetooth settings; Chrome's list of USB printers. */
  find(): Promise<void>
  open(options: { id: string }): Promise<void>
  write(options: { data: string }): Promise<void>
  /** Up to `bytes` read within `timeoutMs`, perhaps none. */
  read(options: { bytes: number; timeoutMs: number }): Promise<{ data: string }>
  close(): Promise<void>
}

let plugin: PtouchPlugin | undefined | null

/** Where this device prints from: the phone app, Chrome on a computer, or nowhere (Safari, Firefox). */
export const ptouchWhere = (): 'app' | 'desk' | undefined => (inApp() ? 'app' : canUseUsb() ? 'desk' : undefined)

/** The PT-P900W's raw port on the Wi-Fi. */
export const PTOUCH_PORT = 9100

/** A printer on the Wi-Fi by the address a person typed: an IP address or a name, perhaps with its own port. */
export function netPrinter(address: string): PtouchPrinter | undefined {
  const a = address
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '')
  if (!a || /\s/.test(a)) return undefined
  const v6 = /^\[(.+)\](?::(\d{1,5}))?$/.exec(a)
  const one = a.split(':').length === 2 ? a.split(':') : undefined
  const host = v6 ? v6[1]! : one ? one[0]! : a
  const p = Number((v6 ? v6[2] : one?.[1]) ?? PTOUCH_PORT)
  if (!host || !Number.isInteger(p) || p < 1 || p > 65535) return undefined
  return { id: `net:${host}:${p}`, name: p === PTOUCH_PORT ? host : `${host}:${p}` }
}

/** The app's Ptouch plugin, Chrome's USB on a desk, or undefined in another browser or an older copy of the app. */
export async function ptouchPlugin(): Promise<PtouchPlugin | undefined> {
  if (plugin !== undefined) return plugin ?? undefined
  if (!inApp()) return (plugin = canUseUsb() ? usbPtouch : null) ?? undefined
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
  } catch (e) {
    const said = e instanceof Error && e.message.startsWith('say:') ? e.message.slice(4) : undefined
    return { ok: false, words: said ?? `Couldn’t reach ${printer.name}. Turn it on, check it’s on the same Wi-Fi or cable, and try again.` }
  }
  try {
    await p.write({ data: toBase64(ptouchStatusRequest(tape.model)) })
    const before = await nextStatus(p, 2500)
    if (before) {
      if (before.model !== tape.model)
        return {
          ok: false,
          words: `${printer.name} is a ${ptouchModel(before.model).name}, not the ${ptouchModel(tape.model).name} picked.`,
          loaded: before.tape,
        }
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
