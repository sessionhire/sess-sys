/**
 * The way to a Brother P-touch from Chrome on a computer (ADR 0277, step 3).
 * Chrome on a desk (117 and later) opens a Bluetooth printer that is paired
 * with the computer as a serial port, through its Bluetooth Serial Port
 * service. This gives the same Ptouch link the phone apps give, so
 * printOnPtouch says the same to the printer from either.
 *
 * Chrome shows the person its own list to choose the printer from once;
 * after that the page may open it again without asking.
 */

/** Bluetooth's Serial Port service: how the printer takes raster commands over Bluetooth. */
export const SERIAL_PORT_SERVICE = '00001101-0000-1000-8000-00805f9b34fb'

interface SerialPortInfo {
  bluetoothServiceClassId?: string | number
  usbVendorId?: number
}

interface SerialPortLike {
  getInfo(): SerialPortInfo
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
}

interface SerialLike {
  getPorts(): Promise<SerialPortLike[]>
  requestPort(options: { filters?: { bluetoothServiceClassId?: string }[]; allowedBluetoothServiceClassIds?: string[] }): Promise<SerialPortLike>
}

const serial = (): SerialLike | undefined => (globalThis.navigator as unknown as { serial?: SerialLike } | undefined)?.serial

/** This browser can reach a printer paired with the computer: Chrome or Edge on a desk, not Safari or Firefox. */
export const canUseSerial = (): boolean => !!serial()

/** A printer's port, a Bluetooth one only: a USB serial adaptor on the same computer isn't a P-touch. */
const isPrinterPort = (port: SerialPortLike) => {
  const id = port.getInfo().bluetoothServiceClassId
  return id !== undefined && (id === 0x1101 || String(id).toLowerCase() === SERIAL_PORT_SERVICE)
}

const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

let ports: SerialPortLike[] = []

/** The open port, the bytes it has sent that nobody has read yet, and the loop reading them. */
let line:
  | {
      port: SerialPortLike
      heard: number[]
      wake?: () => void
      reader?: ReadableStreamDefaultReader<Uint8Array>
      reading: Promise<void>
    }
  | undefined

/** Chrome can't say what a Bluetooth port's device is called, so they're numbered when there's more than one. */
const names = (n: number) => (n === 1 ? ['Brother P-touch'] : Array.from({ length: n }, (_, i) => `Brother P-touch ${i + 1}`))

export const serialPtouch = {
  async printers() {
    const s = serial()
    ports = s ? (await s.getPorts()).filter(isPrinterPort) : []
    const n = names(ports.length)
    return { printers: ports.map((_, i) => ({ id: `serial-${i}`, name: n[i]! })) }
  },

  /** Chrome's own list of the Bluetooth devices paired with this computer that take serial. Needs a click to show. */
  async find() {
    try {
      await serial()?.requestPort({
        filters: [{ bluetoothServiceClassId: SERIAL_PORT_SERVICE }],
        allowedBluetoothServiceClassIds: [SERIAL_PORT_SERVICE],
      })
    } catch {
      // Closed without choosing one: nothing changes.
    }
  },

  async open({ id }: { id: string }) {
    const port = ports[Number(id.replace('serial-', ''))]
    if (!port) throw new Error('no such printer')
    // Bluetooth carries the bytes at its own pace; Chrome asks for a rate all the same.
    await port.open({ baudRate: 9600 })
    const heard: number[] = []
    const open: NonNullable<typeof line> = { port, heard, reading: Promise.resolve() }
    open.reading = (async () => {
      const reader = port.readable?.getReader()
      if (!reader) return
      open.reader = reader
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (value) heard.push(...value)
          open.wake?.()
        }
      } catch {
        // The link dropped or was closed; a read waiting on it times out.
      } finally {
        reader.releaseLock()
      }
    })()
    line = open
  },

  async write({ data }: { data: string }) {
    const writer = line?.port.writable?.getWriter()
    if (!writer) throw new Error('not open')
    try {
      await writer.write(fromBase64(data))
    } finally {
      writer.releaseLock()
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
    await open.reader?.cancel().catch(() => undefined)
    await open.reading
    await open.port.close().catch(() => undefined)
  },
}
