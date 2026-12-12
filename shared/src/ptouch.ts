/**
 * Brother P-touch label printers (ADR 0277): cable labels on heat-shrink
 * tube and TZe tape. The printer is sent dots in Brother's own raster
 * format, built here, so no Brother toolkit is needed; the iPhone and
 * Android apps, and Chrome on a desk, only carry the bytes
 * (web/src/stock/ptouch-link.ts).
 *
 * Two printers, each from Brother's "Raster Command Reference":
 * - the PT-P900W (the P900 series' reference, version 1.02): 360 dpi, a
 *   560-pin head, tape to 36 mm and tube to 31 mm, over Wi-Fi or USB;
 * - the PT-E560BT (the E550W/P750W/P710BT reference, version 1.02, its
 *   predecessors with the same 128-pin, 180 dpi head): over Bluetooth or USB.
 * The first real print settles what neither reference can: which way up the
 * picture comes out (`pinOf`), and for the E560BT that it takes the same bytes.
 */

export type PtouchModelId = 'p900w' | 'e560bt'

/** A printer: how fine it prints, its head, and what it takes. */
export interface PtouchModel {
  id: PtouchModelId
  name: string
  /** Dots a millimetre, along and across the tape. */
  dpmm: number
  /** Pins on the head; a line of them is pins / 8 bytes. */
  head: number
  /** Nothing bytes that clear anything half-sent, as its reference asks. */
  nulls: number
}

export const PTOUCH_MODELS: readonly PtouchModel[] = [
  { id: 'p900w', name: 'Brother PT-P900W', dpmm: 360 / 25.4, head: 560, nulls: 200 },
  { id: 'e560bt', name: 'Brother PT-E560BT', dpmm: 180 / 25.4, head: 128, nulls: 100 },
]

export const ptouchModel = (id: string | undefined): PtouchModel => PTOUCH_MODELS.find((m) => m.id === id) ?? PTOUCH_MODELS[0]!

export type TapeKind = 'tube' | 'tube3' | 'tape'

/** A tape or tube a printer takes, with the dots it can print across it (each reference's tables 2.3.2 and 2.3.5). */
export interface PtouchTape {
  /** Our own name for it on that printer, such as p900w:hs2-8.8, kept on the device as the one loaded last. */
  id: string
  model: PtouchModelId
  /** As a person reads it on the cassette. */
  name: string
  kind: TapeKind
  /** Its width in millimetres, as Brother names it: 8.8 for an 8.8 mm tube. */
  mm: number
  /** Pins that print across it, and the unused pins before them, from the line's first byte. */
  pins: number
  offset: number
  /** The printer's dots a millimetre. */
  dpmm: number
}

/** What the printer says of a laminated TZe tape and of each kind of heat-shrink tube. */
const MEDIA: Record<TapeKind, number> = { tape: 0x01, tube: 0x11, tube3: 0x17 }
/**
 * The other cassettes that print as tape does, each a TZe tape of the same widths under another name: non-laminated
 * (03h), fabric (04h) and Flexible ID, which is made for wrapping round cables (14h).
 */
const TAPE_LIKE: readonly number[] = [0x03, 0x04, 0x14]
/** Brother's ready-cut flag labels (FLe, 13h): cut to their own size, with their own layout, so not printed from here. */
const FLAG_LABELS = 0x13

const NAMES: Record<TapeKind, (mm: number) => string> = {
  tube: (mm) => `Heat-shrink tube ${mm.toFixed(1)} mm (2:1)`,
  tube3: (mm) => `Heat-shrink tube ${mm.toFixed(1)} mm (3:1)`,
  tape: (mm) => `Tape ${mm} mm`,
}
const KEYS: Record<TapeKind, (mm: number) => string> = { tube: (mm) => `hs2-${mm}`, tube3: (mm) => `hs3-${mm.toFixed(1)}`, tape: (mm) => `tze-${mm}` }

/** [kind, mm, print pins, unused pins before them] for each, as the model's reference tabulates them. */
const TABLES: Record<PtouchModelId, [TapeKind, number, number, number][]> = {
  // P900 series reference 2.3.5: the line's first byte is at the tape's "right margin" side.
  p900w: [
    ['tube', 5.8, 56, 260],
    ['tube', 8.8, 96, 240],
    ['tube', 11.7, 132, 222],
    ['tube', 17.7, 212, 182],
    ['tube', 23.6, 256, 160],
    ['tube3', 5.2, 40, 268],
    ['tube3', 9, 88, 244],
    ['tube3', 11.2, 100, 238],
    ['tube3', 21, 240, 168],
    ['tube3', 31, 360, 108],
    ['tape', 3.5, 48, 264],
    ['tape', 6, 64, 256],
    ['tape', 9, 106, 235],
    ['tape', 12, 150, 213],
    ['tape', 18, 234, 171],
    ['tape', 24, 320, 128],
    ['tape', 36, 454, 61],
  ],
  e560bt: [
    ['tube', 5.8, 28, 50],
    ['tube', 8.8, 48, 40],
    ['tube', 11.7, 66, 31],
    ['tube', 17.7, 106, 11],
    ['tube', 23.6, 128, 0],
    ['tube3', 5.2, 20, 54],
    ['tube3', 9, 44, 42],
    ['tube3', 11.2, 50, 39],
    ['tube3', 21, 120, 4],
    ['tape', 6, 32, 48],
    ['tape', 9, 50, 39],
    ['tape', 12, 70, 29],
    ['tape', 18, 112, 8],
    ['tape', 24, 128, 0],
  ],
}

export const PTOUCH_TAPES: readonly PtouchTape[] = PTOUCH_MODELS.flatMap((m) =>
  TABLES[m.id].map(([kind, mm, pins, offset]) => ({
    id: `${m.id}:${KEYS[kind](mm)}`,
    model: m.id,
    name: NAMES[kind](mm),
    kind,
    mm,
    pins,
    offset,
    dpmm: m.dpmm,
  })),
)

/** The tapes and tubes one printer takes. */
export const ptouchTapes = (model: PtouchModelId): PtouchTape[] => PTOUCH_TAPES.filter((t) => t.model === model)

/**
 * The cable each tube is made for, thinnest to thickest in millimetres, as
 * Brother's data sheet for the HSe tubes gives it: a tube has to slide on
 * and still grip once shrunk.
 */
const TUBE_FITS: Partial<Record<TapeKind, Record<string, [number, number]>>> = {
  tube: { '5.8': [1.7, 3.2], '8.8': [2.6, 5.1], '11.7': [3.6, 7.0], '17.7': [5.4, 10.6], '23.6': [7.3, 14.3] },
}

/** The cable a tube fits, in words such as "cable 3.6 to 7.0 mm", or nothing where Brother gives none (the 3:1 tubes, tape). */
export function ptouchTubeFits(tape: Pick<PtouchTape, 'kind' | 'mm'>): string | undefined {
  const fits = TUBE_FITS[tape.kind]?.[String(tape.mm)]
  return fits && `cable ${fits[0].toFixed(1)} to ${fits[1].toFixed(1)} mm`
}

/** The tube most of our cables take: 11.7 mm is made for cable of 3.6 to 7 mm, which is a microphone or data cable. (The 8.8 mm it was at first stops at 5.1 mm.) */
export const PTOUCH_DEFAULT_TAPE = 'p900w:hs2-11.7'

export const ptouchTape = (id: string | undefined): PtouchTape =>
  PTOUCH_TAPES.find((t) => t.id === id) ?? PTOUCH_TAPES.find((t) => t.id === PTOUCH_DEFAULT_TAPE)!

/** The same tube or tape on another printer, or the nearest it has of that kind, or its default. */
export function ptouchTapeOn(model: PtouchModelId, like: PtouchTape): PtouchTape {
  const near = ptouchTapes(model)
    .filter((t) => t.kind === like.kind)
    .sort((a, b) => Math.abs(a.mm - like.mm) - Math.abs(b.mm - like.mm))[0]
  return near ?? ptouchTapes(model)[0]!
}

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
 * comes out upside down, this is the one line to turn round: to
 * `head - 1 - (tape.offset + row)`, which also moves the print area to the
 * other margin should the P900 reference's drawing have the first byte at
 * the other end.
 */
const pinOf = (tape: PtouchTape, row: number) => tape.offset + row

/** One line of the head, across the tape at `x`. */
export function rasterLine(dots: PtouchDots, x: number, tape: PtouchTape): Uint8Array {
  const line = new Uint8Array(ptouchModel(tape.model).head / 8)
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
  /** Which printer answered: a P900 series one says so; any other is taken for the E560BT. */
  model: PtouchModelId
}

export type PtouchProblem = 'empty' | 'ended' | 'jam' | 'battery' | 'wrong' | 'cover' | 'hot' | 'flags' | 'unknown'

/** Each problem in the crew's words, with what to do. */
export const PTOUCH_PROBLEMS: Record<PtouchProblem, string> = {
  empty: 'No tape or tube in the printer. Put a cassette in and try again.',
  ended: 'The tape or tube has run out. Put a new cassette in, then print the labels that didn’t come out.',
  jam: 'The cutter has jammed. Open the cover, clear it and try again.',
  battery: 'The printer’s battery is low. Charge it or plug it in.',
  wrong: 'The cassette in the printer isn’t the one picked. Pick the one that’s in it, or change the cassette.',
  cover: 'The printer’s cover is open. Close it and try again.',
  hot: 'The printer is too hot. Let it cool for a few minutes.',
  flags: 'The cassette in the printer is Brother’s ready-cut flag labels (FLe), which aren’t printed from here. Put in a TZe tape or an HSe tube.',
  unknown: 'The printer has a cassette it doesn’t know. Use a Brother TZe tape or HSe tube.',
}

/** Reads a status, or undefined when the bytes aren't one. */
export function readPtouchStatus(bytes: Uint8Array): PtouchStatus | undefined {
  if (bytes.length < 32 || bytes[0] !== 0x80 || bytes[1] !== 0x20 || bytes[2] !== 0x42) return undefined
  // The P900 series' model codes: P900W "o" (the reference also prints 69h), P950NW "p", P900 "q".
  const model: PtouchModelId = [0x69, 0x6f, 0x70, 0x71].includes(bytes[4]!) ? 'p900w' : 'e560bt'
  const e1 = bytes[8]!
  const e2 = bytes[9]!
  const width = bytes[10]!
  const kind = bytes[11]!
  const problems: PtouchProblem[] = []
  if (e1 & 0x01 || kind === 0) problems.push('empty')
  // The cassette ran out part way: the label it was on didn't finish.
  if (e1 & 0x02) problems.push('ended')
  if (e1 & 0x04) problems.push('jam')
  if (e1 & 0x08) problems.push('battery')
  if (e2 & 0x01) problems.push('wrong')
  if (e2 & 0x10) problems.push('cover')
  if (e2 & 0x20) problems.push('hot')
  if (kind === FLAG_LABELS) problems.push('flags')
  if (kind === 0xff) problems.push('unknown')
  return { problems: [...new Set(problems)], tape: tapeFromMedia(kind, width, model), media: { kind, width }, type: bytes[18]!, model }
}

/**
 * The tape a cassette is, from the printer's own bytes: its kind, and its
 * width in whole millimetres, nearest of that kind on that printer (the P900
 * reference gives a 2:1 tube's width rounded: 9 for the 8.8 mm, 24 for the 23.6 mm).
 */
export function tapeFromMedia(kind: number, width: number, model: PtouchModelId = 'p900w'): PtouchTape | undefined {
  const of = (Object.keys(MEDIA) as TapeKind[]).find((k) => MEDIA[k] === kind) ?? (TAPE_LIKE.includes(kind) ? 'tape' : undefined)
  if (!of || !width) return undefined
  const near = ptouchTapes(model)
    .filter((t) => t.kind === of)
    .sort((a, b) => Math.abs(a.mm - width) - Math.abs(b.mm - width))
  return near[0] && Math.abs(near[0].mm - width) < 1.5 ? near[0] : undefined
}

/** Asking the printer how it is: clear anything half-sent, start afresh, ask. */
export function ptouchStatusRequest(model: PtouchModelId = 'p900w'): Uint8Array {
  return Uint8Array.from([...new Array<number>(ptouchModel(model).nulls).fill(0), 0x1b, 0x40, 0x1b, 0x69, 0x53])
}

export interface PtouchJob {
  tape: PtouchTape
  /** The printer's own media bytes from its status, so it refuses a cassette that isn't this one; none when it gave no status. */
  media?: { kind: number; width: number }
  /** Feed before and after each label, in dots: 2 mm if not said, never under 14 dots. */
  margin?: number
}

/**
 * The bytes for some labels, each cut off as it's done: the reference's
 * initialise, then for each label its print information, auto cut, the
 * feed, PackBits lines (an empty line as one byte) and a print, the last
 * with a feed so the tape comes out to be cut.
 */
export function ptouchJob(labels: readonly PtouchDots[], job: PtouchJob): Uint8Array {
  const model = ptouchModel(job.tape.model)
  const lineBytes = model.head / 8
  const out: number[] = [...new Array<number>(model.nulls).fill(0), 0x1b, 0x40]
  const margin = Math.max(14, Math.min(Math.round(127 * model.dpmm), Math.round(job.margin ?? 2 * model.dpmm)))
  labels.forEach((dots, page) => {
    const lines = dots.width
    // The P900 reference has tape as 00h here, whatever its status called the cassette (01h laminated, 03h, 14h…); the
    // E550W's has it as the status does. A tube is the same in both.
    const p900Tape = job.tape.kind === 'tape' && model.id === 'p900w'
    const kind = p900Tape ? 0x00 : (job.media?.kind ?? MEDIA[job.tape.kind])
    // Valid: width and length when the printer told us its cassette, so it checks it, and the kind too where what
    // goes here is the status's own byte. For tape on a P900 the kind isn't given to be checked: the width guards the
    // dots, and a printer that reads 00h otherwise than its reference says can't then refuse a good cassette.
    // With no status, only "recover".
    const valid = job.media ? (p900Tape ? 0x04 | 0x08 | 0x80 : 0x02 | 0x04 | 0x08 | 0x80) : 0x80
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
      // Packed longer than the line itself is sent as the line's bytes all different, as the reference asks.
      const packed = ((p) => (p.length > lineBytes + 1 ? Uint8Array.from([lineBytes - 1, ...line]) : p))(packBits(line))
      out.push(0x47, packed.length & 0xff, packed.length >> 8, ...packed)
    }
    out.push(page === labels.length - 1 ? 0x1a : 0x0c)
  })
  return Uint8Array.from(out)
}

/** The shortest and longest a label may be, in dots along the tape: 4.4 mm, and 500 mm on a tube, 1 m on tape. */
export const ptouchShortest = (tape: PtouchTape) => Math.ceil(4.4 * tape.dpmm)
export const ptouchLongest = (tape: PtouchTape) => Math.floor((tape.kind === 'tape' ? 1000 : 500) * tape.dpmm)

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
