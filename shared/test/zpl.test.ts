import { describe, expect, it } from 'vitest'
import { barcodeBars } from '../src/labels.ts'
import { zplCableBarcodeFits, zplCableLabels, zplGraphic, zplLabel, zplIsLabels, zplLabels, zplLines, zplLogoBox, zplText } from '../src/zpl.ts'

describe('labels for the label printer', () => {
  it('sizes each layout in 300 dpi dots', () => {
    expect(zplLabel({ number: 'SH-000123' }, 'wide')).toMatch(/^\^XA\^CI28\^PW591\^LL295\^LH0,0\n/)
    expect(zplLabel({ number: 'SH-000123' }, 'kit')).toContain('^PW673^LL378')
    expect(zplLabel({ number: 'SH-000123' }, 'long')).toContain('^PW1181^LL295')
    expect(zplLabel({ number: 'SH-000123' }, 'square')).toContain('^PW295^LL295')
  })

  it('gives a long name three lines and bigger type on the 57 × 32 mm label, the usual one, all inside the label', () => {
    const name = 'Shure Axient Digital AD4Q four channel wireless receiver 470 to 636 MHz'
    const z = zplLabel({ number: 'SH-000123', caption: name, code: 'AD4Q-A' }, 'kit')
    const fields = [...z.matchAll(/\^FO(\d+),(\d+)\^A0N,(\d+),\d+\^FH\^FD([^^]*)\^FS/g)].map((m) => ({ x: +m[1]!, y: +m[2]!, h: +m[3]!, text: m[4]! }))
    // The number, the company's name, three lines of the product's, the stock code.
    expect(fields.map((f) => f.text)[0]).toBe('SH-000123')
    expect(fields).toHaveLength(6)
    expect(fields[2]!.text + ' ' + fields[3]!.text).toBe(name.slice(0, (fields[2]!.text + ' ' + fields[3]!.text).length))
    expect(fields[5]!.text).toBe('AD4Q-A')
    // Bigger than the 50 × 25 mm label's: the number 5 mm high and the words 3 mm.
    expect(fields[0]!.h).toBe(59)
    expect(fields[2]!.h).toBe(35)
    // Nothing below the label's foot, and no line on top of the one before.
    for (const [i, f] of fields.entries()) {
      expect(f.y + f.h).toBeLessThanOrEqual(378)
      if (i) expect(f.y).toBeGreaterThanOrEqual(fields[i - 1]!.y + fields[i - 1]!.h)
    }
    // A short name still takes one line.
    expect(zplLabel({ number: 'SH-000123', caption: 'd&b Y10P' }, 'kit')).toContain('^FDd&b Y10P^FS')
  })

  it('draws the QR code from the number, at the most error correction, and prints it once', () => {
    const z = zplLabel({ number: 'SH-000123', caption: 'd&b Y10P', code: 'Y10P' }, 'wide')
    expect(z).toMatch(/\^BQN,2,\d+\^FDHA,SH-000123\^FS/)
    expect(z).toContain('^FDd&b Y10P^FS')
    expect(z.trimEnd().endsWith('^PQ1^XZ')).toBe(true)
  })

  it('writes the name in words with no logo, and the logo as a graphic when there is one', () => {
    expect(zplLabel({ number: 'SH-000001' }, 'wide')).toContain('^FDSession Hire^FS')
    const logo = zplGraphic(16, 2, (x) => x < 8)
    const z = zplLabel({ number: 'SH-000001' }, 'wide', logo)
    expect(z).not.toContain('Session Hire')
    expect(z).toContain('^GFA,4,4,2,FF00FF00^FS')
  })

  it('sends the logo once at the head of a job of several labels, and each label draws it from the printer', () => {
    const logo = zplGraphic(16, 2, (x) => x < 8)
    const job = zplLabels([{ number: 'SH-000001' }, { number: 'SH-000002' }, { number: 'SH-000003' }], 'wide', logo)
    expect(job.startsWith('~DGR:SHLOGO.GRF,4,2,FF00FF00\n^XA')).toBe(true)
    expect(job.match(/\^XGR:SHLOGO\.GRF,1,1\^FS/g)).toHaveLength(3)
    expect(job).not.toContain('^GFA')
    // One label alone carries its own, as before.
    expect(zplLabels([{ number: 'SH-000001' }], 'wide', logo)).toContain('^GFA,4,4,2,FF00FF00^FS')
    // A hundred long labels with the biggest logo stay far under what one request to the app may hold.
    const box = zplLogoBox('long')
    const big = zplGraphic(box.maxWidth, box.height, (x, y) => (x + y) % 2 === 0)
    const hundred = zplLabels(Array.from({ length: 100 }, (_, i) => ({ number: `SH-${String(i).padStart(6, '0')}`, caption: 'A product with quite a long name on it', code: '0123-004' })), 'long', big)
    expect(hundred.length).toBeLessThan(120_000)
  })

  it('tells the app’s own labels from anything else sent the printer’s way', () => {
    const logo = zplGraphic(16, 2, (x) => x < 8)
    const cable = { words: 'XLR ^ 10 m ~', code: 'XLR-10M', kind: 'barcode', length: '10 m', colour: 'RED' } as const
    for (const layout of ['wide', 'long', 'square'] as const) {
      expect(zplIsLabels(zplLabels([{ number: 'SH-000001', caption: 'Shure ^SM58~ _x', code: '0123-004' }], layout, logo))).toBe(true)
      expect(zplIsLabels(zplLabels([{ number: 'SH-000001' }, { number: '0123-004', caption: 'Two' }], layout, logo))).toBe(true)
      expect(zplIsLabels(zplLabels([{ number: 'SH-000001' }], layout))).toBe(true)
    }
    for (const layout of ['wrap', 'flag'] as const) expect(zplIsLabels(zplCableLabels(cable, layout, 2, logo))).toBe(true)
    // Settings, files, restarts and stored formats are not labels.
    expect(zplIsLabels('! U1 setvar "weblink.ip.conn1.location" "https://elsewhere.example/"\r\n')).toBe(false)
    expect(zplIsLabels('^XA^FO10,10^FDok^FS^XZ\n! U1 do "device.reset" ""\r\n')).toBe(false)
    expect(zplIsLabels('^XA^JUF^XZ')).toBe(false)
    expect(zplIsLabels('^XA^DFR:X.ZPL^FO10,10^FDok^FS^XZ')).toBe(false)
    expect(zplIsLabels('~JR')).toBe(false)
    expect(zplIsLabels('^XA^FO10,10^FDok^FS^XZ~JR')).toBe(false)
    expect(zplIsLabels('~DGE:OTHER.GRF,4,2,FF00FF00\n^XA^FO10,10^FDok^FS^XZ')).toBe(false)
    expect(zplIsLabels('^XA^FO10,10^FDok^FS^XZ words between ^XA^FO10,10^FDok^FS^XZ')).toBe(false)
    expect(zplIsLabels('')).toBe(false)
  })

  it("keeps ZPL's own characters and a scanner's separators out of a field", () => {
    expect(zplText('Amp ^rack~ 2_b')).toBe('Amp _5Erack_7E 2_5Fb')
    expect(zplText('a\u001db')).toBe('a b')
    expect(zplText('x'.repeat(200), 10)).toBe(`${'x'.repeat(9)}…`)
  })

  it('cuts a long product name to the label, over two lines where there is height, and never prints it over itself', () => {
    const name = 'Sample Loudspeaker Model 12 Inch Active With Bracket'
    const wide = zplLabel({ number: '0123-004', caption: name, code: 'AUD-0123' }, 'wide')
    // No one-line block left for the printer to print the overflow on top of.
    expect(wide).not.toMatch(/\^FB\d+,1,0,L/)
    expect(wide).toContain('^FDSample Loudspeaker^FS')
    expect(wide).toMatch(/\^FDModel 12 Inch [^^]*…\^FS/)
    // The long label has the width, not the height: one line, cut.
    const long = zplLabel({ number: 'SH-000123', caption: `${name} And A Very Long Tail Of Words To Cut`, code: 'AUD-0123' }, 'long')
    expect(long.match(/Sample Loudspeaker/g)).toHaveLength(1)
    expect(long).toMatch(/\^FDSample Loudspeaker Model 12 [^^]*…\^FS/)
    // The number is never cut.
    expect(zplLabel({ number: 'AUD-0123-004', caption: name }, 'wide')).toContain('^FDAUD-0123-004^FS')
    expect(zplLines('one two three', 7, 2)).toEqual(['one two', 'three'])
    expect(zplLines('abcdefghij', 4, 2)).toEqual(['abcd', 'efghij'])
    expect(zplLines('short', 20, 2)).toEqual(['short'])
  })

  it('leaves the QR code its clear border of four modules', () => {
    // Wide: ten dots a module, so forty dots in from the edge, and the words forty past its far side.
    const wide = zplLabel({ number: 'SH-000123' }, 'wide')
    expect(wide).toMatch(/\^FO40,\d+\^BQN,2,10/)
    expect(wide).toMatch(/\^FO290,\d+\^A0N/)
    // Square with a foot: seven dots a module, four modules from the top (less what ^BQ adds itself), the number two modules under it.
    const square = zplLabel({ number: '0123-004', code: 'AUD' }, 'square')
    expect(square).toContain('^FO74,18^BQN,2,7')
    expect(square).toContain('^FO0,189^A0N')
  })

  it('pads a graphic to whole bytes, white', () => {
    const g = zplGraphic(10, 1, () => true)
    expect(g).toEqual({ width: 16, height: 1, hex: 'FFC0' })
  })

  it('puts many labels one after another', () => {
    const all = zplLabels([{ number: 'SH-000001' }, { number: 'SH-000002' }, { number: 'SH-000003' }], 'square')
    expect(all.match(/\^XA/g)).toHaveLength(3)
    expect(all.match(/\^XZ/g)).toHaveLength(3)
  })

  it('fits the logo into each layout', () => {
    for (const l of ['wide', 'long', 'square'] as const) expect(zplLogoBox(l).maxWidth).toBeGreaterThan(zplLogoBox(l).height)
  })
})

describe('cable labels for the label printer', () => {
  const cable = { words: 'XLR 10 m', code: 'XLR-10M', kind: 'barcode', length: '10 m', colour: 'RED' } as const

  it('sizes each label in 300 dpi dots and prints as many as asked with one label sent', () => {
    expect(zplCableLabels(cable, 'wrap', 2)).toMatch(/^\^XA\^CI28\^PW591\^LL295\^LH0,0\n/)
    expect(zplCableLabels(cable, 'flag', 2)).toContain('^PW1181^LL295')
    const z = zplCableLabels(cable, 'bag', 40)
    expect(z.match(/\^XA/g)).toHaveLength(1)
    expect(z.trimEnd().endsWith('^PQ40^XZ')).toBe(true)
  })

  it('says the length, its colour as white words on a black band, the words and the code', () => {
    const z = zplCableLabels(cable, 'wrap', 1)
    expect(z).toContain('^FD10 m^FS')
    expect(z).toMatch(/\^GB\d+,65,65\^FS\n\^FO\d+,\d+\^A0N,\d+,\d+\^FR\^FH\^FDRED\^FS/)
    expect(z).toContain('^FDXLR 10 m^FS')
    expect(z).toContain('^FDXLR-10M^FS')
  })

  it('draws the barcode bar for bar as the shared encoder has it, four dots a module on a 50 mm label', () => {
    const z = zplCableLabels({ ...cable, length: null, colour: null }, 'wrap', 1)
    const boxes = [...z.matchAll(/\^FO(\d+),\d+\^GB(\d+),65,\d+\^FS/g)].map((m) => [Number(m[1]), Number(m[2])])
    const bars = barcodeBars('XLR-10M')!
    expect(boxes).toHaveLength(bars.bars.length)
    const x0 = boxes[0]![0]!
    expect(boxes.map(([x, w]) => [(x! - x0) / 4, w! / 4])).toEqual(bars.bars)
    // Ten modules of white either side, inside the label.
    expect(x0).toBeGreaterThanOrEqual(40)
    expect(x0 + bars.width * 4 + 40).toBeLessThanOrEqual(591)
  })

  it('says it at both ends of a flag, the part round the cable blank', () => {
    const z = zplCableLabels(cable, 'flag', 1)
    expect(z.match(/\^FDXLR 10 m\^FS/g)).toHaveLength(2)
    const xs = [...z.matchAll(/\^FO(\d+),/g)].map((m) => Number(m[1]))
    // Nothing between 40 mm and 60 mm.
    expect(xs.some((x) => x > 472 && x < 709)).toBe(false)
  })

  it('draws a QR code of the stock code, and writes a code too long for bars in words only', () => {
    expect(zplCableLabels({ ...cable, kind: 'qr' }, 'bag', 1)).toMatch(/\^BQN,2,\d+\^FH\^FDHA,XLR-10M\^FS/)
    const long = 'A-VERY-LONG-STOCK-CODE-FOR-A-CABLE-1234'
    expect(zplCableBarcodeFits('XLR-10M', 'flag')).toBe(true)
    expect(zplCableBarcodeFits(long, 'wrap')).toBe(false)
    const z = zplCableLabels({ ...cable, code: long }, 'wrap', 1)
    expect(z).not.toMatch(/\^GB\d+,65,[1-9]\d?\^FS\n\^FO\d+,\d+\^GB/)
    expect(z).toContain(`^FD${long}^FS`)
  })
})

