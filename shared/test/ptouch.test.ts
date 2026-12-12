import { describe, expect, it } from 'vitest'
import { barcode, barcodeBars } from '../src/labels.ts'
import { packDots, unpackDots } from '../src/ptouch-print.ts'
import {
  packBits,
  ptouchFlag,
  ptouchJob,
  ptouchStatusRequest,
  ptouchTape,
  ptouchTapeOn,
  ptouchTapes,
  ptouchTubeFits,
  rasterLine,
  readPtouchStatus,
  tapeFromMedia,
  type PtouchDots,
} from '../src/ptouch.ts'

/** Unpacks PackBits as the printer does, to check what we pack comes back the same. */
function unpack(bytes: Uint8Array): number[] {
  const out: number[] = []
  for (let i = 0; i < bytes.length; ) {
    const n = bytes[i]!
    if (n < 128) {
      out.push(...bytes.subarray(i + 1, i + 2 + n))
      i += n + 2
    } else {
      out.push(...new Array<number>(257 - n).fill(bytes[i + 1]!))
      i += 2
    }
  }
  return out
}

const dots = (width: number, height: number, on: (x: number, y: number) => boolean): PtouchDots => {
  const data = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = on(x, y) ? 1 : 0
  return { width, height, data }
}

describe('Brother P-touch raster (ADR 0277)', () => {
  it('packs a line as the reference’s own example does', () => {
    const line = Uint8Array.from([...new Array<number>(20).fill(0), 0x22, 0x22, 0x23, 0xba, 0xbf, 0xa2, 0x22, 0x2b])
    expect([...packBits(line).subarray(0, 4)]).toEqual([0xed, 0x00, 0xff, 0x22])
    expect(unpack(packBits(line))).toEqual([...line])
  })

  it('packs and unpacks any line the same', () => {
    for (let n = 0; n < 200; n++) {
      const line = Uint8Array.from({ length: 16 }, (_, i) => ((n * 7 + i * (n % 5)) % 3 === 0 ? 0xff : (n * i) & 0xff))
      expect(unpack(packBits(line))).toEqual([...line])
    }
  })

  it('puts a tube’s dots on the pins in the middle of the E560BT’s head', () => {
    const tube = ptouchTape('e560bt:hs2-8.8')
    expect(tube.offset * 2 + tube.pins).toBe(128)
    const line = rasterLine(
      dots(1, tube.pins, () => true),
      0,
      tube
    )
    // Pins 40 to 87 are on: bytes 5 to 10 full, the rest empty.
    expect([...line]).toEqual([0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0])
    const top = rasterLine(
      dots(1, tube.pins, (_x, y) => y === 0),
      0,
      tube
    )
    expect(top[5]).toBe(0x80)
  })

  it('makes a job: initialise, the print information with the length, auto cut, lines, and a feed at the end', () => {
    const tube = ptouchTape('e560bt:hs2-8.8')
    const label = dots(300, tube.pins, (x) => x > 100 && x < 110)
    const job = ptouchJob([label], { tape: tube })
    expect([...job.subarray(0, 100)].every((b) => b === 0)).toBe(true)
    expect([...job.subarray(100, 102)]).toEqual([0x1b, 0x40])
    const info = job.indexOf(0x7a, 102)
    // Only "recover" checked without the printer's own media bytes; heat-shrink 2:1; 300 lines.
    expect([...job.subarray(info - 2, info + 11)]).toEqual([0x1b, 0x69, 0x7a, 0x80, 0x11, 9, 0, 44, 1, 0, 0, 0, 0])
    expect(job[job.length - 1]).toBe(0x1a)
    // 291 empty lines as one byte each, 9 drawn.
    expect(job.filter((b) => b === 0x5a).length).toBeGreaterThanOrEqual(291)
  })

  it('checks the cassette when the printer has said which it is, and feeds between labels', () => {
    const tube = ptouchTape('e560bt:hs2-8.8')
    const one = dots(40, tube.pins, () => false)
    const job = ptouchJob([one, one], { tape: tube, media: { kind: 0x11, width: 9 } })
    const info = job.indexOf(0x7a, 102)
    expect(job[info + 1]).toBe(0x8e)
    expect(job.filter((b) => b === 0x0c).length).toBe(1)
    expect(job[job.length - 1]).toBe(0x1a)
  })

  it('reads a status: its problems, and the cassette in it', () => {
    const s = new Uint8Array(32)
    s.set([0x80, 0x20, 0x42, 0x30])
    s[8] = 0x08
    s[9] = 0x10
    s[10] = 9
    s[11] = 0x11
    const read = readPtouchStatus(s)!
    expect(read.problems).toEqual(['battery', 'cover'])
    expect(read.model).toBe('e560bt')
    expect(read.tape?.id).toBe('e560bt:hs2-8.8')
    s[4] = 0x6f // a P900W
    expect(readPtouchStatus(s)!.tape?.id).toBe('p900w:hs2-8.8')
    s[10] = 24 // the 23.6 mm tube, rounded
    expect(readPtouchStatus(s)!.tape?.id).toBe('p900w:hs2-23.6')
    expect(readPtouchStatus(new Uint8Array(32))).toBeUndefined()
    expect(tapeFromMedia(0x01, 12)?.id).toBe('p900w:tze-12')
    expect(tapeFromMedia(0x01, 36)?.id).toBe('p900w:tze-36')
    expect(tapeFromMedia(0x01, 36, 'e560bt')).toBeUndefined()
    expect(tapeFromMedia(0x17, 21, 'e560bt')?.id).toBe('e560bt:hs3-21.0')
    expect(tapeFromMedia(0x00, 0)).toBeUndefined()
    expect([...ptouchStatusRequest('e560bt').subarray(100)]).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
    expect([...ptouchStatusRequest().subarray(200)]).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
  })

  it('fills the P900W’s 70-byte line from the reference’s pins: an 8.8 mm tube after 240 unused', () => {
    const tube = ptouchTape('p900w:hs2-8.8')
    expect(tube.offset + tube.pins).toBeLessThanOrEqual(560)
    const line = rasterLine(
      dots(1, tube.pins, () => true),
      0,
      tube
    )
    expect(line.length).toBe(70)
    // Pins 240 to 335: bytes 30 to 41 full.
    expect(line.findIndex((b) => b !== 0)).toBe(30)
    expect(line.filter((b) => b === 0xff).length).toBe(12)
    expect(line[42]).toBe(0)
  })

  it('makes a P900W job: 200 nulls, tape as 00h, 2 mm of feed, and lines that unpack to 70 bytes', () => {
    const tape = ptouchTape('p900w:tze-24')
    const busy = dots(3, tape.pins, (x, y) => (x * 7 + y * 3) % 2 === 0)
    const job = ptouchJob([busy], { tape })
    expect([...job.subarray(0, 200)].every((b) => b === 0)).toBe(true)
    expect([...job.subarray(200, 202)]).toEqual([0x1b, 0x40])
    const info = job.indexOf(0x7a, 202)
    expect([...job.subarray(info + 1, info + 4)]).toEqual([0x80, 0x00, 24])
    const feed = job.indexOf(0x64, info)
    expect(job[feed + 1]! + job[feed + 2]! * 256).toBe(28)
    const g = job.indexOf(0x47, feed + 3)
    const n = job[g + 1]! + job[g + 2]! * 256
    expect(unpack(job.subarray(g + 3, g + 3 + n)).length).toBe(70)
  })

  it('sends tape to a P900W as 00h whatever its status called the cassette, and leaves the kind unchecked', () => {
    const tape = ptouchTape('p900w:tze-12')
    const one = dots(40, tape.pins, () => false)
    // Laminated (01h) and Flexible ID (14h) in the status: 00h in the print information, with width and length checked.
    for (const kind of [0x01, 0x14]) {
      const job = ptouchJob([one], { tape, media: { kind, width: 12 } })
      const info = job.indexOf(0x7a, 202)
      expect([...job.subarray(info + 1, info + 4)]).toEqual([0x8c, 0x00, 12])
    }
    // A tube is as its status says, and checked, on either printer.
    const tube = ptouchTape('p900w:hs2-11.7')
    const tubed = ptouchJob([dots(40, tube.pins, () => false)], { tape: tube, media: { kind: 0x11, width: 12 } })
    const at = tubed.indexOf(0x7a, 202)
    expect([...tubed.subarray(at + 1, at + 4)]).toEqual([0x8e, 0x11, 12])
  })

  it('knows the cassettes that print as tape, the flag labels that don’t, and a cassette that ran out', () => {
    // Non-laminated, fabric and Flexible ID are TZe tape by another name.
    for (const kind of [0x03, 0x04, 0x14]) expect(tapeFromMedia(kind, 12)?.id).toBe('p900w:tze-12')
    const s = new Uint8Array(32)
    s.set([0x80, 0x20, 0x42, 0x30, 0x6f])
    s[10] = 21
    s[11] = 0x13
    expect(readPtouchStatus(s)!.problems).toEqual(['flags'])
    expect(readPtouchStatus(s)!.tape).toBeUndefined()
    s[10] = 12
    s[11] = 0x14
    s[8] = 0x02
    expect(readPtouchStatus(s)!.problems).toEqual(['ended'])
    expect(readPtouchStatus(s)!.tape?.id).toBe('p900w:tze-12')
  })

  it('moves a tube to the nearest on the other printer', () => {
    expect(ptouchTapeOn('e560bt', ptouchTape('p900w:hs3-31.0')).id).toBe('e560bt:hs3-21.0')
    expect(ptouchTapeOn('p900w', ptouchTape('e560bt:tze-12')).id).toBe('p900w:tze-12')
    expect(ptouchTapes('p900w').length).toBe(17)
  })

  it('gives a barcode’s bars as the drawn one has them', () => {
    const b = barcodeBars('AUD-0123')!
    expect(barcode('AUD-0123')!.width).toBe(b.width)
    expect(b.bars[0]).toEqual([0, 2])
  })
})

describe('a flag on tape (ADR 0277, step 2)', () => {
  it('puts the label at both ends, the second turned end over end, with the round between', () => {
    const one = dots(3, 2, (x, y) => x === 0 && y === 0)
    const flag = ptouchFlag(one, 4)
    expect(flag.width).toBe(10)
    expect(flag.data[0]).toBe(1)
    // Turned end over end: the first dot of the first row is now the last of the last.
    expect(flag.data[2 * 10 - 1]).toBe(1)
    expect([...flag.data].filter(Boolean).length).toBe(2)
  })
})

describe('labels sent to the relay', () => {
  it('pack a dot to a bit and back', () => {
    const dots = { width: 13, height: 5, data: new Uint8Array(65).map((_, i) => ((i * 7) % 3 === 0 ? 1 : 0)) }
    const packed = packDots(dots)
    expect(packed.bits.length).toBe(9)
    expect(unpackDots(packed)).toEqual(dots)
  })

  it('opens on the tube a microphone cable takes, and says the cable each 2:1 tube fits', () => {
    expect(ptouchTape(undefined).id).toBe('p900w:hs2-11.7')
    expect(ptouchTubeFits(ptouchTape('p900w:hs2-11.7'))).toBe('cable 3.6 to 7.0 mm')
    expect(ptouchTubeFits(ptouchTape('p900w:hs2-8.8'))).toBe('cable 2.6 to 5.1 mm')
    expect(ptouchTubeFits(ptouchTape('p900w:tze-12'))).toBeUndefined()
    expect(ptouchTubeFits(ptouchTape('p900w:hs3-9.0'))).toBeUndefined()
  })
})
