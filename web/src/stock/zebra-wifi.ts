import { printerStops, readAskedStatus, ZEBRA_ASK_STATUS } from '@sh/shared'
import { inApp } from '../native.ts'
import { netPrinter, ptouchPlugin, unreachableWords } from './ptouch-link.ts'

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

/** How long the printer is given to say how it is before the labels go anyway. */
const ASK_MS = 2_000

/**
 * Labels to the printer at `address`, a job at a time, with how far it's
 * got after each. The printer is asked how it is first: out of labels or
 * ribbon, its head open or paused, and nothing is sent, with what to do
 * said instead. Answers whether it said it was ready; one that says
 * nothing in two seconds is sent the labels as before.
 */
export async function sendOnWifi(address: string, jobs: readonly string[], onSent?: (done: number) => void): Promise<{ heard: boolean }> {
  const at = netPrinter(address)
  if (!at) throw new Error("That isn't an address the printer could have, such as 192.168.1.50.")
  const p = await ptouchPlugin()
  if (!p || !inApp()) throw new Error('Printing over the Wi-Fi needs the newest Session Hire app on this phone. Update it and try again.')
  try {
    await p.open({ id: at.id })
  } catch (e) {
    throw new Error(unreachableWords(e, `the label printer at ${at.name}`))
  }
  const send = async (text: string) => {
    const bytes = utf8.encode(text)
    let s = ''
    for (let b = 0; b < bytes.length; b += 0x8000) s += String.fromCharCode(...bytes.subarray(b, b + 0x8000))
    await p.write({ data: btoa(s) })
  }
  const utf8 = new TextEncoder()
  let stops: string | undefined
  let heard = false
  try {
    try {
      await send(ZEBRA_ASK_STATUS)
      let said = ''
      for (const until = Date.now() + ASK_MS; Date.now() < until; ) {
        const { data } = await p.read({ bytes: 64, timeoutMs: 250 })
        if (data) said += atob(data)
        const status = readAskedStatus(said)
        if (status) {
          heard = true
          stops = printerStops(status)
          break
        }
      }
    } catch {
      // It couldn't be asked: the labels are still tried, and a dropped link says so below.
    }
    if (stops) throw new Error(`say:The label printer says: ${stops} Nothing was sent.`)
    for (let i = 0; i < jobs.length; i++) {
      await send(jobs[i]!)
      onSent?.(i + 1)
    }
    // A moment for the last of it to leave the phone before the link is let go.
    await new Promise((r) => setTimeout(r, 600))
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('say:')) throw new Error(e.message.slice(4))
    throw new Error(`The link to the label printer at ${at.name} dropped part way. Check what it printed before sending again.`)
  } finally {
    await p.close().catch(() => undefined)
  }
  return { heard }
}
