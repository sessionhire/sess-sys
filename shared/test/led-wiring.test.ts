import { describe, expect, it } from 'vitest'
import { quoteToWire, type PanelFacts } from '../src/index.ts'
import { CIRCUIT_W, keptPlan, PORT_PIXELS, screenPlan, screenWiring, type PanelAt, type ScreenPicks, type ScreenProduct, type ScreenWiring } from '../src/led-screen.ts'
import { MOST_WIRED_PANELS, quoteWiring, screensOn, wiringPaper, wiringSheet, type WiringLine } from '../src/led-wiring.ts'

/**
 * The crew's wiring plan (ADR 0212): every data line and power circuit of a screen laid out by the figures that counted
 * it, and the same said in words and drawn from behind. Against a stock list named as a hire company's is.
 */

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
// Half a metre square at 3.9 mm, 160 W, on a card every NovaStar processor drives.
const HALF: PanelFacts = { widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128, card: 'A8s' }
const absen = product('Absen NT 3.9', { ...video, weightKg: 7.5, powerW: 160, panel: HALF })
// ROE's V4ST as its brochure gives it, on Brompton cards: a metre square, 700 W.
const v4st = product('ROE Vanish V4ST', { ...video, dryHire: true, weightKg: 27.5, powerW: 700, panel: { widthMm: 1000, heightMm: 1000, pixelsW: 216, pixelsH: 216, card: 'Brompton' } })
const [vx4s, mx30, mx40] = ['Novastar VX4S', 'Novastar MX30', 'Novastar MX40'].map((name) => product(name, filed)) as [ScreenProduct, ScreenProduct, ScreenProduct]
const reel = product('Cat 5 reel', { department: 'other', category: 'Cables', lengthM: 100 })
const cvt = product('Novastar CVT Pro', { department: 'video', category: '' })
const fibre = product('Single Mode Fibre', { ...video, lengthM: 100 })
const distro = product('SES 18 way video distro', { department: 'power', category: 'Power' })
const held = [absen, distro, vx4s, product('Novastar pro HD', filed), mx30, mx40, product('Novastar UHD Jnr', filed), reel]
const wired = [...held, cvt, fibre]

const planOf = (cols: number, rows: number, more: { count?: number; fibre?: boolean; backup?: boolean; stands?: 'hung' | 'ground'; list?: ScreenProduct[]; picks?: ScreenPicks; panel?: ScreenProduct } = {}) => {
  const panel = more.panel ?? absen
  return screenPlan({ panel, facts: panel.panel!, cols, rows, count: more.count ?? 1, stands: more.stands ?? 'hung', ...(more.fibre ? { fibre: true } : {}), ...(more.backup ? { backup: true } : {}) }, more.list ?? held, more.picks ?? {})
}
const wiringOf = (...of: Parameters<typeof planOf>) => screenWiring(planOf(...of).wires)
/** A screen's lines as "port/backup first>last panels", and its circuits as "way first>last panels". */
const linesOf = (w: ScreenWiring, screen = 0) => w.screens[screen]!.parts.flatMap((p) => p.lines.map((l) => `${l.port}${l.back ? `/${l.back}` : ''} ${l.panels[0]}>${l.panels.at(-1)} ${l.panels.length}`))
const circuitsOf = (w: ScreenWiring, screen = 0) => w.screens[screen]!.circuits.map((c) => `${c.way ? `${c.way.distro}.${c.way.way}` : `#${c.n}`} ${c.panels[0]}>${c.panels.at(-1)} ${c.panels.length}`)
const near = (a: PanelAt, b: PanelAt) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1

describe("the crew's wiring plan", () => {
  it(
    'lays exactly what the plan counted, over thousands of screens',
    () => {
      const sizes: [string, PanelFacts, number][] = [
        ['half', HALF, 160],
        // On a card NovaStar's MX range drives, twice as tall as wide.
        ['tall', { widthMm: 500, heightMm: 1000, pixelsW: 192, pixelsH: 384, card: 'CA50E' }, 320],
        ['v4st', v4st.panel!, 700],
        ['wide', { widthMm: 1000, heightMm: 500, pixelsW: 208, pixelsH: 104, card: 'A4s' }, 400],
      ]
      const processors = ['Novastar VX4S', 'Novastar MX40', 'Novastar UHD Jnr', 'Brompton Tessera SX40', 'Brompton Tessera T1', 'Colorlight X16', 'Mystery box processor'].map((n) => product(n, filed))
      const bad: string[] = []
      const seen = { screens: 0, split: 0, shared: 0, carriedOn: 0, boxed: 0, tidied: 0 }
      for (const [name, facts, powerW] of sizes) {
        const panel = product(`Panel ${name}`, { ...video, powerW, panel: facts })
        for (const processor of [...processors, null])
          for (const cols of [1, 2, 5, 8, 17, 40])
            for (const rows of [1, 3, 7, 14])
              for (const count of [1, 3])
                for (const [byFibre, backup] of [[false, false], [true, false], [false, true], [true, true]] as const) {
                  const plan = screenPlan({ panel, facts, cols, rows, count, stands: 'hung', fibre: byFibre, backup }, [panel, distro, reel, cvt, fibre, ...(processor ? processors : [])], processor ? { processor: processor.id } : {})
                  const w = plan.wires
                  const wiring = screenWiring(w, (cols + rows) % 2 ? 'top' : 'bottom')
                  const tag = `${name} ${processor?.name ?? 'to hire'} ${cols}×${rows} ×${count}${byFibre ? ' fibre' : ''}${backup ? ' backup' : ''}`
                  seen.screens++
                  const perLine = w.can?.line ?? PORT_PIXELS
                  const panelPixels = Math.max(facts.pixelsW!, w.can?.thin ?? 0) * facts.pixelsH!
                  const ports = w.can ? w.can.ports + (w.byFibre ? (w.can.byFibre ?? 0) : 0) : Infinity
                  const onePort = !!w.can && w.can.ports + (w.can.byFibre ?? 0) < 2
                  // One panel alone more than a line carries: no line is drawn, and that is all that isn't.
                  if (wiring.screens[0]!.parts.some((p) => !p.lines.length)) {
                    if (panelPixels <= perLine) bad.push(`${tag}: no lines though a panel fits one`)
                    continue
                  }
                  const row = plan.rows.find((r) => r.part === 'processor')!
                  if (w.can && row.chosen && wiring.units !== row.items[0]!.qty) bad.push(`${tag}: ${wiring.units} processors, the plan ${row.items[0]!.qty}`)
                  const used = new Map<number, Set<number>>()
                  for (const screen of wiring.screens) {
                    const lines = screen.parts.flatMap((p) => p.lines)
                    if (lines.length !== plan.lines) bad.push(`${tag}: ${lines.length} lines, the plan ${plan.lines}`)
                    if (screen.parts.length > 1) seen.split++
                    const lit = new Set<string>()
                    for (const p of screen.parts)
                      for (const l of p.lines) {
                        if (l.panels.length * panelPixels > perLine) bad.push(`${tag}: a line over what it carries`)
                        l.panels.forEach((at, i) => {
                          if (lit.has(at.join())) bad.push(`${tag}: a panel on two lines`)
                          lit.add(at.join())
                          if (at[0] < p.col || at[0] >= p.col + p.cols || at[1] < p.row || at[1] >= p.row + p.rows) bad.push(`${tag}: a panel outside its processor's part`)
                          if (i && !near(l.panels[i - 1]!, at)) bad.push(`${tag}: a line jumps a panel`)
                        })
                        const taken = used.get(p.unit) ?? new Set<number>()
                        for (const port of [l.port, ...(l.back ? [l.back] : [])]) {
                          if (taken.has(port)) bad.push(`${tag}: a port used twice`)
                          if (port > ports) bad.push(`${tag}: port ${port} of ${ports}`)
                          taken.add(port)
                        }
                        used.set(p.unit, taken)
                        if (!!l.back !== (w.backed && !onePort)) bad.push(`${tag}: its backup`)
                        if (!!l.box !== (w.byFibre || !!w.can?.box)) bad.push(`${tag}: its box`)
                        if (l.box) seen.boxed++
                      }
                    if (lit.size !== cols * rows) bad.push(`${tag}: ${lit.size} of ${cols * rows} panels on a line`)
                    const fed = new Set<string>()
                    for (const c of screen.circuits) {
                      if (c.watts > CIRCUIT_W) bad.push(`${tag}: a circuit over 16 A at four fifths`)
                      c.panels.forEach((at, i) => {
                        fed.add(at.join())
                        if (i && !near(c.panels[i - 1]!, at)) bad.push(`${tag}: a circuit jumps a panel`)
                      })
                    }
                    if (fed.size !== cols * rows) bad.push(`${tag}: ${fed.size} of ${cols * rows} panels on a circuit`)
                    // The fewest circuits, or whole columns where the distro on the quote has the ways for them.
                    const over = screen.circuits.length - plan.facts.circuits!
                    if (over !== wiring.circuitsOver || over < 0) bad.push(`${tag}: ${screen.circuits.length} circuits, the plan ${plan.facts.circuits}`)
                    if (over > 0 && (screen.circuits.some((c) => c.panels.length % rows) || screen.circuits.length * count > w.distro!.ways! * w.distro!.qty)) bad.push(`${tag}: more circuits than the fewest, and not for whole columns the distro has ways for`)
                    if (over > 0) seen.tidied++
                  }
                  if (w.can && used.size !== wiring.units) bad.push(`${tag}: ${used.size} processors carry a line, of ${wiring.units}`)
                  if (used.size < count && wiring.screens[0]!.parts.length === 1) seen.shared++
                  if (w.can?.runsOn) seen.carriedOn++
                }
      }
      expect(bad.slice(0, 10)).toEqual([])
      // Every kind of screen was among them.
      expect(seen.screens).toBe(6144)
      for (const kind of ['split', 'shared', 'carriedOn', 'boxed', 'tidied'] as const) expect(seen[kind], kind).toBeGreaterThan(100)
    },
    60_000
  )

  it('runs each line along its columns, from the end the screen is fed at', () => {
    // 4 by 2.5 metres on a VX4S: two lines of four columns. Hung, each starts at the top of its first column, on the
    // audience's left, comes down it, goes back up the next, and ends at the top of its fourth.
    const hung = wiringOf(8, 5)
    expect([hung.fed, hung.units, hung.mostOnLine]).toEqual(['top', 1, 20])
    expect(linesOf(hung)).toEqual(['1 0,0>3,0 20', '2 4,0>7,0 20'])
    expect(hung.screens[0]!.parts[0]!.lines[0]!.panels.slice(0, 7)).toEqual([[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [1, 3]])
    // Ground stacked, from the bottom: the cables come along the floor.
    const stacked = wiringOf(8, 5, { stands: 'ground' })
    expect([stacked.fed, linesOf(stacked)]).toEqual(['bottom', ['1 0,4>3,4 20', '2 4,4>7,4 20']])
    // Either can be turned to the other end.
    expect(linesOf(screenWiring(planOf(8, 5).wires, 'bottom'))).toEqual(linesOf(stacked))
    // With a backup a VX4S carries two lines, and 6.5 by 3 metres is two only as whole rows, three panels high: each runs
    // along its rows, out and back and out again.
    const rows = wiringOf(13, 6, { backup: true, picks: { processor: vx4s.id } })
    expect(linesOf(rows)).toEqual(['1/3 0,0>12,2 39', '2/4 0,3>12,5 39'])
    expect(rows.screens[0]!.parts[0]!.lines[0]!.panels.slice(11, 15)).toEqual([[11, 0], [12, 0], [12, 1], [11, 1]])
  })

  it('takes a backup back into the next ports after the lines, and by fibre into the same port of the second half', () => {
    // 8 by 3.5 metres with a backup is an MX30: lines on ports 1 to 4, their backups on 5 to 8.
    const backed = planOf(16, 7, { backup: true })
    expect(backed.wires.processor).toBe('Novastar MX30')
    expect(linesOf(screenWiring(backed.wires))).toEqual(['1/5 0,0>3,0 28', '2/6 4,0>7,0 28', '3/7 8,0>11,0 28', '4/8 12,0>15,0 28'])
    // By fibre the backups ride converters and fibres of their own, so they take the second half of its ten ports.
    const byFibre = screenWiring(planOf(16, 7, { backup: true, fibre: true, list: wired, picks: { processor: mx30.id } }).wires)
    expect(linesOf(byFibre)).toEqual(['1/6 0,0>3,0 28', '2/7 4,0>7,0 28', '3/8 8,0>11,0 28', '4/9 12,0>15,0 28'])
    expect(byFibre.screens[0]!.parts[0]!.lines.map((l) => [l.box, l.backBox])).toEqual([1, 2, 3, 4].map((out) => [{ n: 1, out }, { n: 1, out }]))
    // An MX40 by fibre has forty ports: the backups are on 21 and up, which leave by its other fibres.
    expect(linesOf(screenWiring(planOf(26, 10, { backup: true, fibre: true, list: wired, picks: { processor: mx40.id } }).wires)).slice(0, 2)).toEqual(['1/21 0,0>3,0 40', '2/22 4,0>7,0 40'])
  })

  it('says which converter a line leaves by fibre, and which of its outputs', () => {
    // 22 by 5 metres on an MX40 is 11 lines of four columns: ten on the first converter, the last on the second.
    const w = screenWiring(planOf(44, 10, { fibre: true, list: wired, picks: { processor: mx40.id } }).wires)
    const lines = w.screens[0]!.parts.flatMap((p) => p.lines)
    expect(lines.map((l) => `${l.port}:${l.box!.n}.${l.box!.out}`).join(' ')).toBe('1:1.1 2:1.2 3:1.3 4:1.4 5:1.5 6:1.6 7:1.7 8:1.8 9:1.9 10:1.10 11:2.1')
    // By cable there is no box to say.
    expect(wiringOf(8, 5).screens[0]!.parts[0]!.lines.map((l) => l.box)).toEqual([undefined, undefined])
  })

  it('splits a screen between processors as the plan does, each with ports of its own', () => {
    // 20 by 5 metres is more than a VX4S drives: three of them, side by side, 14, 13 and 13 columns.
    const plan = planOf(40, 10, { picks: { processor: vx4s.id } })
    const w = screenWiring(plan.wires)
    expect(plan.rows.find((r) => r.part === 'processor')!.items).toEqual([{ modelId: vx4s.id, qty: 3 }])
    expect(w.units).toBe(3)
    expect(w.screens[0]!.parts.map((p) => [p.unit, p.col, p.cols, p.lines.map((l) => l.port)])).toEqual([
      [1, 0, 14, [1, 2, 3, 4]],
      [2, 14, 13, [1, 2, 3, 4]],
      [3, 27, 13, [1, 2, 3, 4]],
    ])
    // Each part's columns are cut in two, so the lower lines start half way down.
    expect(linesOf(w).slice(0, 4)).toEqual(['1 0,0>6,4 35', '2 7,0>13,4 35', '3 0,5>6,9 35', '4 7,5>13,9 35'])
  })

  it('numbers the ports on from one screen to the next where one processor drives several', () => {
    const w = wiringOf(4, 4, { count: 3, picks: { processor: vx4s.id } })
    expect(w.units).toBe(1)
    expect([0, 1, 2].map((i) => linesOf(w, i))).toEqual([['1 0,0>3,0 16'], ['2 0,0>3,0 16'], ['3 0,0>3,0 16']])
    expect([0, 1, 2].map((i) => circuitsOf(w, i))).toEqual([['1.1 0,0>3,0 16'], ['1.2 0,0>3,0 16'], ['1.3 0,0>3,0 16']])
  })

  it("says which of its maker's boxes a hired processor's line leaves by", () => {
    // The hired V4ST screen, 26 metres by 10, with a backup on every line: one SQ200, 26 lines and 26 backups on six XD boxes.
    const plan = planOf(26, 10, { panel: v4st, backup: true, list: [v4st, distro, reel] })
    const w = screenWiring(plan.wires)
    const lines = w.screens[0]!.parts[0]!.lines
    expect([plan.wires.processor, w.units, lines.length]).toEqual(['Brompton Tessera SQ200', 1, 26])
    expect([lines[0]!.port, lines[0]!.back, lines[0]!.box, lines[0]!.backBox]).toEqual([1, 27, { n: 1, out: 1 }, { n: 3, out: 7 }])
    expect([lines[25]!.port, lines[25]!.back, lines[25]!.box, lines[25]!.backBox]).toEqual([26, 52, { n: 3, out: 6 }, { n: 6, out: 2 }])
  })

  it('feeds power in whole columns where the distro has the ways, and else in the fewest circuits', () => {
    // 4 by 2.5 metres of 160 W panels: 18 to a circuit is three whole columns, and three circuits is the fewest too.
    expect([wiringOf(8, 5).circuitsOver, circuitsOf(wiringOf(8, 5))]).toEqual([0, ['1.1 0,0>2,4 15', '1.2 3,0>5,4 15', '1.3 6,0>7,0 10']])
    // 8 by 3.5 metres is 7 circuits at the fewest, which would split columns: 8 of two columns each, and the distro has 18 ways.
    const tidy = wiringOf(16, 7)
    expect([tidy.circuitsOver, tidy.mostOnCircuit, circuitsOf(tidy).slice(0, 2), circuitsOf(tidy).at(-1)]).toEqual([1, 14, ['1.1 0,0>1,0 14', '1.2 2,0>3,0 14'], '1.8 14,0>15,0 14'])
    // 13 by 5 metres would take 26 ways in whole columns and the distro on the quote has 18: the fewest, 15, each carrying on.
    const fewest = wiringOf(26, 10, { picks: { processor: mx40.id } })
    expect([fewest.circuitsOver, fewest.screens[0]!.circuits.length, circuitsOf(fewest).slice(0, 2)]).toEqual([0, 15, ['1.1 0,0>1,2 18', '1.2 1,1>3,4 18']])
    // The ways run on from one distro to the next, and from one screen to the next.
    const two = wiringOf(40, 10, { picks: { processor: vx4s.id } })
    expect(planOf(40, 10, { picks: { processor: vx4s.id } }).wires.distro).toEqual({ name: 'SES 18 way video distro', qty: 2, ways: 18 })
    expect(circuitsOf(two).slice(17, 19).map((c) => c.split(' ')[0])).toEqual(['1.18', '2.1'])
    // A distro whose name doesn't say its ways gives each circuit a number alone; none on the list, the same.
    const unsaid = [absen, product('Video distro', { department: 'power', category: 'Power' }), vx4s, reel]
    expect(circuitsOf(wiringOf(8, 5, { list: unsaid })).map((c) => c.split(' ')[0])).toEqual(['#1', '#2', '#3'])
    // A panel with no power on its product has no circuit drawn.
    expect(wiringOf(8, 5, { panel: { ...absen, powerW: null } }).screens[0]!.circuits).toEqual([])
  })

  it("never gives a backup to a processor with one port, and doesn't suggest hiring one for it", () => {
    // Two metres square of V4ST is one line. A Tessera T1 drives it, and has one port: no second one for a backup.
    const none = [v4st, distro, reel]
    expect(planOf(2, 2, { panel: v4st, list: none }).rows.find((r) => r.part === 'processor')!.hire?.[0]?.name).toBe('Brompton Tessera T1')
    expect(planOf(2, 2, { panel: v4st, list: none, backup: true }).rows.find((r) => r.part === 'processor')!.hire?.[0]?.name).toBe('Brompton Tessera S4')
    // One in the stock list comes after any that can, and where it's the one chosen its row says so and no backup is drawn.
    const t1 = product('Brompton Tessera T1', { ...filed, dryHire: true })
    const s4 = product('Brompton Tessera S4', { ...filed, dryHire: true })
    expect(planOf(2, 2, { panel: v4st, list: [...none, t1, s4], backup: true }).rows.find((r) => r.part === 'processor')!.chosen).toBe(s4.id)
    const chosen = planOf(2, 2, { panel: v4st, list: [...none, t1, s4], backup: true, picks: { processor: t1.id } })
    expect(chosen.rows.find((r) => r.part === 'processor')!.check).toContain("It has one port, so it can't take a backup on its data line: choose one with a second port.")
    expect(linesOf(screenWiring(chosen.wires))).toEqual(['1 0,0>1,0 4'])
  })

  describe('from a screen kept on a quote', () => {
    const line = (l: Partial<WiringLine> & { id: string }): WiringLine => ({ what: l.id, qty: 1, modelId: null, ...l })
    const screen = { panel: absen.id, cols: 16, rows: 7, stands: 'hung' as const }
    const head = line({ id: 'screen', what: 'LED screen 8 m × 3.5 m, hung', screen: { ...screen, backup: true } })
    const under = (...products: ScreenProduct[]) => products.map((m, i) => line({ id: `u${i}`, modelId: m.id, under: 'screen' }))

    it('reads each part off the lines under it', () => {
      // The processor on the quote is the one the lines are numbered on, though the plan left alone would send another.
      const kept = keptPlan(screen, 1, new Set([mx40.id, reel.id, distro.id]), wired)!
      expect([kept.plan.wires.processor, kept.plan.wires.byFibre, kept.plan.wires.backed, kept.off]).toEqual(['Novastar MX40', false, false, ['fibre', 'backup']])
      expect(planOf(16, 7, { list: wired }).wires.processor).toBe('Novastar VX4S')
      // Fibre is told by the converter under it, a backup by the answer kept on the screen's own line.
      const fibred = keptPlan({ ...screen, backup: true }, 1, new Set([mx40.id, cvt.id, fibre.id, reel.id, distro.id]), wired)!
      expect([fibred.plan.wires.byFibre, fibred.plan.wires.converter, fibred.plan.wires.backed, fibred.off]).toEqual([true, 'Novastar CVT Pro', true, []])
      // How many is the line's own count, and a panel gone from the stock list is no plan at all.
      expect(keptPlan(screen, 3, new Set([vx4s.id]), held)!.plan.wires.count).toBe(3)
      expect(keptPlan({ ...screen, panel: 'gone' }, 1, new Set(), held)).toBeNull()
      expect(keptPlan(screen, 1, new Set(), [{ ...absen, panel: null }, ...held.slice(1)])).toBeNull()
    })

    it('finds every screen on a quote, with what is under each', () => {
      const lines = [line({ id: 'desk', modelId: 'desk' }), head, ...under(mx30, reel, distro), line({ id: 'other', what: 'LED screen 2 m × 2 m, ground stacked', qty: 2, screen: { panel: absen.id, cols: 4, rows: 4, stands: 'ground' } }), line({ id: 'x', modelId: vx4s.id, under: 'other' })]
      expect(screensOn(lines).map((s) => [s.head.id, [...s.had]])).toEqual([['screen', [mx30.id, reel.id, distro.id]], ['other', [vx4s.id]]])
      expect(quoteWiring(lines, held).map((s) => [s.id, s.title, s.fed, s.screens.map((x) => x.name)])).toEqual([
        ['screen', 'LED screen 8 m × 3.5 m, hung', 'top', [null]],
        ['other', 'LED screen 2 m × 2 m, ground stacked', 'bottom', ['Screen 1 of 2', 'Screen 2 of 2']],
      ])
      // Turned, each is fed from the other end than it's taken to be.
      expect(quoteWiring(lines, held, true).map((s) => [s.fed, s.notes[1]])).toEqual([
        ['bottom', 'Every line and circuit starts at the bottom.'],
        ['top', 'Every line and circuit starts at the top.'],
      ])
      // The quote that counts is the invoiced one, else the newest sent, else the newest draft.
      const q = (status: string, invoicedOn: string | null = null) => ({ status, invoicedOn })
      expect(quoteToWire([q('draft'), q('sent'), q('accepted', '2026-11-01')])).toEqual(q('accepted', '2026-11-01'))
      expect(quoteToWire([q('draft'), q('sent'), q('declined')])).toEqual(q('sent'))
      expect(quoteToWire([q('draft')])).toEqual(q('draft'))
      expect(quoteToWire([])).toBeUndefined()
    })

    it('says it in words that match the drawing', () => {
      const sheet = wiringSheet(head as Parameters<typeof wiringSheet>[0], new Set([mx30.id, reel.id, distro.id]), held)
      expect(sheet.facts).toEqual([
        '16 panels across by 7 down of Absen NT 3.9: 112 panels.',
        '4 data lines from 1 × Novastar MX30, each with a backup. No line has more than 28 panels.',
        '8 power circuits of 16 A, each whole columns, from 1 × SES 18 way video distro. None feeds more than 14 panels. That is 1 more than the fewest, so that no column is split between two.',
      ])
      expect(sheet.warns).toEqual([])
      const { data, power } = sheet.screens[0]!
      expect(data!.groups).toEqual([
        {
          title: null,
          runs: [
            { label: 'Port 1', says: '28 panels: column 1, row 1 to column 4, row 1', also: ['Backup into port 5'] },
            { label: 'Port 2', says: '28 panels: column 5, row 1 to column 8, row 1', also: ['Backup into port 6'] },
            { label: 'Port 3', says: '28 panels: column 9, row 1 to column 12, row 1', also: ['Backup into port 7'] },
            { label: 'Port 4', says: '28 panels: column 13, row 1 to column 16, row 1', also: ['Backup into port 8'] },
          ],
        },
      ])
      expect(data!.figure.key).toBe("From behind: column 1, the audience's left, is on the right. A ring is a line's first panel, with its port. A square is its last, with the port its backup goes back into.")
      expect(power!.groups[0]!.runs[0]).toEqual({ label: 'Way 1', says: '14 panels, 2,240 W at most: column 1, row 1 to column 2, row 1', also: [] })
      expect(power!.figure.key).toBe("From behind: column 1, the audience's left, is on the right. A ring is a circuit's first panel, with its way on the distro. An arrowhead is its last.")
      expect(sheet.notes).toEqual([
        "It's drawn from behind, as you stand to cable it: the audience's left is on your right. Columns are counted from the audience's left, rows from the top.",
        "Every line and circuit starts at the top, where a hung screen's cables come down.",
        "The ports are a suggestion, taken in order with none left idle: cable it this way and lay the processor's screen out to match, or cable it to the layout the processor already has.",
        "A backup runs from a line's last panel back into a second port, which takes over if the first feed fails.",
        'The lines are counted for 60 Hz in 8-bit colour: a faster frame rate or a deeper colour may be more than they carry.',
        'A circuit is 16 A loaded to four fifths: 2,944 W at most.',
        "It's a first pass to cable from: the links between panels and the mains cables aren't counted, and it is not an electrical check.",
      ])
      // Drawn from behind: the first column, the audience's left, is at the right, and every mark is on its panel.
      const svg = data!.figure.svg
      expect(svg).toContain('viewBox="0 0 692 308"')
      expect(svg).toContain('<text class="wire-axis" x="646" y="15">1</text>')
      expect(svg).toContain('<text class="wire-axis" x="46" y="15">16</text>')
      expect(svg.match(/<g class="wire-run/g)).toHaveLength(4)
      // Port 1 starts on column 1's top panel, and its backup goes back into port 5 from column 4's.
      expect(svg).toContain('<circle cx="646" cy="42" r="10.5"/><text class="wire-mark" x="646" y="42">1</text>')
      expect(svg).toContain('<text class="wire-mark" x="526" y="42">5</text>')
      expect(svg.match(/<polygon/g)).toBeNull()
      expect(power!.figure.svg.match(/<polygon/g)).toHaveLength(8)
      // On a screen it's never drawn smaller than it is, so its numbers keep their size; and an upright page takes it whole.
      expect(svg).toContain('width="692" height="308" style="min-width:692px"')
      expect([sheet.wide, wiringPaper([sheet])]).toEqual([692, 'A4'])
      // The rows are numbered down both sides, so they read from whichever end is in view.
      expect(svg).toContain('<text class="wire-axis" x="13" y="46">1</text><text class="wire-axis" x="679" y="46">1</text>')
    })

    it('says a line by fibre, a screen split between processors, and several distros', () => {
      const byFibre = wiringSheet(line({ id: 's', screen: { ...screen, backup: true } }) as Parameters<typeof wiringSheet>[0], new Set([mx30.id, cvt.id, fibre.id, reel.id, distro.id]), wired)
      expect(byFibre.facts[1]).toBe('4 data lines from 1 × Novastar MX30, by fibre through Novastar CVT Pro, each with a backup. No line has more than 28 panels.')
      expect(byFibre.screens[0]!.data!.groups[0]!.runs[0]!.also).toEqual(['Converter 1, output 1', 'Backup into port 6, backup converter 1, output 1'])
      expect(byFibre.notes).toContain("Wipe each fibre's end with alcohol before it goes in, and plug it no more often than the job needs: NovaStar rates an optical module for 200 plug-ins.")
      const split = wiringSheet(line({ id: 's', screen: { panel: absen.id, cols: 40, rows: 10, stands: 'ground' } }) as Parameters<typeof wiringSheet>[0], new Set([vx4s.id, distro.id]), held)
      expect(split.screens[0]!.data!.groups.map((g) => g.title)).toEqual(['Processor 1 of 3: columns 1 to 14', 'Processor 2 of 3: columns 15 to 27', 'Processor 3 of 3: columns 28 to 40'])
      expect(split.screens[0]!.data!.figure.key).toBe("From behind: column 1, the audience's left, is on the right. A ring is a line's first panel, with its port. An arrowhead is its last. A heavy outline is what one processor drives.")
      expect(split.screens[0]!.data!.figure.svg.match(/class="wire-part"/g)).toHaveLength(3)
      expect(split.screens[0]!.power!.groups[0]!.runs[18]!.label).toBe('Distro 2, way 1')
      // A mark of more than two figures is drawn out along its row, its text the size of every other.
      const ways = split.screens[0]!.power!.figure.svg
      expect(ways).toContain('width="27" height="21" rx="10.5"/><text class="wire-mark"')
      expect(ways).toContain('>2.1</text>')
      // 40 panels across is wider than an upright page takes at its own size, so the page is turned.
      expect([split.wide, wiringPaper([{ wide: 692 }, split])]).toEqual([1652, 'A4 landscape'])
      expect(split.notes[1]).toBe("Every line and circuit starts at the bottom, where a ground-stacked screen's cables come along the floor.")
      const boxed = wiringSheet(line({ id: 's', screen: { panel: v4st.id, cols: 26, rows: 10, stands: 'hung', backup: true } }) as Parameters<typeof wiringSheet>[0], new Set(), [v4st, distro, reel])
      expect(boxed.screens[0]!.data!.groups[0]!.runs[0]!.also).toEqual(['XD box 1, output 1', 'Backup into port 27, XD box 3, output 7'])
    })

    it("says what it can't draw, and why", () => {
      const sheetOf = (s: object, had: string[], list: ScreenProduct[]) => wiringSheet(line({ id: 's', screen: { ...screen, ...s } }) as Parameters<typeof wiringSheet>[0], new Set(had), list)
      // No pixels on the panel: no data lines. No power: no circuits. The rest is still drawn.
      const blank = sheetOf({}, [vx4s.id, distro.id], [{ ...absen, powerW: null, panel: { ...HALF, pixelsW: null, pixelsH: null } }, ...held.slice(1)])
      expect(blank.warns).toEqual(["The panel's pixels aren't on its product, so its data lines can't be drawn. Add them on the quote, in the screen builder.", "The panel's power isn't on its product, so its circuits can't be drawn."])
      expect([blank.screens[0]!.data, blank.screens[0]!.power, blank.facts]).toEqual([null, null, ['16 panels across by 7 down of Absen NT 3.9: 112 panels.']])
      // The quote has neither a processor nor a distro for the screen: the ports are as the plan's own choice would carry them.
      const bare = sheetOf({}, [], held)
      expect(bare.warns).toEqual(['The quote has no processor for this screen. The ports are as 1 × Novastar VX4S would carry them.', 'The quote has no power distro for this screen, so each circuit is numbered and not given a way.'])
      expect(bare.screens[0]!.power!.groups[0]!.runs[0]!.label).toBe('Circuit 1')
      // A processor the builder has no figures for.
      const mystery = product('Mystery box processor', filed)
      expect(sheetOf({}, [mystery.id, distro.id], [absen, distro, mystery, reel]).warns).toEqual(["Mystery box processor isn't a processor with figures known here, so the lines are laid at 650,000 pixels each and numbered in turn. Check them against the processor."])
      // Its panel is gone from the stock list.
      expect(sheetOf({ panel: 'gone' }, [], held)).toMatchObject({ screens: [], warns: ["Its panel isn't in the stock list with a size any more, so its wiring can't be drawn. Open the screen on the quote and choose its panel again."] })
      // A screen far past any that is hired, as a slip on the quote makes: said, and not worked out. Up to the most, it is drawn.
      expect(MOST_WIRED_PANELS).toBe(10_000)
      expect(sheetOf({ cols: 400, rows: 26 }, [vx4s.id, distro.id], held)).toMatchObject({ screens: [], facts: [], wide: 0, warns: ["At 10,400 panels this is more than a wiring plan is drawn for, which is 10,000. Check the screen's size on the quote."] })
      expect(wiringSheet(line({ id: 's', qty: 90, screen }) as Parameters<typeof wiringSheet>[0], new Set([vx4s.id]), held).warns[0]).toBe("At 10,080 panels this is more than a wiring plan is drawn for, which is 10,000. Check the screen's size on the quote.")
      expect(sheetOf({ cols: 100, rows: 100 }, [mx40.id, distro.id], held).screens).toHaveLength(1)
      // A name with a mark in it is drawn as text.
      const odd = { ...absen, name: 'Absen <b>"NT"</b> & co' }
      expect(sheetOf({}, [vx4s.id], [odd, ...held.slice(1)]).facts[0]).toBe('16 panels across by 7 down of Absen <b>"NT"</b> & co: 112 panels.')
    })
  })
})
