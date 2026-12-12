import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { barcode, barcodeFits, labelPayload, labelsCsv, numberFromScan, numberText, qrCode, runNumbers } from '../src/labels.ts'
import { normaliseNumber, readProductCode, wholeNumber } from '../src/stock.ts'

/**
 * What goes on a label (ADR 0015): a QR code that any decoder reads back as
 * the number, and a run's numbers for a label maker.
 */

/** The QR code as a picture, 4 pixels a module inside the 4-module quiet zone a label leaves, read by a decoder as a camera would. */
function read(text: string): string | undefined {
  const { size, path } = qrCode(text)
  const dark = new Set<string>()
  // Walk the path back into modules: each part is a row's run of dark modules.
  for (const [, x, y, w] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let i = 0; i < Number(w); i++) dark.add(`${Number(x) + i},${y}`)
  const scale = 4
  const quiet = 4
  const side = (size + quiet * 2) * scale
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let py = 0; py < side; py++)
    for (let px = 0; px < side; px++) {
      const mx = Math.floor(px / scale) - quiet
      const my = Math.floor(py / scale) - quiet
      if (!dark.has(`${mx},${my}`)) continue
      const at = (py * side + px) * 4
      pixels[at] = pixels[at + 1] = pixels[at + 2] = 0
    }
  // jsqr is CommonJS, so its function is the module's default.
  return jsQR.default(pixels, side, side)?.data
}

describe('labels', () => {
  it('reads back as its number, from the first to the last', () => {
    for (const n of [1, 101, 4217, 123_456, 999_999]) {
      const number = numberText(n)
      expect(read(labelPayload(number))).toBe(number)
      expect(normaliseNumber(read(labelPayload(number))!)).toBe(number)
    }
  })

  it('is the smallest QR code, 21 modules square, at the highest error correction', () => {
    for (let n = 1; n <= 999_999; n += 37_037) expect(qrCode(labelPayload(numberText(n))).size).toBe(21)
  })

  it('reads back for a run of numbers', () => {
    const numbers = runNumbers({ first: 500, count: 60 })
    expect(numbers[0]).toBe('SH-000500')
    expect(numbers.at(-1)).toBe('SH-000559')
    for (const number of numbers) expect(read(labelPayload(number))).toBe(number)
  })

  it('lists part of a run, and none before the numbers are set aside', () => {
    expect(runNumbers({ first: 101, count: 500 }, 498)).toEqual(['SH-000599', 'SH-000600'])
    expect(runNumbers({ first: 101, count: 500 }, 0, 2)).toEqual(['SH-000101', 'SH-000102'])
    expect(runNumbers({ first: null, count: 500 })).toEqual([])
  })

  it('reads a web address ending in the number as the number, and leaves anything else alone', () => {
    expect(numberFromScan('HTTPS://EXAMPLE.COM/I/0123-004')).toBe('0123-004')
    expect(numberFromScan('https://example.com/i/SH-000123/')).toBe('SH-000123')
    expect(numberFromScan('0123-004')).toBe('0123-004')
    expect(numberFromScan('https://example.com/somewhere/else')).toBe('https://example.com/somewhere/else')
  })

  it('makes a spreadsheet for a label maker', () => {
    expect(labelsCsv(runNumbers({ first: 101, count: 3 }))).toBe(
      'Number,QR code\r\nSH-000101,SH-000101\r\nSH-000102,SH-000102\r\nSH-000103,SH-000103\r\n'
    )
  })
})

describe('cable label barcodes', () => {
  it('draws Code 128 with its check value and stop', () => {
    // Start B, "A" (33), check (104 + 33) % 103 = 34, stop: 11 + 11 + 11 + 13 modules.
    const one = barcode('A')!
    expect(one.width).toBe(46)
    expect(one.path.startsWith('M0 0h2v1h-2z')).toBe(true)
    // Every value is 11 modules wide, and the stop 13.
    expect(barcode('XLR-10M')!.width).toBe(11 * (1 + 7 + 1) + 13)
  })
  it('takes only what fits', () => {
    expect(barcodeFits('XLR-10M')).toBe(true)
    expect(barcodeFits('')).toBe(false)
    expect(barcodeFits('Ó Briain')).toBe(false)
    expect(barcodeFits('x'.repeat(41))).toBe(false)
    expect(barcode('Ó')).toBeNull()
  })
})

describe('a whole number', () => {
  it('is a label number with all six digits, however it is typed or read', () => {
    for (const typed of ['SH-000123', 'sh-000123', ' SH 000123 ', 'sh000123', '000123', 'https://hire.example/a/000123', 'https://hire.example/a/000123/'])
      expect(wholeNumber(typed)).toBe('SH-000123')
    // What a label's QR code holds, as a scanner reads it.
    expect(wholeNumber(labelPayload(numberText(4217)))).toBe('SH-004217')
  })

  it('is not one still being typed, nor anything that is not a label number', () => {
    for (const typed of ['', '1', '123', '00012', 'SH-123', 'SH-00012', 'sh 12', '0001234', 'SH-0001234', 'SH-000000', '000000', 'a-0102', 'XLR-10M', '/a/123'])
      expect(wholeNumber(typed)).toBeUndefined()
  })
})

describe("a product's code on its own", () => {
  it('is four digits, or the letters it was first printed with, and nothing else', () => {
    expect(readProductCode('0123')).toBe('0123')
    expect(readProductCode(' 0123 ')).toBe('0123')
    expect(readProductCode('AUD-0123')).toBe('0123')
    expect(readProductCode('0000')).toBeUndefined()
    expect(readProductCode('123')).toBeUndefined()
    expect(readProductCode('0123-004')).toBeUndefined()
    expect(readProductCode('SH-0123')).toBeUndefined()
    expect(readProductCode('000123')).toBeUndefined()
  })
})
