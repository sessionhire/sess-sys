/**
 * The way to a Brother P-touch from Chrome on a computer (ADR 0277, step 3):
 * over the printer's USB cable, by WebUSB. Both printers take it, the
 * PT-P900W (which has no Bluetooth) and the PT-E560BT. This answers the same
 * calls the phone apps' plugin does, so printOnPtouch says the same to the
 * printer from either.
 *
 * Chrome shows the person its own list to choose the printer from once;
 * after that the page may open it again without asking. A computer whose
 * own printer driver holds the printer (Windows with Brother's driver, or a
 * generic one) won't let Chrome have it; a Mac and a Chromebook do.
 */

/** Brother's USB vendor number (the reference's Appendix A). */
export const BROTHER_USB = 0x04f9

interface UsbEndpoint {
  endpointNumber: number
  direction: 'in' | 'out'
  type: string
}
interface UsbInterface {
  interfaceNumber: number
  alternate: { interfaceClass: number; endpoints: UsbEndpoint[] }
}
interface UsbDevice {
  vendorId: number
  productName?: string
  serialNumber?: string
  configuration: { interfaces: UsbInterface[] } | null
  opened: boolean
  open(): Promise<void>
  close(): Promise<void>
  selectConfiguration(n: number): Promise<void>
  claimInterface(n: number): Promise<void>
  releaseInterface(n: number): Promise<void>
  transferOut(ep: number, data: Uint8Array): Promise<{ status: string }>
  transferIn(ep: number, length: number): Promise<{ status: string; data?: DataView }>
}
interface UsbLike {
  getDevices(): Promise<UsbDevice[]>
  requestDevice(options: { filters: { vendorId: number }[] }): Promise<UsbDevice>
}

const usb = (): UsbLike | undefined => (globalThis.navigator as unknown as { usb?: UsbLike } | undefined)?.usb

/** This browser can reach a printer on a USB cable: Chrome or Edge on a computer, not Safari or Firefox. */
export const canUseUsb = (): boolean => !!usb()

const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

let devices: UsbDevice[] = []

/** The open printer, its endpoints, the bytes it has sent that nobody has read yet, and the loop reading them. */
let line:
  | {
      device: UsbDevice
      iface: number
      out: number
      heard: number[]
      wake?: () => void
      stop: boolean
      reading: Promise<void>
    }
  | undefined

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const usbPtouch = {
  async printers() {
    const u = usb()
    devices = u ? (await u.getDevices()).filter((d) => d.vendorId === BROTHER_USB) : []
    return { printers: devices.map((d, i) => ({ id: `usb-${i}`, name: d.productName?.trim() || 'Brother P-touch' })) }
  },

  /** Chrome's own list of the Brother printers on this computer's USB. Needs a click to show. */
  async find() {
    try {
      await usb()?.requestDevice({ filters: [{ vendorId: BROTHER_USB }] })
    } catch {
      // Closed without choosing one: nothing changes.
    }
  },

  async open({ id }: { id: string }) {
    const device = devices[Number(id.replace('usb-', ''))]
    if (!device) throw new Error('no such printer')
    if (!device.opened) await device.open()
    if (!device.configuration) await device.selectConfiguration(1)
    // The printer class (7), with a bulk way in and a bulk way out.
    const iface = device.configuration?.interfaces.find((i) => i.alternate.interfaceClass === 7) ?? device.configuration?.interfaces[0]
    const eps = iface?.alternate.endpoints ?? []
    const inEp = eps.find((e) => e.direction === 'in' && e.type === 'bulk')
    const outEp = eps.find((e) => e.direction === 'out' && e.type === 'bulk')
    if (!iface || !inEp || !outEp) throw new Error('not a printer')
    try {
      await device.claimInterface(iface.interfaceNumber)
    } catch {
      await device.close().catch(() => undefined)
      throw new Error(
        'say:This computer’s own printer driver is holding the Brother, so Chrome can’t reach it. On a Mac, quit anything printing to it and try again; on Windows, print from the Session Hire app on a phone instead.',
      )
    }
    const open: NonNullable<typeof line> = {
      device,
      iface: iface.interfaceNumber,
      out: outEp.endpointNumber,
      heard: [],
      stop: false,
      reading: Promise.resolve(),
    }
    open.reading = (async () => {
      while (!open.stop) {
        try {
          const r = await device.transferIn(inEp.endpointNumber, 64)
          const n = r.data?.byteLength ?? 0
          if (n) {
            for (let i = 0; i < n; i++) open.heard.push(r.data!.getUint8(i))
            open.wake?.()
          } else {
            // An idle printer answers at once with nothing: ask again in a moment.
            await wait(50)
          }
        } catch {
          break
        }
      }
    })()
    line = open
  },

  async write({ data }: { data: string }) {
    if (!line) throw new Error('not open')
    const bytes = fromBase64(data)
    // In pieces, so a long run of labels isn't one transfer.
    for (let i = 0; i < bytes.length; i += 16384) {
      const r = await line.device.transferOut(line.out, bytes.subarray(i, i + 16384))
      if (r.status !== 'ok') throw new Error('not sent')
    }
  },

  /** Up to `bytes`, once that many have come or `timeoutMs` has passed; perhaps none. */
  async read({ bytes, timeoutMs }: { bytes: number; timeoutMs: number }) {
    const open = line
    if (!open) throw new Error('not open')
    const until = Date.now() + timeoutMs
    while (open.heard.length < bytes && Date.now() < until) {
      await new Promise<void>((r) => {
        const timer = setTimeout(r, until - Date.now())
        open.wake = () => {
          clearTimeout(timer)
          r()
        }
      })
      open.wake = undefined
    }
    return { data: toBase64(Uint8Array.from(open.heard.splice(0, bytes))) }
  },

  async close() {
    const open = line
    line = undefined
    if (!open) return
    open.stop = true
    // Closing the device ends a read still waiting on it.
    await open.device.releaseInterface(open.iface).catch(() => undefined)
    await open.device.close().catch(() => undefined)
    await open.reading
  },
}
