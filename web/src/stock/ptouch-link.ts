import { packDots, ptouchPrint, ptouchTape, type PtouchDots, type PtouchOutcome, type PtouchRelayPrinted, type PtouchTape } from '@sh/shared'
import { post } from '../server.ts'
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

export type { PtouchOutcome }

/** The PT-P900W through the Brother relay (ADR 0278): any device signed in, any browser. */
export const RELAY_PRINTER: PtouchPrinter = { id: 'relay', name: 'PT-P900W (relay)' }

/** Labels a request through the relay: each run of them is checked and printed in turn, so none is too big to send. */
const PER_REQUEST = 10

/** Prints through the relay, a few labels a request, stopping at the first that doesn't print. */
async function printThroughRelay(labels: readonly PtouchDots[], tape: PtouchTape): Promise<PtouchOutcome> {
  let loaded: PtouchTape | undefined
  for (let i = 0; i < labels.length; i += PER_REQUEST) {
    let out: PtouchRelayPrinted
    try {
      out = await post<PtouchRelayPrinted>(
        '/api/ptouch/relay/print',
        {
          tape: tape.id,
          labels: labels.slice(i, i + PER_REQUEST).map((d) => {
            const packed = packDots(d)
            return { ...packed, bits: toBase64(packed.bits) }
          }),
        },
        5 * 60_000
      )
    } catch (e) {
      return { ok: false, words: e instanceof Error ? e.message : 'The relay couldn’t be asked. Check the signal and try again.', loaded }
    }
    loaded = out.loaded ? ptouchTape(out.loaded) : loaded
    if (!out.ok) return { ok: false, words: i ? `${out.words} The first ${i} printed.` : out.words, loaded }
  }
  return { ok: true, loaded }
}

/**
 * Prints labels on a paired P-touch, or through the relay: what is said and
 * what the answers mean is shared/src/ptouch-print.ts, whichever way.
 */
export async function printOnPtouch(printer: PtouchPrinter, labels: readonly PtouchDots[], tape: PtouchTape): Promise<PtouchOutcome> {
  if (printer.id === RELAY_PRINTER.id) return printThroughRelay(labels, tape)
  const p = await ptouchPlugin()
  if (!p) return { ok: false, words: 'Print on the Brother from the Session Hire app on a phone, or from Chrome on a computer.' }
  return ptouchPrint(
    {
      open: () => p.open({ id: printer.id }),
      write: (bytes) => p.write({ data: toBase64(bytes) }),
      read: async (bytes, timeoutMs) => {
        const { data } = await p.read({ bytes, timeoutMs })
        return data ? fromBase64(data) : new Uint8Array(0)
      },
      close: () => p.close(),
    },
    printer.name,
    labels,
    tape,
    {
      unreachable: (e) =>
        e instanceof Error && e.message.startsWith('say:')
          ? e.message.slice(4)
          : `Couldn’t reach ${printer.name}. Turn it on, check it’s on the same Wi-Fi or cable, and try again.`,
    }
  )
}
