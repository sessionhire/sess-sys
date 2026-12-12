/**
 * The label printer over the internet (ADR 0191): the Zebra label printer (a ZD421; first written for a ZT411) connects
 * out to the app itself with Zebra's WebLink, and the server sends it the
 * labels, so any device signed in can print, a phone too. What the server
 * says of it, and how the printer's own status reads in words.
 */

/** Where the printer connects, under the app's address. Ends in a slash, as Zebra asks. */
export const WEBLINK_PATH = '/api/printer/weblink/'

/** The user name the printer gives with its password: only the password is secret. */
export const WEBLINK_USER = 'zt411'

/** Something stopping the printer: it won't print until it's put right. */
export type PrinterProblem = 'mediaOut' | 'ribbonOut' | 'headOpen' | 'cutter' | 'headTooHot' | 'motorTooHot' | 'headFault' | 'paused' | 'other'
/** Something to see to soon: it still prints. */
export type PrinterWarning = 'mediaLow' | 'calibrate' | 'cleanHead' | 'replaceHead'

export interface PrinterStatus {
  /** Nothing stopping it: labels sent now print now. */
  ready: boolean
  problems: PrinterProblem[]
  warnings: PrinterWarning[]
  /** When the printer last said, as an ISO time. */
  at: string
  /** Its print head's dots an inch, when it has said: the labels are drawn for 300 (shared/src/zpl.ts). */
  dpi?: number
  /** Every label it has printed in its life, when it has said: a rise after labels are sent says they came out. */
  labels?: number
}

/** What Admin and the Print buttons are told: never the password. */
export interface PrinterState {
  /** Admin › Connections › Label printer: whether the printer may connect at all. */
  on: boolean
  /** A password has been made for a printer, so one can connect. */
  paired: boolean
  /** Where the printer is set to connect, from the app's own address (PUBLIC_URL). */
  address: string
  /** The app's address when the setup file was made; a different one now means the printer needs a new file. */
  pairedAddress?: string
  /** The printer's serial number, once it has connected; no other printer is let in after. */
  serial?: string
  /** The name it calls itself (device.friendly_name). */
  name?: string
  /** Connected now. */
  connected: boolean
  /** Its address on the warehouse network, as it last said, for a phone on the same Wi-Fi to print straight to it when the internet is down. */
  lanAddress?: string
  /** When it was last heard from, as an ISO time. */
  lastSeen?: string
  /** How it said it was, last it was asked; only while connected. */
  status?: PrinterStatus
  /** How labels come out of it, as the office chose; the printer's own way where nothing is said. */
  output: PrinterOutput
  /** That choice is kept but hasn't reached the printer yet: it's sent when it next connects. */
  outputWaiting?: boolean
}

/**
 * How labels come out of the printer, set from Admin and sent to the printer itself (the labelling review, step 6):
 * in a strip to tear off, or one at a time for the dispenser to hold out until it's taken (`media.printmode`); how
 * dark it prints, 0 to 30 (`print.tone`); and how fast, in inches a second (`media.speed`). Darkness and speed are
 * left as the printer has them until someone says: the right ones depend on the ribbon and the labels.
 */
export interface PrinterOutput {
  mode: 'tear' | 'peel'
  darkness?: number
  speed?: number
}

/** The speeds a 300 dpi ZD421 prints at, in inches a second: 51, 76 and 102 mm. */
export const PRINTER_SPEEDS = [2, 3, 4] as const
export const PRINTER_DARKEST = 30

/** What Admin sent, checked: undefined when it isn't a choice the printer could take. */
export function readPrinterOutput(body: unknown): PrinterOutput | undefined {
  const b = (body ?? {}) as Record<string, unknown>
  if (b.mode !== 'tear' && b.mode !== 'peel') return undefined
  const out: PrinterOutput = { mode: b.mode }
  if (b.darkness !== undefined && b.darkness !== null) {
    if (typeof b.darkness !== 'number' || !(b.darkness >= 0 && b.darkness <= PRINTER_DARKEST)) return undefined
    out.darkness = Math.round(b.darkness * 10) / 10
  }
  if (b.speed !== undefined && b.speed !== null) {
    if (!PRINTER_SPEEDS.includes(b.speed as (typeof PRINTER_SPEEDS)[number])) return undefined
    out.speed = b.speed as number
  }
  return out
}

/** The same as the printer's own settings, a line each, for the setup file or sent down to a connected printer. */
export function printerOutputCommands(o: PrinterOutput): string {
  const setvar = (name: string, value: string) => `! U1 setvar "${name}" "${value}"\r\n`
  return (
    setvar('media.printmode', o.mode === 'peel' ? 'P' : 'T') +
    (o.darkness === undefined ? '' : setvar('print.tone', o.darkness.toFixed(1))) +
    (o.speed === undefined ? '' : setvar('media.speed', String(o.speed)))
  )
}

/** The setup file, made once with a new password: the password isn't kept anywhere it can be read back. */
export interface PrinterSetup {
  /** Settings and the certificate in one file, sent to the printer as it is. */
  file: string
  /** The certificate on its own, for the printer's web page or Zebra's tools if the file's own copy doesn't take. */
  certificate?: string
  /** Why there's no certificate, when there isn't. */
  noCertificate?: string
  state: PrinterState
}

/** The print head the labels are drawn for, in dots an inch. */
export const LABEL_DPI = 300

const hex = (s: string | undefined) => {
  const n = Number.parseInt((s ?? '').replace(/[^0-9a-f]/gi, '') || '0', 16)
  return Number.isFinite(n) ? n : 0
}

/**
 * The printer's own account of itself, `zpl.system_status` (as ~HQES): seven
 * fields, "flag, error flag, errors group 2, errors group 1, warning flag,
 * warnings group 2, warnings group 1", each perhaps in quotes. The first flag
 * is set while it's paused. Group 1's bits are the ones these printers use.
 */
export function readSystemStatus(value: string, at: Date = new Date()): PrinterStatus {
  const f = value.split(',').map((s) => s.replace(/["\s]/g, ''))
  const problems: PrinterProblem[] = []
  const errors = hex(f[3])
  const add = (bit: number, p: PrinterProblem) => errors & bit && problems.push(p)
  add(0x1, 'mediaOut')
  add(0x2, 'ribbonOut')
  add(0x4, 'headOpen')
  add(0x8, 'cutter')
  add(0x10, 'headTooHot')
  add(0x20, 'motorTooHot')
  // A bad dot, a head not found, its firmware's set-up wrong, or its thermistor open: all a look at the head.
  if (errors & 0x3c0) problems.push('headFault')
  // The error flag with none of those: something only a look at the printer will name.
  if (f[1] === '1' && problems.length === 0) problems.push('other')
  if (f[0] === '1') problems.push('paused')
  const warnings: PrinterWarning[] = []
  const w = hex(f[6])
  if (w & 0x8) warnings.push('mediaLow')
  if (w & 0x1) warnings.push('calibrate')
  if (w & 0x2) warnings.push('cleanHead')
  if (w & 0x4) warnings.push('replaceHead')
  return { ready: problems.length === 0, problems, warnings, at: at.toISOString() }
}

const PROBLEM_WORDS: Record<PrinterProblem, string> = {
  mediaOut: 'Out of labels',
  ribbonOut: 'Out of ribbon',
  headOpen: 'Head open',
  cutter: 'Cutter jammed',
  headTooHot: 'Head too hot',
  motorTooHot: 'Motor too hot',
  headFault: 'Print head fault',
  paused: 'Paused',
  other: 'Needs a look',
}

const WARNING_WORDS: Record<PrinterWarning, string> = {
  mediaLow: 'labels running low',
  calibrate: 'wants calibrating',
  cleanHead: 'clean the print head',
  replaceHead: 'print head worn out',
}

/** What to do about each, in a line. */
const PROBLEM_HELP: Record<PrinterProblem, string> = {
  mediaOut: 'Load a new roll of labels.',
  ribbonOut: 'Load a new ribbon.',
  headOpen: 'Close the print head.',
  cutter: 'Clear the cutter.',
  headTooHot: 'Let it cool down; it carries on by itself.',
  motorTooHot: 'Let it cool down; it carries on by itself.',
  headFault: 'Switch it off, check the print head is clean and seated, and switch it on again.',
  paused: 'Press Pause on the printer to carry on.',
  other: 'Look at its lights: the guide to the label printer says what each means.',
}

/**
 * Asked of the printer on its raw port, where a phone on the same Wi-Fi prints straight to it (ADR 0191): the same
 * account of itself, in quotes on a line of its own.
 */
export const ZEBRA_ASK_STATUS = '! U1 getvar "zpl.system_status"\r\n'

/** What it answered to ZEBRA_ASK_STATUS, once the whole of it has come: undefined until then, or if it's something else. */
export function readAskedStatus(heard: string, at: Date = new Date()): PrinterStatus | undefined {
  const said = /"([0-9a-f]\s*(?:,\s*[0-9a-f]+\s*){6})"/i.exec(heard)
  return said ? readSystemStatus(said[1]!, at) : undefined
}

/** Why it won't print now and what to do, in a line, or nothing when it's ready. */
export function printerStops(status: PrinterStatus): string | undefined {
  const p = status.problems[0]
  return p ? `${status.problems.map((q) => PROBLEM_WORDS[q]).join(', ')}. ${PROBLEM_HELP[p]}` : undefined
}

/** The pill beside Print, and the line under it. Healthy is quiet: "Ready" and nothing more. */
export function printerWords(state: Pick<PrinterState, 'on' | 'paired' | 'connected' | 'status'>): { tone: 'confirmed' | 'pending' | 'bad' | 'cancelled'; pill: string; help?: string } {
  if (!state.on || !state.paired) return { tone: 'cancelled', pill: 'Not set up' }
  if (!state.connected) return { tone: 'cancelled', pill: 'Not connected', help: 'Check the label printer is on and online: it connects again by itself within a minute.' }
  const s = state.status
  if (!s) return { tone: 'pending', pill: 'Connected', help: 'Asking how it is…' }
  // A head of another resolution prints every label the wrong size: said before anything is sent.
  if (s.dpi && s.dpi !== LABEL_DPI)
    return {
      tone: 'bad',
      pill: `Prints at ${s.dpi} dpi`,
      help: `The labels are drawn for a ${LABEL_DPI} dpi print head, so on this printer they come out the wrong size. It needs the ${LABEL_DPI} dpi model.`,
    }
  if (s.problems.length > 0) {
    const first = s.problems[0]!
    return {
      tone: 'bad',
      pill: s.problems.map((p) => PROBLEM_WORDS[p]).join(', '),
      help: `${PROBLEM_HELP[first]} Labels sent now wait in the printer and print once it's put right.`,
    }
  }
  if (s.warnings.length > 0) {
    const words = s.warnings.map((w) => WARNING_WORDS[w]).join(', ')
    return { tone: 'pending', pill: 'Ready', help: `${words.charAt(0).toUpperCase()}${words.slice(1)}.` }
  }
  return { tone: 'confirmed', pill: 'Ready' }
}
