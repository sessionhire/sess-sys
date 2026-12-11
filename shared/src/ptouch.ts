/**
 * The Brother P-touch PT-E560BT (ADR 0277): cable labels on heat-shrink tube
 * and TZe tape. The printer is sent dots in Brother's own raster format,
 * built here, so no Brother toolkit is needed; the iPhone and Android apps
 * only carry the bytes over Bluetooth (web/src/stock/ptouch-link.ts).
 *
 * Everything here follows Brother's "Raster Command Reference" for the
 * PT-E550W, PT-P750W and PT-P710BT (version 1.02), the E560BT's
 * predecessors with the same 128-pin, 180 dpi head and the same tapes and
 * tubes. Brother publishes none for the E560BT itself, so the first real
 * print settles two things this can't: that it takes the same bytes, and
 * which way up the picture comes out (`pinOf`).
 */

/** Dots per millimetre along and across the tape: 180 dpi both ways. */
export const PTOUCH_DPMM = 180 / 25.4

/** Pins on the print head, and the bytes one line of them takes. */
const PINS = 128
const LINE_BYTES = PINS / 8

export type TapeKind = 'tube' | 'tube3' | 'tape'

/** A tape or tube the printer takes, with the dots it can print across it (the reference's tables 2.3.2 and 2.3.5). */
export interface PtouchTape {
  /** Our own name for it, kept on the device as the one loaded last. */
  id: string
  /** As a person reads it on the cassette. */
  name: string
  kind: TapeKind
  /** Its width in millimetres, as Brother names it: 8.8 for an 8.8 mm tube. */
  mm: number
  /** Pins that print across it, and the unused pins before them. */
  pins: number
  offset: number
}

/** What the printer says of a laminated TZe tape and of each kind of heat-shrink tube. */
const MEDIA: Record<TapeKind, number> = { tape: 0x01, tube: 0x11, tube3: 0x17 }

export const PTOUCH_TAPES: readonly PtouchTape[] = [
  { id: 'hs2-5.8', name: 'Heat-shrink tube 5.8 mm (2:1)', kind: 'tube', mm: 5.8, pins: 28, offset: 50 },
  { id: 'hs2-8.8', name: 'Heat-shrink tube 8.8 mm (2:1)', kind: 'tube', mm: 8.8, pins: 48, offset: 40 },
  { id: 'hs2-11.7', name: 'Heat-shrink tube 11.7 mm (2:1)', kind: 'tube', mm: 11.7, pins: 66, offset: 31 },
  { id: 'hs2-17.7', name: 'Heat-shrink tube 17.7 mm (2:1)', kind: 'tube', mm: 17.7, pins: 106, offset: 11 },
  { id: 'hs2-23.6', name: 'Heat-shrink tube 23.6 mm (2:1)', kind: 'tube', mm: 23.6, pins: 128, offset: 0 },
  { id: 'hs3-5.2', name: 'Heat-shrink tube 5.2 mm (3:1)', kind: 'tube3', mm: 5.2, pins: 20, offset: 54 },
  { id: 'hs3-9.0', name: 'Heat-shrink tube 9.0 mm (3:1)', kind: 'tube3', mm: 9, pins: 44, offset: 42 },
  { id: 'hs3-11.2', name: 'Heat-shrink tube 11.2 mm (3:1)', kind: 'tube3', mm: 11.2, pins: 50, offset: 39 },
  { id: 'hs3-21.0', name: 'Heat-shrink tube 21.0 mm (3:1)', kind: 'tube3', mm: 21, pins: 120, offset: 4 },
  { id: 'tze-6', name: 'Tape 6 mm', kind: 'tape', mm: 6, pins: 32, offset: 48 },
  { id: 'tze-9', name: 'Tape 9 mm', kind: 'tape', mm: 9, pins: 50, offset: 39 },
  { id: 'tze-12', name: 'Tape 12 mm', kind: 'tape', mm: 12, pins: 70, offset: 29 },
  { id: 'tze-18', name: 'Tape 18 mm', kind: 'tape', mm: 18, pins: 112, offset: 8 },
  { id: 'tze-24', name: 'Tape 24 mm', kind: 'tape', mm: 24, pins: 128, offset: 0 },
]

/** The tube most cables take: 8.8 mm shrinks onto an XLR or a mains lead. */
export const PTOUCH_DEFAULT_TAPE = 'hs2-8.8'

export const ptouchTape = (id: string | undefined): PtouchTape =>
  PTOUCH_TAPES.find((t) => t.id === id) ?? PTOUCH_TAPES.find((t) => t.id === PTOUCH_DEFAULT_TAPE)!

/**
 * A label as dots: `width` along the tape (the way it feeds), `height`
 * across it, which is the tape's `pins`; 1 is black, row by row.
 */
export interface PtouchDots {
  width: number
  height: number
  data: Uint8Array
}

/**
 * The pin a dot across the tape lands on, counting from the first byte's
 * top bit. The picture's top row goes to the first pin of the print area,
 * as Linux's ptouch-print draws for these printers; if the first real label
 * comes out upside down, this is the one line to turn round.
 */
const pinOf = (tape: PtouchTape, row: number) => tape.offset + row

/** One line of the head, across the tape at `x`. */
export function rasterLine(dots: PtouchDots, x: number, tape: PtouchTape): Uint8Array {
  const line = new Uint8Array(LINE_BYTES)
  for (let y = 0; y < dots.height && y < tape.pins; y++) {
    if (!dots.data[y * dots.width + x]) continue
    const pin = pinOf(tape, y)
    line[pin >> 3]! |= 0x80 >> (pin & 7)
  }
  return line
}

/** TIFF PackBits, as the printer unpacks it: runs of one byte as a count below zero, other bytes as they are. */
export function packBits(bytes: Uint8Array): Uint8Array {
  const out: number[] = []
  let i = 0
  while (i < bytes.length) {
    let run = 1
    while (i + run < bytes.length && run < 128 && bytes[i + run] === bytes[i]) run++
    if (run > 1) {
      out.push((257 - run) & 0xff, bytes[i]!)
      i += run
      continue
    }
    // Different bytes up to the next pair that repeats.
    const start = i
    while (i < bytes.length && i - start < 128 && !(i + 1 < bytes.length && bytes[i] === bytes[i + 1])) i++
    out.push(i - start - 1, ...bytes.subarray(start, i))
  }
  return Uint8Array.from(out)
}

/** What the printer told us, from its 32-byte status (the reference's "Status information request"). */
export interface PtouchStatus {
  /** What's wrong, if anything: each a key for `PTOUCH_PROBLEMS`. */
  problems: PtouchProblem[]
  /** The tape or tube in it, as the printer reads the cassette; undefined when it has none or one it doesn't know. */
  tape: PtouchTape | undefined
  /** Its own width and media bytes, sent back in the print information so it checks the right cassette is in. */
  media: { kind: number; width: number }
  /** 0 an answer, 1 printing done, 2 an error, 6 a change of phase. */
  type: number
}

export type PtouchProblem = 'empty' | 'jam' | 'battery' | 'wrong' | 'cover' | 'hot' | 'unknown'

/** Each problem in the crew's words, with what to do. */
export const PTOUCH_PROBLEMS: Record<PtouchProblem, string> = {
  empty: 'No tape or tube in the printer. Put a cassette in and try again.',
  jam: 'The cutter has jammed. Open the cover, clear it and try again.',
  battery: 'The printer’s battery is low. Charge it or plug it in.',
  wrong: 'The cassette in the printer isn’t the one picked. Pick the one that’s in it, or change the cassette.',
  cover: 'The printer’s cover is open. Close it and try again.',
  hot: 'The printer is too hot. Let it cool for a few minutes.',
  unknown: 'The printer has a cassette it doesn’t know. Use a Brother TZe tape or HSe tube.',
}

/** Reads a status, or undefined when the bytes aren't one. */
export function readPtouchStatus(bytes: Uint8Array): PtouchStatus | undefined {
  if (bytes.length < 32 || bytes[0] !== 0x80 || bytes[1] !== 0x20 || bytes[2] !== 0x42) return undefined
  const e1 = bytes[8]!
  const e2 = bytes[9]!
  const width = bytes[10]!
  const kind = bytes[11]!
  const problems: PtouchProblem[] = []
  if (e1 & 0x01 || kind === 0) problems.push('empty')
  if (e1 & 0x04) problems.push('jam')
  if (e1 & 0x08) problems.push('battery')
  if (e2 & 0x01) problems.push('wrong')
  if (e2 & 0x10) problems.push('cover')
  if (e2 & 0x20) problems.push('hot')
  if (kind === 0xff) problems.push('unknown')
  return { problems: [...new Set(problems)], tape: tapeFromMedia(kind, width), media: { kind, width }, type: bytes[18]! }
}

/**
 * The tape a cassette is, from the printer's own bytes: its kind, and its
 * width in whole millimetres, nearest of that kind (a tube's width byte
 * isn't in the reference, so 9 is taken as the 8.8 mm tube).
 */
export function tapeFromMedia(kind: number, width: number): PtouchTape | undefined {
  const of = (Object.keys(MEDIA) as TapeKind[]).find((k) => MEDIA[k] === kind) ?? (kind === 0x03 ? 'tape' : undefined)
  if (!of || !width) return undefined
  const near = PTOUCH_TAPES.filter((t) => t.kind === of).sort((a, b) => Math.abs(a.mm - width) - Math.abs(b.mm - width))
  return near[0] && Math.abs(near[0].mm - width) < 1.5 ? near[0] : undefined
}

/** Asking the printer how it is: clear anything half-sent, start afresh, ask. */
export function ptouchStatusRequest(): Uint8Array {
  return Uint8Array.from([...new Array<number>(100).fill(0), 0x1b, 0x40, 0x1b, 0x69, 0x53])
}

export interface PtouchJob {
  tape: PtouchTape
  /** The printer's own media bytes from its status, so it refuses a cassette that isn't this one; none when it gave no status. */
  media?: { kind: number; width: number }
  /** Feed before and after each label, in dots: 2 mm at least. */
  margin?: number
}

/**
 * The bytes for some labels, each cut off as it's done: the reference's
 * initialise, then for each label its print information, auto cut, the
 * feed, PackBits lines (an empty line as one byte) and a print, the last
 * with a feed so the tape comes out to be cut.
 */
export function ptouchJob(labels: readonly PtouchDots[], job: PtouchJob): Uint8Array {
  const out: number[] = [...new Array<number>(100).fill(0), 0x1b, 0x40]
  const margin = Math.max(14, Math.min(900, Math.round(job.margin ?? 14)))
  labels.forEach((dots, page) => {
    const lines = dots.width
    // Valid: kind, width and length when the printer told us its cassette, so it checks it; otherwise only "recover".
    const valid = job.media ? 0x02 | 0x04 | 0x08 | 0x80 : 0x80
    const kind = job.media?.kind ?? MEDIA[job.tape.kind]
    const width = job.media?.width ?? Math.round(job.tape.mm)
    out.push(0x1b, 0x69, 0x61, 0x01) // raster mode
    out.push(0x1b, 0x69, 0x7a, valid, kind, width, 0x00, lines & 0xff, (lines >> 8) & 0xff, (lines >> 16) & 0xff, (lines >> 24) & 0xff, page === 0 ? 0 : 1, 0)
    out.push(0x1b, 0x69, 0x4d, 0x40) // cut automatically
    out.push(0x1b, 0x69, 0x41, 0x01) // after every label
    out.push(0x1b, 0x69, 0x4b, 0x08) // no chain: feed and cut after the last
    out.push(0x1b, 0x69, 0x64, margin & 0xff, (margin >> 8) & 0xff)
    out.push(0x4d, 0x02) // PackBits
    for (let x = 0; x < lines; x++) {
      const line = rasterLine(dots, x, job.tape)
      if (line.every((b) => b === 0)) {
        out.push(0x5a)
        continue
      }
      // Packed longer than the line itself is sent as 16 different bytes, as the reference asks.
      const packed = ((p) => (p.length > LINE_BYTES + 1 ? Uint8Array.from([LINE_BYTES - 1, ...line]) : p))(packBits(line))
      out.push(0x47, packed.length & 0xff, packed.length >> 8, ...packed)
    }
    out.push(page === labels.length - 1 ? 0x1a : 0x0c)
  })
  return Uint8Array.from(out)
}

/** The shortest and longest a label may be, in dots along the tape: the reference's 4.4 mm, and 500 mm on a tube. */
export const PTOUCH_SHORTEST = 31
export const ptouchLongest = (tape: PtouchTape) => (tape.kind === 'tape' ? 7086 : 3543)

/**
 * A flag on tape: the label, a blank stretch that goes round the cable, and
 * the label again turned end over end, so with the tape folded back on
 * itself round the cable both faces read the right way up.
 */
export function ptouchFlag(dots: PtouchDots, round: number): PtouchDots {
  const width = dots.width * 2 + round
  const data = new Uint8Array(width * dots.height)
  for (let y = 0; y < dots.height; y++)
    for (let x = 0; x < dots.width; x++) {
      const on = dots.data[y * dots.width + x]!
      data[y * width + x] = on
      data[(dots.height - 1 - y) * width + (width - 1 - x)] = on
    }
  return { width, height: dots.height, data }
}

/** The round a flag leaves for the cable, in millimetres: enough for a thick multicore. */
export const PTOUCH_FLAG_ROUND_MM = 30
