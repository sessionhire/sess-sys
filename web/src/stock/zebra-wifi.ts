import { inApp } from '../native.ts'
import { netPrinter, ptouchPlugin } from './ptouch-link.ts'

/**
 * The Zebra label printer straight over the Wi-Fi the phone is on (ADR
 * 0191, 11 December 2026), for when the internet is down and the printer
 * can't be reached through the app's server. A web page can't open a socket
 * to a printer, so only the iPhone and Android apps can: the part that
 * carries bytes to the Brother on the Wi-Fi (the Ptouch plugin, ADR 0277)
 * carries ZPL to the Zebra's raw port, 9100, just the same. The printer's
 * address is learnt from the printer itself while it's connected over the
 * internet, and kept on the phone for when it isn't; it can be typed too.
 */

const KEY = 'sh.labels.zebraWifi'

/** Whether this is the phone app, which is the only place this works. */
export const zebraWifiHere = (): boolean => inApp()

/** The printer's address on the Wi-Fi as kept on this phone, or nothing. */
export function zebraWifiSaved(): string {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function zebraWifiRemember(address: string) {
  try {
    if (address.trim()) localStorage.setItem(KEY, address.trim())
    else localStorage.removeItem(KEY)
  } catch {
    // Kept for this page only.
  }
}

/** Whether what's typed could be an address: an IP address or a name, perhaps with a port. */
export const zebraWifiOk = (address: string) => !!netPrinter(address)

/**
 * Labels to the printer at `address`, a job at a time, with how far it's
 * got after each. The printer says nothing back on this port, so sent is
 * all that's known: its own lights say if it's out of labels.
 */
export async function sendOnWifi(address: string, jobs: readonly string[], onSent?: (done: number) => void): Promise<void> {
  const at = netPrinter(address)
  if (!at) throw new Error("That isn't an address the printer could have, such as 192.168.1.50.")
  const p = await ptouchPlugin()
  if (!p || !inApp()) throw new Error('Printing over the Wi-Fi needs the newest Session Hire app on this phone. Update it and try again.')
  try {
    await p.open({ id: at.id })
  } catch {
    throw new Error(`Couldn't reach the label printer at ${at.name}. Check this phone is on the warehouse Wi-Fi and the printer is on.`)
  }
  try {
    const utf8 = new TextEncoder()
    for (let i = 0; i < jobs.length; i++) {
      const bytes = utf8.encode(jobs[i]!)
      let s = ''
      for (let b = 0; b < bytes.length; b += 0x8000) s += String.fromCharCode(...bytes.subarray(b, b + 0x8000))
      await p.write({ data: btoa(s) })
      onSent?.(i + 1)
    }
    // A moment for the last of it to leave the phone before the link is let go.
    await new Promise((r) => setTimeout(r, 600))
  } catch {
    throw new Error(`The link to the label printer at ${at.name} dropped part way. Check what it printed before sending again.`)
  } finally {
    await p.close().catch(() => undefined)
  }
}
