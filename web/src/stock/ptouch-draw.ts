import { barcodeBars, ptouchLongest, ptouchShortest, type PtouchDots, type PtouchTape } from '@sh/shared'

/**
 * A cable label drawn as the P-touch's dots (ADR 0277), along a heat-shrink
 * tube or a tape: the length in big type, its colour as a word in a black
 * band (the printer prints black only), the stock code, and its barcode
 * running along the cable, where the tube stays flat however round the cable
 * is. Drawn on a canvas in the app's own display type, then cut to black and
 * white at the printer's own dots: 360 an inch on the P900W, 180 on the E560BT.
 */

export interface PtouchCableLabel {
  /** The length in words, such as "10 m", or none. */
  length: string | null
  /** The length's colour as a word, such as "RED", or none. */
  colour: string | null
  /** What it says beside them: the stock code, or the name of a product without one. */
  words: string
  /** What the barcode holds, or nothing for no barcode. */
  code: string
}

const mm = (n: number, tape: PtouchTape) => Math.round(n * tape.dpmm)

/** The display type the app draws in, falling back to any bold sans. */
function typeface(): string {
  const own = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue('--ds-font-display').trim()
  return own || 'Archivo, "IBM Plex Sans", Arial, sans-serif'
}

/** Waits for the display type to be ready, so the first label isn't drawn in a stand-in. */
export async function ptouchTypeReady(): Promise<void> {
  try {
    await document.fonts.load(`800 40px ${typeface()}`)
  } catch {
    // The stand-in type, then.
  }
}

/**
 * The label's dots, its height the tube's print area. Its parts sit one after
 * another along the tube with 2 mm between, the barcode's bars 0.28 mm a
 * module (two dots at 180 dpi, four at 360), 0.42 mm on a print 14 mm or
 * more across, with ten modules of white either side.
 */
export function drawPtouchCableLabel(label: PtouchCableLabel, tape: PtouchTape): PtouchDots {
  const h = tape.pins
  const gap = mm(2, tape)
  const font = typeface()
  const probe = document.createElement('canvas').getContext('2d')!
  const parts: { width: number; draw: (g: CanvasRenderingContext2D, x: number) => void }[] = []
  const text = (words: string, size: number, inBand: boolean) => {
    probe.font = `800 ${size}px ${font}`
    const pad = inBand ? Math.max(3, Math.round(h * 0.15)) : 0
    const width = Math.ceil(probe.measureText(words).width) + pad * 2
    parts.push({
      width,
      draw: (g, x) => {
        if (inBand) {
          g.fillStyle = '#000'
          g.fillRect(x, 0, width, h)
        }
        g.font = `800 ${size}px ${font}`
        g.textBaseline = 'middle'
        g.fillStyle = inBand ? '#fff' : '#000'
        g.fillText(words, x + pad, h / 2 + size * 0.04)
      },
    })
  }
  if (label.length) text(label.length, Math.round(h * 0.92), false)
  if (label.colour) text(label.colour, Math.round(h * 0.6), true)
  if (label.words) text(label.words, Math.round(h * (label.code ? 0.62 : 0.8)), false)
  const bars = label.code ? barcodeBars(label.code) : null
  if (bars) {
    const module = mm(h / tape.dpmm >= 14 ? 0.42 : 0.28, tape)
    const quiet = 10 * module
    parts.push({
      width: bars.width * module + quiet * 2,
      draw: (g, x) => {
        g.fillStyle = '#000'
        for (const [at, w] of bars.bars) g.fillRect(x + quiet + at * module, 0, w * module, h)
      },
    })
  }
  const width = Math.min(ptouchLongest(tape), Math.max(ptouchShortest(tape), parts.reduce((sum, p) => sum + p.width, 0) + gap * Math.max(0, parts.length - 1)))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = h
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, width, h)
  let x = 0
  for (const p of parts) {
    p.draw(g, x)
    x += p.width + gap
  }
  const rgba = g.getImageData(0, 0, width, h).data
  const data = new Uint8Array(width * h)
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4]! + rgba[i * 4 + 1]! + rgba[i * 4 + 2]! < 384 ? 1 : 0
  return { width, height: h, data }
}

/**
 * Draws dots onto a canvas as they'll print, black on white, for the
 * preview: on the whole width of the tube or tape, so the white either side
 * of the print shows, with 2 mm of feed at each end.
 */
export function paintPtouchDots(canvas: HTMLCanvasElement, dots: PtouchDots, tape: PtouchTape) {
  const edge = Math.max(0, Math.round((tape.mm * tape.dpmm - dots.height) / 2))
  const feed = mm(2, tape)
  canvas.width = dots.width + feed * 2
  canvas.height = dots.height + edge * 2
  const g = canvas.getContext('2d')!
  const img = g.createImageData(canvas.width, canvas.height)
  img.data.fill(255)
  for (let y = 0; y < dots.height; y++)
    for (let x = 0; x < dots.width; x++) {
      if (!dots.data[y * dots.width + x]) continue
      img.data.set([0, 0, 0, 255], ((y + edge) * canvas.width + x + feed) * 4)
    }
  g.putImageData(img, 0, 0)
}
