import { describe, expect, it } from 'vitest'
import { lineMark, lineScreen, type PanelFacts, type QuoteLine } from '../src/index.ts'
import {
  DEEP_PORT_PIXELS,
  keptPlan,
  partsKept,
  PORT_PIXELS,
  processorAt,
  PROCESSORS_TO_HIRE,
  screenFacts,
  screenIncludes,
  screenPlan,
  screenWiring,
  showKept,
  showOf,
  showSaid,
  showWords,
  USUAL_SHOW,
  usualShow,
  type ScreenProduct,
  type ScreenShow,
} from '../src/led-screen.ts'
import { wiringSheet } from '../src/led-wiring.ts'

/**
 * A screen's frame rate and colour depth (ADR 0213). A data line carries so many bits a second, so a faster frame rate or
 * a deeper colour leaves it fewer pixels, and each maker says by how much. The figures here are the makers' own, written
 * out by hand from NovaStar's wiki (coex.wiki, its loading tables and its MX40 Pro page), the NovaPro UHD Jr's sheet and
 * Brompton's capacity calculator, never read back from the code under test.
 */

const at = (hz: 50 | 60 | 120, bits: 8 | 10 | 12 = 8): ScreenShow => ({ hz, bits })
const SHOWS: ScreenShow[] = [50, 60, 120].flatMap((hz) => [8, 10, 12].map((bits) => at(hz as 50, bits as 8)))

const product = (name: string, more: Partial<ScreenProduct> = {}): ScreenProduct => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  department: 'rigging',
  category: 'Rigging',
  weightKg: null,
  powerW: null,
  lengthM: null,
  dryHire: false,
  ...more,
})
const video = { department: 'video', category: 'Video equipment' } as const
const filed = { department: 'video', category: 'LED Processor' } as const
// The panel as the stock list has it: half a metre square, 128 pixels each way, on the card NovaStar's MX range drives.
const HALF: PanelFacts = { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A5s Plus' }
const absen = product('Absen NT 3.9', { ...video, weightKg: 8.5, powerW: 147, panel: HALF })
// The same panel on the card that takes 10-bit colour in 32 bits a pixel.
const pro = product('Absen PL 3.9 Pro', { ...video, weightKg: 8.5, powerW: 147, panel: { ...HALF, card: 'A10s Pro' } })
const v4st = product('ROE Vanish V4ST', { ...video, dryHire: true, weightKg: 27.5, powerW: 700, panel: { widthMm: 1000, heightMm: 1000, pixelsW: 216, pixelsH: 216, card: 'Brompton' } })
const [vx4s, hd, mx30, mx40, uhd, ku20] = ['Novastar VX4S', 'Novastar pro HD', 'Novastar MX30', 'Novastar MX40', 'Novastar UHD Jnr', 'Novastar KU20'].map((name) => product(name, filed)) as [ScreenProduct, ScreenProduct, ScreenProduct, ScreenProduct, ScreenProduct, ScreenProduct]
const reel = product('Cat 5 reel', { department: 'other', category: 'Cables', lengthM: 100 })
const cvt = product('Novastar CVT Pro', { department: 'video', category: '' })
const fibre = product('Single Mode Fibre', { ...video, lengthM: 100 })
const distro = product('SES 18 way video distro', { department: 'power', category: 'Power' })
const mystery = product('Mystery box processor', filed)
const kit = [reel, cvt, fibre, distro]

const planOf = (cols: number, rows: number, show: Partial<ScreenShow>, list: ScreenProduct[], more: { panel?: ScreenProduct; fibre?: boolean; backup?: boolean; count?: number } = {}) => {
  const panel = more.panel ?? absen
  return screenPlan({ panel, facts: panel.panel!, cols, rows, count: more.count ?? 1, stands: 'hung', ...(more.fibre ? { fibre: true } : {}), ...(more.backup ? { backup: true } : {}), ...show }, [panel, ...list, ...kit])
}
const rowOf = (plan: ReturnType<typeof planOf>, part: string) => plan.rows.find((r) => r.part === part)!
/** The panels on each of a screen's data lines, as the wiring lays them. */
const onLines = (plan: ReturnType<typeof planOf>) => screenWiring(plan.wires).screens[0]!.parts.flatMap((p) => p.lines.map((l) => l.panels.length))

describe("a screen's frame rate and colour depth", () => {
  describe('as it is kept and said', () => {
    it('keeps each only where it is not the usual one, and reads anything else back as the usual', () => {
      expect(USUAL_SHOW).toEqual({ hz: 60, bits: 8 })
      expect(showKept(USUAL_SHOW)).toEqual({})
      expect(showKept(at(50))).toEqual({ hz: 50 })
      expect(showKept(at(60, 10))).toEqual({ bits: 10 })
      expect(showKept(at(120, 12))).toEqual({ hz: 120, bits: 12 })
      for (const show of SHOWS) expect(showOf(showKept(show))).toEqual(show)
      expect(showOf(undefined)).toEqual(USUAL_SHOW)
      expect(showOf({})).toEqual(USUAL_SHOW)
      // A frame rate or a depth a screen isn't counted for is never taken as said.
      expect(showOf({ hz: 75, bits: 16 })).toEqual(USUAL_SHOW)
      expect(usualShow(showOf({ hz: 60, bits: 8 }))).toBe(true)
      expect(usualShow(at(50))).toBe(false)
    })

    it('says it in full to whoever cables by it, and only what is unusual on the quote', () => {
      expect(showWords(at(50, 10))).toBe('50 Hz in 10-bit colour')
      expect(showWords(USUAL_SHOW)).toBe('60 Hz in 8-bit colour')
      expect(showSaid(USUAL_SHOW)).toBe('')
      expect(showSaid(at(50))).toBe('50 Hz')
      expect(showSaid(at(60, 10))).toBe('10-bit colour')
      expect(showSaid(at(120, 12))).toBe('120 Hz, 12-bit colour')
      const f = screenFacts(HALF, 8.5, 147, 20, 12)
      expect(screenIncludes(f, 1)).toBe('20 panels wide by 12 high · 2,560 × 1,536 pixels')
      expect(screenIncludes(f, 1, false, USUAL_SHOW)).toBe('20 panels wide by 12 high · 2,560 × 1,536 pixels')
      expect(screenIncludes(f, 1, true, at(50, 10))).toBe('20 panels wide by 12 high · 2,560 × 1,536 pixels · a backup on every data line · 50 Hz, 10-bit colour')
      expect(screenIncludes(f, 2, false, at(120))).toBe('Each 20 panels wide by 12 high · 2,560 × 1,536 pixels · 120 Hz')
    })

    it("is part of a screen's line: taken where it is one a screen is counted for, and a change the quote sees", () => {
      const screen = { panel: 'p', cols: 20, rows: 12, stands: 'hung' as const }
      expect(lineScreen.parse(screen)).toEqual(screen)
      expect(lineScreen.parse({ ...screen, hz: 50, bits: 10 })).toEqual({ ...screen, hz: 50, bits: 10 })
      expect(lineScreen.parse({ ...screen, hz: 60, bits: 8 })).toEqual({ ...screen, hz: 60, bits: 8 })
      expect(lineScreen.safeParse({ ...screen, hz: 75 }).success).toBe(false)
      expect(lineScreen.safeParse({ ...screen, bits: 16 }).success).toBe(false)
      const line = (more: Partial<ScreenShow>): QuoteLine => ({ id: 'l1', kind: 'kit', what: 'LED screen 10 × 6 m, hung', ref: null, group: 'LED screen', qty: 1, days: 2, unitCents: 0, vat: '23', screen: { ...screen, ...more } })
      // One kept before there was a choice, and one kept at the usual, read as the same line.
      expect(lineMark(line({ hz: 60, bits: 8 }))).toBe(lineMark(line({})))
      expect(lineMark(line({ hz: 50 }))).not.toBe(lineMark(line({})))
      expect(lineMark(line({ bits: 10 }))).not.toBe(lineMark(line({})))
      expect(lineMark(line({ hz: 50 }))).not.toBe(lineMark(line({ hz: 120 })))
    })
  })

  describe("NovaStar's MX and KU range, by its wiki", () => {
    // A line: its pixels × the bits one takes × the frame rate, under 95% of a gigabit. 24 bits in 8-bit colour; in 10-bit 32
    // on an A10s Pro or an A8s Pro and 48 on any other card; 48 in 12-bit.
    const LINE: [ScreenShow, card: string, pixels: number][] = [
      [at(50), 'A5s Plus', 791_666],
      [at(60), 'A5s Plus', 659_722],
      [at(120), 'A5s Plus', 329_861],
      [at(50, 10), 'A10s Pro', 593_750],
      [at(60, 10), 'A10s Pro', 494_791],
      [at(60, 10), 'A8s Pro', 494_791],
      [at(120, 10), 'A10s Pro', 247_395],
      [at(50, 10), 'A5s Plus', 395_833],
      [at(60, 10), 'A5s Plus', 329_861],
      [at(60, 10), 'A8s', 329_861],
      [at(120, 10), 'A5s Plus', 164_930],
      [at(50, 12), 'A10s Pro', 395_833],
      [at(60, 12), 'A10s Pro', 329_861],
      [at(120, 12), 'A5s Plus', 164_930],
    ]
    it.each(LINE)('carries on a line at %o into an %s what its sum gives: %i pixels', (show, card, pixels) => {
      // The sum itself, so that the table above can't be a slip of the hand either: the most whole pixels that come to no more
      // than 95% of a gigabit. The wiki's own table rounds to the nearest, half a pixel over in places (791,667 at 50 Hz).
      const bits = show.bits === 8 ? 24 : show.bits === 10 && /Pro$/.test(card) ? 32 : 48
      expect(pixels * bits * show.hz).toBeLessThanOrEqual(950_000_000)
      expect((pixels + 1) * bits * show.hz).toBeGreaterThan(950_000_000)
      for (const name of ['Novastar MX40', 'Novastar MX30', 'Novastar MX20', 'Novastar KU20']) {
        const it = processorAt(name, show, card)
        if (it && 'line' in it) expect(it, name).toMatchObject({ line: pixels, thumb: false })
      }
      expect(processorAt('Novastar MX40', show, card)).toMatchObject({ line: pixels })
    })

    it('with no card given, counts 10-bit colour at the 48 bits every card takes', () => {
      expect(processorAt('Novastar MX40', at(60, 10))).toMatchObject({ line: 329_861 })
      expect(processorAt('Novastar MX40', at(60, 10), 'A card nobody knows')).toMatchObject({ line: 329_861 })
    })

    // What a unit loads, in pixels, as the wiki's loading tables give it for 50, 60 and 120 Hz. A dash is "does not support".
    const M = 1_000_000
    const LOADS: [name: string, bits: 8 | 10 | 12, card: string, at50: number | null, at60: number | null, at120: number | null][] = [
      ['Novastar MX40', 8, 'A5s Plus', 10.8 * M, 9 * M, 4.5 * M],
      ['Novastar MX40', 10, 'A10s Pro', 10.8 * M, 9 * M, 4.5 * M],
      ['Novastar MX40', 10, 'A5s Plus', 10.8 * M, 9 * M, 4.5 * M],
      ['Novastar MX40', 12, 'A5s Plus', 10.8 * M, 9 * M, 4.5 * M],
      ['Novastar MX30', 8, 'A5s Plus', 6.5 * M, 6.5 * M, 3.25 * M],
      ['Novastar MX30', 10, 'A10s Pro', 4.8 * M, 4.8 * M, 2.4 * M],
      ['Novastar MX30', 10, 'A5s Plus', 3.25 * M, 3.25 * M, 1.625 * M],
      ['Novastar MX30', 12, 'A10s Pro', null, null, null],
      ['Novastar MX20', 8, 'A5s Plus', 3.9 * M, 3.9 * M, 1.95 * M],
      ['Novastar MX20', 10, 'A10s Pro', 2.88 * M, 2.88 * M, 1.44 * M],
      // The wiki prints 2.95 million here, which six ports at 329,861 can't carry: their 1.95 million is what's kept to.
      ['Novastar MX20', 10, 'A5s Plus', 1.95 * M, 1.95 * M, 0.975 * M],
      ['Novastar MX20', 12, 'A5s Plus', null, null, null],
      ['Novastar KU20', 8, 'A5s Plus', 3.9 * M, 3.9 * M, 1.95 * M],
      ['Novastar KU20', 10, 'A10s Pro', null, null, null],
      ['Novastar KU20', 12, 'A5s Plus', null, null, null],
    ]
    it.each(LOADS)('%s in %i-bit colour into an %s loads what its table gives', (name, bits, card, at50, at60, at120) => {
      for (const [hz, pixels] of [[50, at50], [60, at60], [120, at120]] as const) {
        const it = processorAt(name, at(hz, bits), card)
        if (pixels === null) expect(it, `${hz} Hz`).toEqual({ no: name.endsWith('KU20') ? 'takes 8-bit colour only' : 'takes 10-bit colour at most' })
        else expect(it, `${hz} Hz`).toMatchObject({ pixels, thumb: false })
      }
    })
  })

  describe("Brompton's Tessera range, by its capacity calculator", () => {
    // A port: 252 million, over the frame rate times the bits a colour.
    it.each([
      [at(50), 630_000],
      [at(60), 525_000],
      [at(120), 262_500],
      [at(50, 10), 504_000],
      [at(60, 10), 420_000],
      [at(60, 12), 350_000],
      [at(120, 12), 175_000],
    ] as [ScreenShow, number][])('carries on a line at %o: %i pixels', (show, pixels) => {
      expect(pixels).toBe(Math.floor(252_000_000 / (show.hz * show.bits)))
      expect(processorAt('Brompton Tessera SX40', show)).toMatchObject({ line: pixels, thumb: false })
      expect(processorAt('Brompton Tessera S8', show)).toMatchObject({ line: pixels, thumb: false })
    })

    it('takes a T1 and an S4 at 60 Hz or slower, an S8 and an SX40 by the 540 million pixels each sends a second, and none past what its ports carry', () => {
      for (const name of ['Brompton Tessera T1', 'Brompton Tessera S4']) {
        expect(processorAt(name, at(120))).toEqual({ no: 'takes 60 Hz at most' })
        expect(processorAt(name, at(120, 10))).toEqual({ no: 'takes 60 Hz at most' })
      }
      expect(processorAt('Brompton Tessera T1', at(50))).toEqual({ line: 630_000, pixels: 525_000, thumb: false })
      // Four ports at 420,000 each: under the 2.1 million an S4 drives at 60 Hz in 8-bit colour. The calculator counts a unit
      // the same way: no more panels than its ports take between them.
      expect(processorAt('Brompton Tessera S4', at(50, 12))).toEqual({ line: 420_000, pixels: 1_680_000, thumb: false })
      // An S8 sends 540 million pixels a second, which at 120 Hz is still its 4.5 million, and its eight ports then carry 2.1
      // million between them. An SX40's 9 million is halved by the same 540 million, and its forty lines carry all of that.
      expect(processorAt('Brompton Tessera S8', at(120))).toEqual({ line: 262_500, pixels: 2_100_000, thumb: false })
      expect(processorAt('Brompton Tessera SX40', at(120))).toEqual({ line: 262_500, pixels: 4_500_000, thumb: false })
      expect(processorAt('Brompton Tessera SX40', at(50))).toEqual({ line: 630_000, pixels: 9_000_000, thumb: false })
      expect(processorAt('Brompton Tessera S8', at(50, 10))).toEqual({ line: 504_000, pixels: 4_032_000, thumb: false })
      // At 50 Hz in 8-bit colour an S8's ports carry more than it drives: its 4.5 million stands.
      expect(processorAt('Brompton Tessera S8', at(50))).toEqual({ line: 630_000, pixels: 4_500_000, thumb: false })
    })

    it("counts an SQ200, which isn't in the calculator, by the same sums and asks for a look", () => {
      expect(processorAt('Brompton Tessera SQ200', at(50))).toEqual({ line: 630_000, pixels: 36_000_000, thumb: false })
      expect(processorAt('Brompton Tessera SQ200', at(120))).toEqual({ line: 262_500, pixels: 18_000_000, thumb: true })
      expect(processorAt('Brompton Tessera SQ200', at(60, 10))).toEqual({ line: 420_000, pixels: 36_000_000, thumb: true })
    })
  })

  describe("NovaStar's older ranges, and every other maker's", () => {
    it("gives a NovaPro UHD Jr's line its sheet's 320,000 pixels in 10-bit and 12-bit colour, and the unit its sixteen ports' worth", () => {
      expect(DEEP_PORT_PIXELS).toBe(320_000)
      expect(processorAt('Novastar UHD Jnr', at(60, 10))).toEqual({ line: 320_000, pixels: 5_120_000, thumb: false })
      expect(processorAt('Novastar UHD Jnr', at(60, 12))).toEqual({ line: 320_000, pixels: 5_120_000, thumb: false })
      // No more at 50 Hz: its sheet doesn't say a line then carries more.
      expect(processorAt('Novastar UHD Jnr', at(50))).toEqual({ line: PORT_PIXELS, pixels: 10_400_000, thumb: false })
      expect(processorAt('Novastar UHD Jnr', at(50, 10))).toEqual({ line: 320_000, pixels: 5_120_000, thumb: false })
      // Its sheet lists 120 Hz and not what it loads then: half, by the rule of thumb, to be checked.
      expect(processorAt('Novastar UHD Jnr', at(120))).toEqual({ line: 325_000, pixels: 5_200_000, thumb: true })
      expect(processorAt('Novastar UHD Jnr', at(120, 10))).toEqual({ line: 160_000, pixels: 2_560_000, thumb: true })
    })

    it('leaves out a VX4S and a NovaPro HD past what each takes in, and counts a deeper picture into one by the rule of thumb', () => {
      expect(processorAt('Novastar VX4S', at(120))).toEqual({ no: 'takes 60 Hz at most' })
      expect(processorAt('Novastar pro HD', at(120))).toEqual({ no: 'takes 60 Hz at most' })
      expect(processorAt('Novastar VX4S', at(60, 12))).toEqual({ no: 'takes 10-bit colour at most' })
      // Four ports at 320,000 each: 1.28 million, under the 2.3 million each drives in 8-bit colour.
      expect(processorAt('Novastar VX4S', at(60, 10))).toEqual({ line: 320_000, pixels: 1_280_000, thumb: true })
      expect(processorAt('Novastar pro HD', at(50, 12))).toEqual({ line: 320_000, pixels: 1_280_000, thumb: true })
      expect(processorAt('Novastar VX4S', at(50))).toEqual({ line: PORT_PIXELS, pixels: 2_300_000, thumb: false })
    })

    it('counts one whose sheet was not read for it by the rule of thumb, which wants a look, and at 50 Hz as it is listed', () => {
      // Each as it's listed, then in 10-bit colour, then at 120 Hz: a line by the rule of thumb, a unit no more than its ports carry.
      const OTHERS: [name: string, ports: number, line: number, pixels: number, deep: [line: number, pixels: number], fast: [line: number, pixels: number]][] = [
        ['Novastar VX1000', 10, 650_000, 6_500_000, [320_000, 3_200_000], [325_000, 3_250_000]],
        ['Novastar MCTRL4K', 16, 650_000, 8_294_400, [320_000, 5_120_000], [325_000, 4_147_200]],
        ['Colorlight X16', 16, 655_360, 8_880_000, [322_638, 5_162_208], [327_680, 4_440_000]],
      ]
      for (const [name, ports, line, pixels, deep, fast] of OTHERS) {
        expect(processorAt(name, USUAL_SHOW), name).toEqual({ line, pixels, thumb: false })
        expect(processorAt(name, at(50)), name).toEqual({ line, pixels, thumb: false })
        expect(processorAt(name, at(60, 10)), name).toEqual({ line: deep[0], pixels: deep[1], thumb: true })
        expect(processorAt(name, at(120)), name).toEqual({ line: fast[0], pixels: fast[1], thumb: true })
        // The sums themselves: 320,000 of every 650,000, half at twice the frame rate, and no unit more than its ports carry.
        expect(deep, name).toEqual([Math.floor((line * 320_000) / 650_000), Math.min(pixels, ports * Math.floor((line * 320_000) / 650_000))])
        expect(fast, name).toEqual([line / 2, Math.min(pixels / 2, (ports * line) / 2)])
      }
      expect(processorAt('Colorlight X16', at(60, 12))).toMatchObject({ line: 322_638 })
      expect(processorAt('Something nobody makes', at(50))).toBeNull()
    })
  })

  it('at 60 Hz in 8-bit colour leaves every processor as it is listed, and no slower or shallower show takes one away', () => {
    const names = [...PROCESSORS_TO_HIRE.map((p) => p.name), 'Novastar VX4S', 'Novastar pro HD', 'Novastar KU20', 'Novastar MCTRL660', 'Novastar VX600']
    for (const name of names) {
      const usual = processorAt(name, USUAL_SHOW, 'A10s Pro')
      expect(usual, name).toMatchObject({ thumb: false })
      // At 50 Hz in 8-bit colour none carries less than at 60, and none is left out.
      const slower = processorAt(name, at(50), 'A10s Pro') as { line: number; pixels: number }
      expect(slower.line, name).toBeGreaterThanOrEqual((usual as { line: number }).line)
      expect(slower.pixels, name).toBeGreaterThanOrEqual((usual as { pixels: number }).pixels)
      // And none carries more for a faster frame rate or a deeper colour.
      for (const show of SHOWS.filter((s) => s.hz >= 60)) {
        const it = processorAt(name, show, 'A10s Pro')
        if (it && 'line' in it) {
          expect(it.line, `${name} ${showWords(show)}`).toBeLessThanOrEqual((usual as { line: number }).line)
          expect(it.pixels, `${name} ${showWords(show)}`).toBeLessThanOrEqual((usual as { pixels: number }).pixels)
        }
      }
    }
    // A plan asked for at the usual is the plan asked for with nothing said, to the letter.
    for (const list of [[vx4s, hd, mx30, mx40, uhd], [mystery], []]) {
      const plain = screenPlan({ panel: absen, facts: HALF, cols: 20, rows: 12, count: 2, stands: 'hung', fibre: true, backup: true }, [absen, ...list, ...kit])
      expect(planOf(20, 12, USUAL_SHOW, list, { fibre: true, backup: true, count: 2 })).toEqual(plain)
      expect(plain.wires.show).toEqual(USUAL_SHOW)
    }
  })

  describe('in a plan', () => {
    // The screen on the quote that asked the question: 10 m by 6 m of the Absen, 2,560 by 1,536 pixels.
    it('lays an MX40 Pro line as long as the frame rate and depth let it: 48 panels at 50 Hz, 36 at 60, 12 in 10-bit on an A5s Plus', () => {
      const usual = planOf(20, 12, {}, [mx40])
      expect(usual.lines).toBe(7)
      expect(onLines(usual)).toEqual([36, 36, 36, 36, 36, 36, 24])
      expect(usual.wires.perLine).toBe(659_722)

      // 791,666 pixels is 48 of these panels: four whole columns of 12.
      const slower = planOf(20, 12, { hz: 50 }, [mx40])
      expect(slower.lines).toBe(5)
      expect(onLines(slower)).toEqual([48, 48, 48, 48, 48])
      expect(slower.wires).toMatchObject({ show: { hz: 50, bits: 8 }, perLine: 791_666 })
      expect(rowOf(slower, 'processor').why).toBe('Drives 10.8 million pixels from 20 ports; this screen has 3,932,160 in 5 data lines')
      expect(rowOf(slower, 'data').items).toEqual([{ modelId: reel.id, qty: 5 }])
      expect(slower.working).toContain('A data line is counted at 791,666 pixels, for 50 Hz in 8-bit colour, as a tidy block of whole panels: whole columns, cut shorter only where a column is more than one line carries or that saves a processor.')
      expect(slower.working).toContain("That is NovaStar's own sum for its MX and KU range: a line's pixels × 24 bits × 50 Hz, under 95% of a gigabit.")

      // 329,861 pixels is 20 of them: one column of 12 a line, the 20 lines an MX40 Pro has ports for.
      const deeper = planOf(20, 12, { bits: 10 }, [mx40])
      expect(deeper.lines).toBe(20)
      expect(onLines(deeper)).toEqual(Array(20).fill(12))
      expect(rowOf(deeper, 'processor').items).toEqual([{ modelId: mx40.id, qty: 1 }])
      expect(rowOf(deeper, 'processor').check ?? '').not.toContain('rule of thumb')
      expect(deeper.working).toContain("That is NovaStar's own sum for its MX and KU range: a line's pixels × 48 bits × 60 Hz, under 95% of a gigabit. In 10-bit colour a pixel takes 48 bits on this panel's card: an A10s Pro or an A8s Pro takes it in 32.")
      // The same picture into the card that takes it lighter: 494,791 pixels, 30 panels, two columns a line.
      const lighter = planOf(20, 12, { bits: 10 }, [mx40], { panel: pro })
      expect(lighter.lines).toBe(10)
      expect(onLines(lighter)).toEqual(Array(10).fill(24))
      expect(lighter.working).toContain("That is NovaStar's own sum for its MX and KU range: a line's pixels × 32 bits × 60 Hz, under 95% of a gigabit. This panel's card takes 10-bit colour in 32 bits a pixel.")
    })

    it('never lays a line with more pixels than it is counted at, at any frame rate or depth', () => {
      const seen = { plans: 0, lines: 0 }
      for (const show of SHOWS)
        for (const list of [[mx40], [mx30], [uhd], [vx4s], [mystery], [], [product('Brompton Tessera SX40', filed)], [product('Colorlight X16', filed)]])
          for (const [cols, rows] of [[20, 12], [8, 5], [32, 12], [3, 2], [40, 20]] as const)
            for (const backup of [false, true]) {
              const panel = list[0]?.name.startsWith('Brompton') ? v4st : list[0]?.name.startsWith('Colorlight') ? product('Colorlight panel', { ...video, powerW: 160, panel: { ...HALF, card: 'Colorlight' } }) : absen
              const plan = planOf(cols, rows, show, list, { panel, backup })
              const w = plan.wires
              expect(w.show).toEqual(show)
              const each = panel.panel!.pixelsW! * panel.panel!.pixelsH!
              const tag = `${showWords(show)} ${list[0]?.name ?? 'none'} ${cols}×${rows}`
              // From the top, where a hung screen's cables come from, the drawing lays the lines the plan counted.
              const lines = screenWiring(w, { data: 'top' }).screens[0]!.parts.flatMap((p) => p.lines)
              for (const l of lines) expect(l.panels.length * each, tag).toBeLessThanOrEqual(w.perLine)
              if (plan.lines !== null && lines.length) expect(lines.length, tag).toBe(plan.lines)
              // Cabled any other way, the plan's own included, no line has more either; and its own way is never more lines.
              for (const data of [undefined, 'bottom', 'left', 'right', 'fewest'] as const) {
                const other = screenWiring(w, { data }).screens[0]!.parts.flatMap((p) => p.lines)
                for (const l of other) expect(l.panels.length * each, `${tag} ${data ?? 'as it comes'}`).toBeLessThanOrEqual(w.perLine)
                if (!data || data === 'fewest') expect(other.length, `${tag} ${data ?? 'as it comes'}`).toBeLessThanOrEqual(lines.length)
              }
              seen.plans++
              seen.lines += lines.length
            }
      expect(seen.plans).toBe(9 * 8 * 5 * 2)
      expect(seen.lines).toBeGreaterThan(5_000)
    })

    it('offers only the processors that take it, and says what each of the others takes', () => {
      const ours = [vx4s, hd, mx30, mx40, uhd, ku20]
      const usual = rowOf(planOf(20, 12, {}, ours), 'processor')
      expect(usual.choices.map((c) => c.name)).toEqual(expect.arrayContaining(ours.map((m) => m.name)))
      expect(usual.left).toBeUndefined()

      const fast = rowOf(planOf(20, 12, { hz: 120 }, ours), 'processor')
      expect(fast.choices.map((c) => c.name).sort()).toEqual(['Novastar KU20', 'Novastar MX30', 'Novastar MX40', 'Novastar UHD Jnr'])
      expect(fast.left).toEqual({ ids: [vx4s.id, hd.id], why: "Novastar VX4S and Novastar pro HD aren't offered for 120 Hz in 8-bit colour: each takes 60 Hz at most." })

      const deep = rowOf(planOf(20, 12, { bits: 12 }, ours), 'processor')
      expect(deep.choices.map((c) => c.name).sort()).toEqual(['Novastar MX40', 'Novastar UHD Jnr', 'Novastar pro HD'])
      expect(deep.left).toEqual({
        ids: [vx4s.id, mx30.id, ku20.id],
        why: "Novastar VX4S and Novastar MX30 aren't offered for 60 Hz in 12-bit colour: each takes 10-bit colour at most. Novastar KU20 isn't offered for 60 Hz in 12-bit colour: it takes 8-bit colour only.",
      })
      // Of the two that drive it with one and by their makers' own figures, the smaller there: a UHD Jr's sixteen ports carry
      // 5.12 million pixels in 12-bit colour, where an MX40 Pro drives 9 million.
      expect(deep.items).toEqual([{ modelId: uhd.id, qty: 1 }])
      expect(deep.why).toBe('Drives 5.12 million pixels from 16 ports; this screen has 3,932,160 in 14 data lines')

      // Where none takes it, the row says so and what each takes, and what to hire is one whose maker gives its figures there:
      // an MX40 Pro's line is 164,930 pixels, ten of these panels, so 24 lines at the fewest, and one has 20 ports.
      const none = rowOf(planOf(20, 12, { hz: 120, bits: 12 }, [vx4s, mx30, ku20]), 'processor')
      expect(none.items).toEqual([])
      expect(none.none).toBe('No processor in the stock list drives this screen at 120 Hz in 12-bit colour.')
      expect(none.left).toEqual({
        ids: [vx4s.id, mx30.id, ku20.id],
        why: "Novastar VX4S and Novastar MX30 aren't offered for 120 Hz in 12-bit colour: each takes 10-bit colour at most. Novastar KU20 isn't offered for 120 Hz in 12-bit colour: it takes 8-bit colour only.",
      })
      expect(none.hire).toEqual([{ name: 'NovaStar MX40 Pro', qty: 2, says: 'To hire for it: 2 × NovaStar MX40 Pro. One has 20 ports and this screen takes 24 data lines: 2 side by side, each driving part of it.' }])
    })

    it('says so under a processor whose figures there are a rule of thumb, and not under one whose maker gives them', () => {
      const thumb = 'Counted for 60 Hz in 10-bit colour at 320,000 pixels a line and 1.28 million in all, by a rule of thumb: check what its maker gives for it.'
      expect(rowOf(planOf(8, 5, { bits: 10 }, [vx4s]), 'processor').check).toContain(thumb)
      expect(rowOf(planOf(8, 5, { bits: 10 }, [uhd]), 'processor').check ?? '').not.toContain('rule of thumb')
      expect(rowOf(planOf(8, 5, { bits: 10 }, [mx30]), 'processor').check ?? '').not.toContain('rule of thumb')
      expect(rowOf(planOf(8, 5, { hz: 120 }, [uhd]), 'processor').check).toContain('Counted for 120 Hz in 8-bit colour at 325,000 pixels a line and 5.2 million in all, by a rule of thumb: check what its maker gives for it.')
      expect(planOf(8, 5, { bits: 10 }, [vx4s]).working).toContain(
        "Where a maker's figures for a frame rate or a colour depth weren't read, a line is counted by a rule of thumb: 320,000 pixels of every 650,000 in colour deeper than 8-bit, as NovaStar gives for its NovaPro UHD Jr, as much less as the frame rate is faster than 60 Hz, and no more at a slower one."
      )
      // A NovaPro UHD Jr's line in deeper colour is its own sheet's, and is said as that; at 120 Hz it is the rule of thumb again.
      expect(planOf(8, 5, { bits: 10 }, [uhd]).working).toContain("That is what this processor's own sheet gives a line in 10-bit or 12-bit colour.")
      expect(planOf(8, 5, { bits: 10 }, [uhd]).working.join(' ')).not.toContain('rule of thumb')
      expect(planOf(8, 5, { hz: 120, bits: 10 }, [uhd]).working.join(' ')).toContain('a line is counted by a rule of thumb')
    })

    it('counts a processor not known here, and a screen with none, by the planning figure at that frame rate and depth', () => {
      // 8 by 5 of the panel is 655,360 pixels, a column of five 81,920. Lines are laid in whole columns, as they're cabled: at
      // 650,000 a line takes seven columns, so two lines; at 320,000 three, so three; at 160,000 one, and two are 3,840 pixels
      // over, so eight lines of a column each.
      expect(planOf(8, 5, {}, [mystery]).lines).toBe(2)
      const deep = planOf(8, 5, { bits: 10 }, [mystery])
      expect(deep.wires).toMatchObject({ can: null, perLine: 320_000 })
      expect(deep.lines).toBe(3)
      expect(rowOf(deep, 'processor').check).toBe("Check it drives 655,360 pixels at 60 Hz in 10-bit colour, and the A5s Plus receiving card in this panel: what it loads and who makes it aren't known here.")
      expect(planOf(8, 5, { hz: 120, bits: 12 }, [mystery]).wires.perLine).toBe(160_000)
      expect(planOf(8, 5, { hz: 120, bits: 12 }, [mystery]).lines).toBe(8)
      expect(onLines(planOf(8, 5, { hz: 120, bits: 12 }, [mystery]))).toEqual([5, 5, 5, 5, 5, 5, 5, 5])
      expect(planOf(8, 5, { hz: 50 }, [mystery]).wires.perLine).toBe(650_000)
      // With no processor in the list, the lines are counted as the first to hire carries them: at 120 Hz an MX20, the
      // smallest whose maker gives its figures there, at 329,861 pixels a line by the wiki's sum. Four columns a line.
      const hiredIn = planOf(8, 5, { hz: 120 }, [])
      expect(rowOf(hiredIn, 'processor').hire?.[0]).toMatchObject({ name: 'NovaStar MX20', qty: 1 })
      expect(hiredIn.wires.perLine).toBe(329_861)
      expect(hiredIn.lines).toBe(2)
      // And where the panel's card isn't given there is none to suggest either: the planning figure, three columns a line.
      const bare = product('Panel with no card given', { ...video, weightKg: 8.5, powerW: 147, panel: { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128 } })
      expect(rowOf(planOf(8, 5, { hz: 120 }, [], { panel: bare }), 'processor').hire).toBeUndefined()
      expect(planOf(8, 5, { hz: 120 }, [], { panel: bare }).wires).toMatchObject({ can: null, perLine: 325_000 })
      expect(planOf(8, 5, { hz: 120 }, [], { panel: bare }).lines).toBe(3)
    })

    it('names to hire only what takes it, counted as it stands there', () => {
      // ROE's V4ST on Brompton cards, 12 m by 3 m: 2,592 by 648 pixels, 1.68 million. Nothing of ours drives it. An S8 does,
      // or two S4, whose picture is 1,920 wide at most.
      const usual = rowOf(planOf(12, 3, {}, [vx4s], { panel: v4st }), 'processor')
      expect(usual.hire?.map((h) => [h.qty, h.name])).toEqual([[1, 'Brompton Tessera S8'], [2, 'Brompton Tessera S4']])
      // At 120 Hz an S4 isn't one for it, and a line carries 262,500 pixels, five of these panels: nine lines at the fewest,
      // one more than an S8 has ports. An SX40 takes its twelve columns a line each, through two XD boxes.
      const fast = rowOf(planOf(12, 3, { hz: 120 }, [vx4s], { panel: v4st }), 'processor')
      expect(fast.hire).toEqual([
        { name: 'Brompton Tessera SX40', qty: 1, says: 'To hire for it: 1 × Brompton Tessera SX40 with 2 XD boxes. Drives 4.5 million pixels; this screen has 1,679,616 in 12 data lines.' },
        { name: 'Brompton Tessera S8', qty: 2, says: 'Or 2 × Brompton Tessera S8. One has 8 ports and this screen takes 9 data lines: 2 side by side, each driving part of it.' },
      ])
      // Of those that take as few, one whose figures there are its maker's comes before one counted by the rule of thumb. For
      // the Absen wall in 10-bit colour, with a VX4S that takes four: a NovaPro UHD Jr, whose sheet gives its line there,
      // before a VX16s with as many ports, whose sheet wasn't read for it; and of two, an MX30 by NovaStar's wiki.
      const deep = rowOf(planOf(20, 12, { bits: 10 }, [vx4s]), 'processor')
      expect(deep.items).toEqual([{ modelId: vx4s.id, qty: 4 }])
      expect(deep.hire).toEqual([
        { name: 'NovaStar NovaPro UHD Jr', qty: 1, says: 'Hired in, fewer would drive it: 1 × NovaStar NovaPro UHD Jr. Drives 5.12 million pixels from 16 ports; this screen has 3,932,160 in 14 data lines.' },
        { name: 'NovaStar MX30', qty: 2, says: 'Or 2 × NovaStar MX30. One drives 3.25 million pixels and this screen has 3,932,160: 2 side by side, each driving part of it.' },
      ])
    })
  })

  describe('on a screen kept on a quote', () => {
    const list = [absen, vx4s, mx30, mx40, uhd, ...kit]
    const had = new Set([absen.id, mx40.id, reel.id, distro.id])
    const screen = { panel: absen.id, cols: 20, rows: 12, stands: 'hung' as const }

    it('reads the plan back as it was counted', () => {
      expect(keptPlan(screen, 1, had, list)!.plan.lines).toBe(7)
      const slower = keptPlan({ ...screen, hz: 50 }, 1, had, list)!
      expect(slower.plan.lines).toBe(5)
      expect(slower.plan.wires.show).toEqual({ hz: 50, bits: 8 })
      expect(slower.off).toEqual(['fibre', 'backup'])
      // A processor the screen's frame rate leaves out is one it never had: its part is neither unticked nor picked.
      const fast = partsKept({ panel: absen, facts: HALF, cols: 20, rows: 12, count: 1, stands: 'hung', hz: 120 }, new Set([absen.id, vx4s.id, reel.id, distro.id]), list)
      expect(fast.picks.processor).toBeUndefined()
      expect(fast.off).not.toContain('processor')
    })

    it("says on the crew's wiring plan what the lines are counted for", () => {
      const lines = (kept: object) => [
        { id: 'head', what: 'LED screen 10 × 6 m, hung', qty: 1, screen: { ...screen, ...kept } },
        ...[...had].map((modelId, i) => ({ id: `u${i}`, what: modelId, qty: 1, modelId, under: 'head' })),
      ]
      const sheetOf = (kept: object) => {
        const all = lines(kept)
        return wiringSheet(all[0] as Parameters<typeof wiringSheet>[0], had, list)
      }
      const usual = sheetOf({})
      expect(usual.facts[1]).toBe('7 data lines from 1 × Novastar MX40. Cabled from the top in whole columns: no line has more than 36 panels.')
      expect(usual.notes).toContain('The lines are counted for 60 Hz in 8-bit colour: a faster frame rate or a deeper colour may be more than they carry.')
      const slower = sheetOf({ hz: 50, bits: 10 })
      // 395,833 pixels is 24 of the panels: two columns of 12.
      expect(slower.facts[1]).toBe('10 data lines from 1 × Novastar MX40, counted for 50 Hz in 10-bit colour. Cabled from the top in whole columns: no line has more than 24 panels.')
      expect(slower.notes).toContain('The lines are counted for 50 Hz in 10-bit colour: a faster frame rate or a deeper colour may be more than they carry.')
      expect(slower.notes).not.toContain('The lines are counted for 60 Hz in 8-bit colour: a faster frame rate or a deeper colour may be more than they carry.')
      // With no processor known, the planning figure it's laid by is the one for that frame rate and depth.
      const blind = wiringSheet({ id: 'head', what: 'LED screen', qty: 1, screen: { ...screen, bits: 12 } }, new Set([absen.id, mystery.id]), [absen, mystery, ...kit])
      expect(blind.warns).toContain("Mystery box processor isn't a processor with figures known here, so the lines are laid at 320,000 pixels each and numbered in turn. Check them against the processor.")
    })
  })
})
