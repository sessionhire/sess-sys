import { describe, expect, it } from 'vitest'
import { barcode, barcodeBars } from '../src/labels.ts'
import {
  packBits,
  ptouchFlag,
  ptouchJob,
  ptouchStatusRequest,
  ptouchTape,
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

  it('puts a tube’s dots on the pins in the middle of the head', () => {
    const tube = ptouchTape('hs2-8.8')
    expect(tube.offset * 2 + tube.pins).toBe(128)
    const line = rasterLine(
      dots(1, tube.pins, () => true),
      0,
      tube,
    )
    // Pins 40 to 87 are on: bytes 5 to 10 full, the rest empty.
    expect([...line]).toEqual([0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0])
    const top = rasterLine(
      dots(1, tube.pins, (_x, y) => y === 0),
      0,
      tube,
    )
    expect(top[5]).toBe(0x80)
  })

  it('makes a job: initialise, the print information with the length, auto cut, lines, and a feed at the end', () => {
    const tube = ptouchTape('hs2-8.8')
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
    const tube = ptouchTape('hs2-8.8')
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
    expect(read.tape?.id).toBe('hs2-8.8')
    expect(readPtouchStatus(new Uint8Array(32))).toBeUndefined()
    expect(tapeFromMedia(0x01, 12)?.id).toBe('tze-12')
    expect(tapeFromMedia(0x17, 21)?.id).toBe('hs3-21.0')
    expect(tapeFromMedia(0x00, 0)).toBeUndefined()
    expect([...ptouchStatusRequest().subarray(100)]).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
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
