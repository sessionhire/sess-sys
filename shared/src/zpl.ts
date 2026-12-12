import { barcodeBars, labelPayload, qrCode } from './labels.ts'
import { LABEL_DPI } from './printer.ts'

/**
 * Labels for the Zebra label printer, a ZD421 at 300 dpi (ADR 0178, first written for a ZT411), written in ZPL, the printer's own
 * language, so it prints them as they are: no print dialog, no page size to
 * get right, no fitting to the page, and a whole roll in one go. Its print
 * head is 300 dots an inch, about 11.8 dots a millimetre. The layouts are
 * the ones the browser prints (ADR 0015, ADR 0106): the QR code, drawn by
 * the printer itself and holding just the number at the most error
 * correction, the number in large type, the company's logo (or its name in
 * words), and on an item's own label its product and stock code.
 */

/** Dots a millimetre on a 300 dpi print head. */
export const ZPL_DOTS_PER_MM = LABEL_DPI / 25.4

/** The label sizes it prints, as the browser's label printer layouts. The first is the one a device starts on. */
export const ZPL_LAYOUTS = {
  // The usual kit label, and the one a device starts on: the height for a long name over three lines and the number in bigger type.
  kit: { name: '57 × 32 mm', width: 57, height: 32 },
  wide: { name: '50 × 25 mm', width: 50, height: 25 },
  long: { name: '100 × 25 mm, bigger type', width: 100, height: 25 },
  square: { name: '25 × 25 mm', width: 25, height: 25 },
} as const
export type ZplLayout = keyof typeof ZPL_LAYOUTS

/** A picture in the printer's own form, black dots and white: `^GFA` with its rows as hex. */
export interface ZplGraphic {
  /** Width in dots, a whole number of bytes' worth (a multiple of 8). */
  width: number
  height: number
  /** The rows top to bottom, each width / 8 bytes, as upper-case hex. */
  hex: string
  /** Already in the printer under ZPL_KEPT_LOGO, sent ahead of these labels: drawn from there. Set by zplLabels alone. */
  kept?: boolean
}

export interface ZplLabel {
  number: string
  /** The product's name, on an item's own label. */
  caption?: string
  /** The product's stock code. */
  code?: string
}

const dots = (mm: number) => Math.round(mm * ZPL_DOTS_PER_MM)

/**
 * Text as a field holds it: `^FH` reads `_` and two hex digits as that byte,
 * so the three characters ZPL itself uses (^ ~ _) are written that way, and
 * control characters (a scanner's separators) are dropped. Cut to `max`.
 */
export function zplText(text: string, max = 120): string {
  const clean = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  const cut = clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
  return cut.replace(/[_^~]/g, (c) => `_${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
}

/** A letter of the printer's own type is about this much of its height wide, taken a little wide so words are never cut. */
const LETTER = 0.56
/** How many letters of type `h` dots high fit a line `room` dots wide: words in small letters run nearer half the height a letter, and a line of capital Ws that runs over stops at the label's edge. */
const lettersIn = (room: number, h: number) => Math.max(2, Math.floor(room / (h * 0.48)))

/**
 * A text field: at x, y, in the printer's scalable font `h` dots high, on one
 * line `w` wide, cut to what fits. The cut is ours: the printer prints what
 * doesn't fit a one-line block over the line itself, which nobody can read.
 * Drawn from the left it has no block at all, so anything a wide letter
 * pushes past the edge just stops there; centred, it needs the block.
 */
const field = (x: number, y: number, h: number, w: number, text: string, align: 'L' | 'C' = 'L', whole = false) =>
  `^FO${x},${y}^A0N,${h},${Math.round(h * 0.9)}${align === 'C' ? `^FB${w},1,0,C` : ''}^FH^FD${zplText(text, whole ? 120 : lettersIn(w, h))}^FS`

/** The number itself is never cut: the layouts are sized for it, and a number with its end missing is worse than one that runs to the edge. */
const numberField = (x: number, y: number, h: number, w: number, number: string, align: 'L' | 'C' = 'L') => field(x, y, h, w, number, align, true)

/**
 * A name over at most `lines` lines of `letters` each, broken between words;
 * a word longer than a line is broken where the line ends, and what's left
 * after the last line is cut with an ellipsis.
 */
export function zplLines(text: string, letters: number, lines: number): string[] {
  const out: string[] = []
  let rest = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  while (rest && out.length < lines) {
    if (rest.length <= letters || out.length === lines - 1) {
      out.push(rest)
      rest = ''
      break
    }
    const space = rest.lastIndexOf(' ', letters)
    const at = space > 0 ? space : letters
    out.push(rest.slice(0, at))
    rest = rest.slice(at).trim()
  }
  return out
}

/**
 * The QR code for a number, drawn by the printer: model 2, the most error
 * correction (H, up to 30% can be scuffed off), the number as the data, each
 * module `mag` dots. "SH-000123" fits the smallest code there is, 21 modules
 * a side. `^BQ` sets its top a little below the field's origin, so it's
 * placed that much higher.
 */
const qr = (x: number, y: number, mag: number, number: string) => `^FO${x},${Math.max(0, y - 10)}^BQN,2,${mag}^FDHA,${zplText(labelPayload(number))}^FS`

/** The modules a side of a number's QR code: 21 for "SH-000123" at the most error correction, and for a code, "0123-004" (ADR 0195). */
const qrModules = (number: string) => qrCode(labelPayload(number)).size

/** The biggest module size, in dots, that fits a number's QR code into `mm`. */
const magFor = (mm: number, number: string) => Math.max(1, Math.min(10, Math.floor(dots(mm) / qrModules(number))))

/** The clear border a QR code needs to be found, in its own modules: the standard asks for four. */
const QUIET = 4

/** A number longer than an SH- one (codes printed with letters before 24 November 2026) gets type a little smaller to fit the same label (ADR 0195). */
const longNumber = (number: string) => number.length > 9

const graphic = (x: number, y: number, g: ZplGraphic) => {
  // Kept in the printer by the job that these labels are in: drawn from there, not sent again with every label.
  if (g.kept) return `^FO${x},${y}^XG${ZPL_KEPT_LOGO},1,1^FS`
  const bytes = g.hex.length / 2
  return `^FO${x},${y}^GFA,${bytes},${bytes},${g.width / 8},${g.hex}^FS`
}

/**
 * Where a job keeps its logo in the printer while it prints: in its working memory (R:), which the next job writes
 * over and a restart empties, so nothing is left behind and nothing has to be there already.
 */
export const ZPL_KEPT_LOGO = 'R:SHLOGO.GRF'

/** The logo sent to the printer once, ahead of the labels that draw it: `~DG` with its size in bytes, a row's bytes and the rows as hex. */
const keepGraphic = (g: ZplGraphic) => `~DG${ZPL_KEPT_LOGO},${g.hex.length / 2},${g.width / 8},${g.hex}\n`

/**
 * One label in ZPL, `^XA` to `^XZ`, for a layout: the same parts, placed as
 * the browser's layouts place them.
 */
export function zplLabel(label: ZplLabel, layout: ZplLayout, logo?: ZplGraphic): string {
  const { width, height } = ZPL_LAYOUTS[layout]
  const pw = dots(width)
  const ll = dots(height)
  const pad = dots(1.5)
  const parts = [`^XA^CI28^PW${pw}^LL${ll}^LH0,0`]
  if (layout === 'square') {
    const foot = !!(logo || label.code)
    // Smaller than the room it has, so the code keeps its clear border: four modules to the label's top, and two and the type's own head room to the number under it.
    const mag = magFor(foot ? 13 : 17, label.number)
    const side = mag * qrModules(label.number)
    const numberH = dots(longNumber(label.number) ? 2.6 : 3)
    const top = foot ? Math.max(dots(1), QUIET * mag) : Math.round((ll - side - 2 * mag - numberH) / 2)
    parts.push(qr(Math.round((pw - side) / 2), top, mag, label.number))
    const numberY = top + side + 2 * mag
    parts.push(numberField(0, numberY, numberH, pw, label.number, 'C'))
    if (foot) {
      const footY = numberY + dots(3.2)
      if (logo && label.code) {
        // Side by side, the pair centred: the logo, then the stock code.
        const logoW = Math.min(logo.width, dots(11))
        const codeW = dots(10)
        const x = Math.max(0, Math.round((pw - logoW - dots(1) - codeW) / 2))
        parts.push(graphic(x, footY, logo))
        parts.push(field(x + logoW + dots(1), footY + dots(0.3), dots(2), codeW, label.code))
      } else if (logo) parts.push(graphic(Math.max(0, Math.round((pw - logo.width) / 2)), footY, logo))
      else if (label.code) parts.push(field(0, footY, dots(2), pw, label.code, 'C'))
    }
  } else {
    const long = layout === 'long'
    const kit = layout === 'kit'
    const mag = magFor(21, label.number)
    const side = mag * qrModules(label.number)
    // Four modules clear either side of the code, as it has above and below.
    const quiet = Math.max(pad, QUIET * mag)
    parts.push(qr(quiet, Math.round((ll - side) / 2), mag, label.number))
    const x = quiet + side + Math.max(dots(long ? 3 : 1.5), QUIET * mag)
    const w = pw - x - (long ? dots(3) : pad)
    const big = dots(long ? 7.5 : kit ? (longNumber(label.number) ? 4.2 : 5) : longNumber(label.number) ? 3.2 : 3.8)
    const small = dots(long ? 3.2 : kit ? 3 : 2.4)
    const code = long ? dots(3.6) : small
    const gap = dots(long || kit ? 0.6 : 0.5)
    const logoH = logo ? logo.height : small
    const fixed = big + gap + logoH + (label.code ? gap + code : 0)
    // The product's name takes a second line when it needs one and the label has the height for it.
    const room = Math.max(1, Math.min(kit ? 3 : 2, Math.floor((ll - 2 * pad - fixed) / (small + gap))))
    const name = label.caption ? zplLines(label.caption, lettersIn(w, small), room) : []
    const lines = fixed + name.length * (gap + small)
    let y = Math.max(pad, Math.round((ll - lines) / 2))
    parts.push(numberField(x, y, big, w, label.number))
    y += big + gap
    if (logo) parts.push(graphic(x, y, logo))
    else parts.push(field(x, y, small, w, 'Session Hire'))
    y += logoH + gap
    for (const line of name) {
      parts.push(field(x, y, small, w, line))
      y += small + gap
    }
    if (label.code) parts.push(field(x, y, code, w, label.code))
  }
  parts.push('^PQ1^XZ')
  return parts.join('\n')
}

/**
 * Labels one after another, as one file or one job for the printer. With a logo and more than one label, the logo
 * goes once at the head of the job and each label draws it from the printer's memory: a hundred labels with the logo
 * in each was a hundred copies of it, enough in a long run to be too much for one request to the app.
 */
export function zplLabels(labels: readonly ZplLabel[], layout: ZplLayout, logo?: ZplGraphic): string {
  if (!logo || labels.length < 2) return labels.map((l) => zplLabel(l, layout, logo)).join('\n') + '\n'
  return keepGraphic(logo) + labels.map((l) => zplLabel(l, layout, { ...logo, kept: true })).join('\n') + '\n'
}

/** The commands the app's own labels are made of: anything else in a job isn't a label of ours. */
const LABEL_COMMANDS = new Set(['XA', 'XZ', 'CI', 'PW', 'LL', 'LH', 'FO', 'FD', 'FS', 'FH', 'FB', 'FR', 'A0', 'BQ', 'GB', 'GF', 'XG', 'PQ'])
const KEPT_LOGO_HEAD = new RegExp(`^~DG${ZPL_KEPT_LOGO.replace('.', '\\.')},\\d+,\\d+,[0-9A-Fa-f]+\\s*`)

/**
 * Whether a job for the label printer is labels as the app makes them and nothing more: whole `^XA…^XZ` formats made
 * only of the commands the app's labels use, after at most the one logo kept for them. So the way to the printer
 * can't be used to change its settings, store files on it or restart it (`! U1 …`, `~` commands, `^JU`, `^DF`): what a
 * field says is written without `^` or `~` (zplText), so any of those in a job is a command.
 */
export function zplIsLabels(job: string): boolean {
  const rest = job.replace(KEPT_LOGO_HEAD, '')
  if (rest.includes('~') || !/^\s*\^XA/.test(rest) || !/\^XZ\s*$/.test(rest)) return false
  // Nothing between one label's end and the next one's start.
  if (rest.split(/\^XZ/).some((part, i, all) => (i === all.length - 1 ? part.trim() !== '' : !/^\s*\^XA/.test(part)))) return false
  for (const m of rest.matchAll(/\^(..)/g)) if (!LABEL_COMMANDS.has(m[1]!)) return false
  return true
}

/** How big a logo is drawn on each layout, in dots: its height, and the most width it may take. */
export function zplLogoBox(layout: ZplLayout): { height: number; maxWidth: number } {
  if (layout === 'square') return { height: dots(2.6), maxWidth: dots(11) }
  if (layout === 'long') return { height: dots(5), maxWidth: dots(40) }
  if (layout === 'kit') return { height: dots(3.2), maxWidth: dots(30) }
  return { height: dots(2.4), maxWidth: dots(26) }
}

/**
 * A picture as the printer takes it, from its dots: `dark(x, y)` says
 * whether a dot is black. Each row is padded with white to a whole byte.
 */
export function zplGraphic(width: number, height: number, dark: (x: number, y: number) => boolean): ZplGraphic {
  const bytesPerRow = Math.ceil(width / 8)
  let hex = ''
  for (let y = 0; y < height; y++)
    for (let b = 0; b < bytesPerRow; b++) {
      let byte = 0
      for (let bit = 0; bit < 8; bit++) {
        const x = b * 8 + bit
        if (x < width && dark(x, y)) byte |= 0x80 >> bit
      }
      hex += byte.toString(16).toUpperCase().padStart(2, '0')
    }
  return { width: bytesPerRow * 8, height, hex }
}

/**
 * Cable labels (ADR 0095) in ZPL, so they go to the label printer as an
 * item's labels do, from a phone too (ADR 0191): what the cable is in big
 * type, its length with the length's colour as a word in a black band (the
 * printer prints black only), and its stock code as a barcode along the
 * cable or a QR code beside the words. The same four labels as the browser
 * prints; a flag says it at both ends, the part round the cable left blank.
 */
export const ZPL_CABLE_LAYOUTS = {
  wrap: { width: 50, height: 25, faces: [[0, 50]] },
  flag: { width: 100, height: 25, faces: [[0, 40], [60, 40]] },
  bag: { width: 50, height: 25, faces: [[0, 50]] },
  bigbag: { width: 100, height: 25, faces: [[0, 100]] },
} as const
export type ZplCableLayout = keyof typeof ZPL_CABLE_LAYOUTS

export interface ZplCable {
  /** What it is, such as "XLR 10 m". */
  words: string
  /** What the code holds, or nothing for no code. */
  code: string
  kind: 'barcode' | 'qr' | 'none'
  /** The length in words, such as "10 m", or none. */
  length: string | null
  /** The length's colour as a word, such as "RED", or none. */
  colour: string | null
}

const wide = (text: string, h: number) => Math.ceil(text.length * h * LETTER)
/** Type as tall as fits `text` on one line `room` dots wide, between `least` and `most` millimetres. */
const tall = (text: string, room: number, most: number, least = 2.6) => Math.max(dots(least), Math.min(dots(most), Math.floor(room / (Math.max(text.length, 1) * LETTER))))
/** Text at x, y in type `h` dots high, cut to what fits `room`, as a field with no block: drawn from the left. */
const words = (x: number, y: number, h: number, room: number, text: string, reverse = false) =>
  `^FO${x},${y}^A0N,${h},${Math.round(h * 0.9)}${reverse ? '^FR' : ''}^FH^FD${zplText(text, Math.max(2, Math.floor(room / (h * 0.45))))}^FS`

/** The widest a barcode's narrowest bar may be, in dots, for a code to fit `room` with ten modules of white either side; under 2 is too fine to scan. */
const barModule = (code: string, room: number) => {
  const b = barcodeBars(code)
  return b ? Math.min(4, Math.floor(room / (b.width + 20))) : 0
}

const cableRoom = (layout: ZplCableLayout) => dots(ZPL_CABLE_LAYOUTS[layout].faces[0][1] - 3)

/** Whether a stock code's barcode fits a cable label with bars wide enough to scan: a long code on a narrow label doesn't, and a QR code is the answer. */
export const zplCableBarcodeFits = (code: string, layout: ZplCableLayout) => barModule(code, cableRoom(layout)) >= 2

/** How big a logo is drawn on a cable label, in dots. */
export function zplCableLogoBox(): { height: number; maxWidth: number } {
  return { height: dots(3), maxWidth: dots(13) }
}

/** One face of a cable label, in a strip `x0` in and `w` wide. */
function cableFace(c: ZplCable, x0: number, w: number, ll: number, logo?: ZplGraphic): string[] {
  const pad = dots(1.5)
  const out: string[] = []
  let left = x0 + pad
  const right = x0 + w - pad
  const qrOn = c.kind === 'qr' && !!c.code
  if (qrOn) {
    const modules = qrCode(c.code).size
    const mag = Math.max(1, Math.min(10, Math.floor(dots(19) / modules)))
    const side = mag * modules
    out.push(`^FO${left},${Math.max(0, Math.round((ll - side) / 2) - 10)}^BQN,2,${mag}^FH^FDHA,${zplText(c.code)}^FS`)
    left += side + dots(1.5)
  }
  const room = right - left
  const module = c.kind === 'barcode' && c.code ? barModule(c.code, room) : 0
  const bars = module >= 2 ? barcodeBars(c.code) : null
  const head = c.length !== null || !!logo
  const gap = dots(0.7)
  const headH = head ? dots(bars ? 5.5 : 6.5) : 0
  const wordsH = tall(c.words, room, head ? (bars ? 4.2 : 5.5) : bars ? 6.5 : qrOn ? 7 : 10)
  const barH = dots(5.5)
  const smallH = dots(2.2)
  // The code in words: under a barcode, beside a QR code unless the code is the words themselves, and alone when a barcode won't fit.
  const codeLine = c.code && (c.kind === 'barcode' || (qrOn && c.code !== c.words))
  const total = (head ? headH + gap : 0) + wordsH + (bars ? gap + barH : 0) + (codeLine ? dots(0.4) + smallH : 0)
  let y = Math.max(pad, Math.round((ll - total) / 2))
  if (head) {
    let x = left
    if (c.length !== null) {
      out.push(words(x, y, headH, room, c.length))
      x += wide(c.length, headH) + dots(1)
      if (c.colour) {
        const bandType = Math.round(headH * 0.62)
        const inset = dots(0.8)
        const bandW = wide(c.colour, bandType) + inset * 2
        if (x + bandW <= right) {
          out.push(`^FO${x},${y}^GB${bandW},${headH},${headH}^FS`)
          out.push(words(x + inset, y + Math.round((headH - bandType) / 2), bandType, bandW, c.colour, true))
          x += bandW + dots(1)
        }
      }
    }
    if (logo && x + logo.width <= right) out.push(graphic(right - logo.width, y + Math.max(0, Math.round((headH - logo.height) / 2)), logo))
    y += headH + gap
  }
  out.push(words(left, y, wordsH, room, c.words))
  y += wordsH
  if (bars) {
    y += gap
    const x = left + Math.round((room - bars.width * module) / 2)
    // Each bar a filled box: the same bars the browser and the Brother print, checked with a scanner's reader, drawn by nobody's rules but ours.
    for (const [at, n] of bars.bars) out.push(`^FO${x + at * module},${y}^GB${n * module},${barH},${n * module}^FS`)
    y += barH
  }
  if (codeLine) out.push(words(left, y + dots(0.4), smallH, room, c.code))
  return out
}

/** `count` of one cable label, as one job for the printer: the label once, and how many of it (`^PQ`). */
export function zplCableLabels(c: ZplCable, layout: ZplCableLayout, count: number, logo?: ZplGraphic): string {
  const { width, height, faces } = ZPL_CABLE_LAYOUTS[layout]
  const ll = dots(height)
  const parts = [`^XA^CI28^PW${dots(width)}^LL${ll}^LH0,0`]
  for (const [x, w] of faces) parts.push(...cableFace(c, dots(x), dots(w), ll, logo))
  parts.push(`^PQ${Math.max(1, Math.round(count))}^XZ`)
  return parts.join('\n') + '\n'
}
