import { describe, expect, it } from 'vitest'
import { quoteToWire, type PanelFacts } from '../src/index.ts'
import { CIRCUIT_W, keptPlan, PORT_PIXELS, screenPlan, screenWiring, type CabledFrom, type PanelAt, type ScreenPicks, type ScreenProduct, type ScreenWiring, type WiringAsk } from '../src/led-screen.ts'
import { CABLED_FROM, CABLED_LABEL, cabledFrom, cabledMark, cablingWith, MOST_WIRED_PANELS, officeCabling, officeHasWay, opensOn, quoteWiring, screensOn, wiringPaper, wiringSheet, type WiringLine } from '../src/led-wiring.ts'

/**
 * The crew's wiring plan (ADR 0212): every data line and power circuit of a screen laid out by the figures that counted
 * it, and the same said in words and drawn from behind. Each is cabled one of five ways (ADR 0214): from an edge of the
 * screen, or in the fewest. Against a stock list named as a hire company's is.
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
// The same panel where the most one draws is 147 W: 20 to a circuit, which is how many a crew puts on one.
const lean = product('Absen PL 3.9', { ...video, weightKg: 7.5, powerW: 147, panel: HALF })
// ROE's V4ST as its brochure gives it, on Brompton cards: a metre square, 700 W.
const v4st = product('ROE Vanish V4ST', { ...video, dryHire: true, weightKg: 27.5, powerW: 700, panel: { widthMm: 1000, heightMm: 1000, pixelsW: 216, pixelsH: 216, card: 'Brompton' } })
const [vx4s, mx30, mx40] = ['Novastar VX4S', 'Novastar MX30', 'Novastar MX40'].map((name) => product(name, filed)) as [ScreenProduct, ScreenProduct, ScreenProduct]
const reel = product('Cat 5 reel', { department: 'other', category: 'Cables', lengthM: 100 })
const cvt = product('Novastar CVT Pro', { department: 'video', category: '' })
const fibre = product('Single Mode Fibre', { ...video, lengthM: 100 })
const distro = product('SES 18 way video distro', { department: 'power', category: 'Power' })
const held = [absen, lean, distro, vx4s, product('Novastar pro HD', filed), mx30, mx40, product('Novastar UHD Jnr', filed), reel]
const wired = [...held, cvt, fibre]

const planOf = (cols: number, rows: number, more: { count?: number; fibre?: boolean; backup?: boolean; stands?: 'hung' | 'ground'; list?: ScreenProduct[]; picks?: ScreenPicks; panel?: ScreenProduct } = {}) => {
  const panel = more.panel ?? absen
  return screenPlan({ panel, facts: panel.panel!, cols, rows, count: more.count ?? 1, stands: more.stands ?? 'hung', ...(more.fibre ? { fibre: true } : {}), ...(more.backup ? { backup: true } : {}) }, more.list ?? held, more.picks ?? {})
}
const wiringOf = (...of: Parameters<typeof planOf>) => screenWiring(planOf(...of).wires)
const EDGES = ['top', 'bottom', 'left', 'right'] as const
/** A screen's lines as "port/backup first>last panels", and its circuits as "way first>last panels". */
const linesOf = (w: ScreenWiring, screen = 0) => w.screens[screen]!.parts.flatMap((p) => p.lines.map((l) => `${l.port}${l.back ? `/${l.back}` : ''} ${l.panels[0]}>${l.panels.at(-1)} ${l.panels.length}`))
const circuitsOf = (w: ScreenWiring, screen = 0) => w.screens[screen]!.circuits.map((c) => `${c.way ? `${c.way.distro}.${c.way.way}` : `#${c.n}`} ${c.panels[0]}>${c.panels.at(-1)} ${c.panels.length}`)
const near = (a: PanelAt, b: PanelAt) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1

describe("the crew's wiring plan", () => {
  it(
    'lays every panel on one line and one circuit, each of the five ways, over thousands of screens',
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
      const seen = { screens: 0, split: 0, shared: 0, carriedOn: 0, boxed: 0, tidied: 0, fromSide: 0, cant: 0, fewer: 0, more: 0, inRows: 0, short: 0, offEdge: 0 }
      // Each screen is asked a way for its lines and a way for its circuits, or none, in an order that mixes them all.
      const WAYS: (CabledFrom | undefined)[] = [undefined, ...CABLED_FROM]
      let turn = 7
      const next = () => WAYS[(turn = (turn * 1103515245 + 12345) % 2147483648) % WAYS.length]
      for (const [name, facts, powerW] of sizes) {
        const panel = product(`Panel ${name}`, { ...video, powerW, panel: facts })
        for (const processor of [...processors, null])
          for (const cols of [1, 2, 5, 8, 17, 40])
            for (const rows of [1, 3, 7, 14])
              for (const count of [1, 3])
                for (const [byFibre, backup] of [[false, false], [true, false], [false, true], [true, true]] as const) {
                  const plan = screenPlan({ panel, facts, cols, rows, count, stands: 'hung', fibre: byFibre, backup }, [panel, distro, reel, cvt, fibre, ...(processor ? processors : [])], processor ? { processor: processor.id } : {})
                  const w = plan.wires
                  const ask: WiringAsk = { data: next(), power: next() }
                  const wiring = screenWiring(w, ask)
                  const tag = `${name} ${processor?.name ?? 'to hire'} ${cols}×${rows} ×${count}${byFibre ? ' fibre' : ''}${backup ? ' backup' : ''}, data ${ask.data ?? 'as it comes'}, power ${ask.power ?? 'as it comes'}`
                  seen.screens++
                  const perLine = w.can?.line ?? PORT_PIXELS
                  const panelPixels = Math.max(facts.pixelsW!, w.can?.thin ?? 0) * facts.pixelsH!
                  const ports = w.can ? w.can.ports + (w.byFibre ? (w.can.byFibre ?? 0) : 0) : Infinity
                  const onePort = !!w.can && w.can.ports + (w.can.byFibre ?? 0) < 2
                  const onEdge = ([c, r]: PanelAt) => c === 0 || c === cols - 1 || r === 0 || r === rows - 1
                  /** Said of some runs cabled a way, worked out apart from the plan: those with an end off the edge, and those that start further in than the edge they're cabled from. */
                  const edges = (runs: PanelAt[][], from: CabledFrom) => ({
                    off: runs.filter((run) => !onEdge(run[0]!) || !onEdge(run.at(-1)!)).length,
                    startsIn: runs.filter((run) => {
                      const [c, r] = run[0]!
                      return from === 'top' ? r !== 0 : from === 'bottom' ? r !== rows - 1 : from === 'right' ? c !== 0 : from === 'left' ? c !== cols - 1 : false
                    }).length,
                  })
                  /** The corner of a block that a run from an edge starts at: its first column, the audience's left, or from the left as it's drawn its last. */
                  const corner = (from: CabledFrom, b: { col: number; row: number; cols: number; rows: number }) => [from === 'left' ? b.col + b.cols - 1 : b.col, from === 'bottom' ? b.row + b.rows - 1 : b.row].join()

                  // The power circuits, which are drawn whether or not a line is.
                  const pw = wiring.power!
                  const perCircuit = Math.floor(CIRCUIT_W / powerW)
                  const room = w.distro?.ways ? w.distro.ways * w.distro.qty : Infinity
                  if (pw.from !== (ask.power ?? pw.suggested)) bad.push(`${tag}: its circuits are cabled ${pw.from}`)
                  if (pw.counted !== plan.facts.circuits || wiring.circuitsOver !== pw.runs - pw.counted || wiring.circuitsOver < 0) bad.push(`${tag}: ${pw.runs} circuits, the plan ${plan.facts.circuits}`)
                  if (wiring.waysShort !== Math.max(0, pw.runs * count - room)) bad.push(`${tag}: ${wiring.waysShort} ways short`)
                  // In the fewest it is the fewest. The plan's own way is that, or whole columns or rows the distro has the ways for.
                  if (pw.from === 'fewest' && wiring.circuitsOver) bad.push(`${tag}: more circuits than the fewest, in the fewest`)
                  if (!ask.power && wiring.circuitsOver && (!pw.whole || wiring.waysShort)) bad.push(`${tag}: more circuits than the fewest, and not for whole columns or rows the distro has ways for`)
                  if (!ask.power && pw.from !== 'fewest' && (pw.off || pw.startsIn)) bad.push(`${tag}: the plan takes circuits ${pw.from} that leave the edge`)
                  for (const screen of wiring.screens) {
                    const circuits = screen.circuits.map((c) => c.panels)
                    if (circuits.length !== pw.runs) bad.push(`${tag}: ${circuits.length} circuits drawn, ${pw.runs} said`)
                    const fed = new Set<string>()
                    for (const c of screen.circuits) {
                      if (c.watts > CIRCUIT_W) bad.push(`${tag}: a circuit over 16 A at four fifths`)
                      if (!!c.way !== (Number.isFinite(room) && !wiring.waysShort)) bad.push(`${tag}: a circuit's way`)
                      if (c.way && (c.way.distro > w.distro!.qty || c.way.way > w.distro!.ways!)) bad.push(`${tag}: way ${c.way.distro}.${c.way.way}`)
                      c.panels.forEach((at, i) => {
                        if (fed.has(at.join())) bad.push(`${tag}: a panel on two circuits`)
                        fed.add(at.join())
                        if (i && !near(c.panels[i - 1]!, at)) bad.push(`${tag}: a circuit jumps a panel`)
                      })
                    }
                    if (fed.size !== cols * rows) bad.push(`${tag}: ${fed.size} of ${cols * rows} panels on a circuit`)
                    const said = edges(circuits, pw.from)
                    if (said.off !== pw.off || said.startsIn !== pw.startsIn) bad.push(`${tag}: ${pw.off} circuits off the edge and ${pw.startsIn} starting further in, where it is ${said.off} and ${said.startsIn}`)
                    if (pw.from !== 'fewest') {
                      const upright = pw.from === 'top' || pw.from === 'bottom'
                      if (circuits[0]![0]!.join() !== corner(pw.from, { col: 0, row: 0, cols, rows })) bad.push(`${tag}: the first circuit starts at ${circuits[0]![0]}`)
                      // Whole columns from the top or the bottom, whole rows from a side; and where one of those is more than
                      // a circuit feeds, no circuit leaves the one it starts in.
                      if ((upright ? rows : cols) <= perCircuit ? pw.whole !== (upright ? 'columns' : 'rows') : circuits.some((c) => new Set(c.map((at) => at[upright ? 0 : 1])).size > 1)) bad.push(`${tag}: circuits ${pw.from} that aren't whole ${upright ? 'columns' : 'rows'}`)
                    }
                  }
                  if (wiring.circuitsOver) seen.tidied++
                  if (wiring.waysShort) seen.short++
                  if (!ask.power && (pw.from === 'left' || pw.from === 'right')) seen.inRows++

                  // One panel alone more than a line carries: no line is drawn, and that is all that isn't.
                  if (wiring.screens[0]!.parts.some((p) => !p.lines.length)) {
                    if (panelPixels <= perLine) bad.push(`${tag}: no lines though a panel fits one`)
                    if (wiring.data) bad.push(`${tag}: says how lines are cabled that aren't drawn`)
                    continue
                  }
                  const d = wiring.data!
                  const quoted = plan.lines!
                  const row = plan.rows.find((r) => r.part === 'processor')!
                  if (w.can && row.chosen && wiring.units !== row.items[0]!.qty) bad.push(`${tag}: ${wiring.units} processors, the plan ${row.items[0]!.qty}`)
                  // Drawn the way asked, or the plan's own: and a way a processor hasn't the ports for is from a side, and said.
                  if (d.from !== (d.cant ? d.suggested : (ask.data ?? d.suggested))) bad.push(`${tag}: its lines are cabled ${d.from}`)
                  if (d.cant && (d.cant.from !== ask.data || (ask.data !== 'left' && ask.data !== 'right') || d.cant.runs <= ports / (backup && !onePort ? 2 : 1) / count)) bad.push(`${tag}: can't be cabled ${d.cant.from} in ${d.cant.runs}`)
                  if (d.counted !== quoted) bad.push(`${tag}: counted ${d.counted} lines, the plan ${quoted}`)
                  // From the top or the bottom the lines are the ones the quote counted. The plan's own way, and the fewest, are never more.
                  if ((d.from === 'top' || d.from === 'bottom') && d.runs !== quoted) bad.push(`${tag}: ${d.runs} lines ${d.from}, the plan ${quoted}`)
                  if ((d.from === d.suggested || d.from === 'fewest') && d.runs > quoted) bad.push(`${tag}: ${d.runs} lines ${d.from}, more than the plan's ${quoted}`)
                  // The plan takes a side only where every line then starts at it and ends on an edge.
                  if (d.suggested !== 'top' && (d.suggested !== 'right' || (d.from === 'right' && (d.off || d.startsIn)))) bad.push(`${tag}: the plan takes lines ${d.suggested}`)
                  if (d.suggested === 'right') seen.fromSide++
                  if (d.cant) seen.cant++
                  if (d.runs < quoted) seen.fewer++
                  if (d.runs > quoted) seen.more++
                  if (d.off) seen.offEdge++
                  const used = new Map<number, Set<number>>()
                  for (const screen of wiring.screens) {
                    const lines = screen.parts.flatMap((p) => p.lines)
                    if (lines.length !== d.runs) bad.push(`${tag}: ${lines.length} lines drawn, ${d.runs} said`)
                    if (screen.parts.length > 1) seen.split++
                    const lit = new Set<string>()
                    for (const p of screen.parts) {
                      // From an edge, a processor's first line starts in that corner of what it drives.
                      if (d.from !== 'fewest' && p.lines[0]!.panels[0]!.join() !== corner(d.from, p)) bad.push(`${tag}: a first line starts at ${p.lines[0]!.panels[0]}`)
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
                    }
                    if (lit.size !== cols * rows) bad.push(`${tag}: ${lit.size} of ${cols * rows} panels on a line`)
                    const said = edges(lines.map((l) => l.panels), d.from)
                    if (said.off !== d.off || said.startsIn !== d.startsIn) bad.push(`${tag}: ${d.off} lines off the edge and ${d.startsIn} starting further in, where it is ${said.off} and ${said.startsIn}`)
                  }
                  if (w.can && used.size !== wiring.units) bad.push(`${tag}: ${used.size} processors carry a line, of ${wiring.units}`)
                  if (used.size < count && wiring.screens[0]!.parts.length === 1) seen.shared++
                  if (w.can?.runsOn) seen.carriedOn++
                }
      }
      expect(bad.slice(0, 10)).toEqual([])
      // Every kind of screen was among them.
      expect(seen.screens).toBe(6144)
      for (const kind of ['split', 'shared', 'carriedOn', 'boxed', 'tidied', 'fromSide', 'fewer', 'more', 'inRows', 'short', 'offEdge'] as const) expect(seen[kind], kind).toBeGreaterThan(100)
      // A side its processor hasn't the ports for is rare, and there.
      expect(seen.cant).toBeGreaterThan(10)
    },
    60_000
  )

  it('runs each line along its columns, from the end the screen is fed at', () => {
    // 4 by 2.5 metres on a VX4S: two lines of four columns. Hung, each starts at the top of its first column, on the
    // audience's left, comes down it, goes back up the next, and ends at the top of its fourth.
    const hung = wiringOf(8, 5)
    expect([hung.data!.from, hung.units, hung.mostOnLine]).toEqual(['top', 1, 20])
    expect(linesOf(hung)).toEqual(['1 0,0>3,0 20', '2 4,0>7,0 20'])
    expect(hung.screens[0]!.parts[0]!.lines[0]!.panels.slice(0, 7)).toEqual([[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [1, 3]])
    // Ground stacked, from the bottom: the cables come along the floor.
    const stacked = wiringOf(8, 5, { stands: 'ground' })
    expect([stacked.data!.from, linesOf(stacked)]).toEqual(['bottom', ['1 0,4>3,4 20', '2 4,4>7,4 20']])
    // Either can be cabled from the other end.
    expect(linesOf(screenWiring(planOf(8, 5).wires, { data: 'bottom' }))).toEqual(linesOf(stacked))
    // With a backup a VX4S carries two lines, and 6.5 by 3 metres is two only as whole rows, three panels high: each runs
    // along its rows, out and back and out again. Whole rows start down the side, so the plan takes it as cabled from there.
    const rows = wiringOf(13, 6, { backup: true, picks: { processor: vx4s.id } })
    expect(linesOf(rows)).toEqual(['1/3 0,0>12,2 39', '2/4 0,3>12,5 39'])
    expect(rows.screens[0]!.parts[0]!.lines[0]!.panels.slice(11, 15)).toEqual([[11, 0], [12, 0], [12, 1], [11, 1]])
    expect(rows.data).toEqual({ from: 'right', suggested: 'right', runs: 2, counted: 2, whole: 'rows', off: 0, startsIn: 0 })
  })

  it('cables the data lines from any edge of the screen, or in the fewest', () => {
    // 10 by 6 metres on an MX40. From the top or the bottom it is as the builder counted it: seven lines of three columns.
    const wires = planOf(20, 12, { picks: { processor: mx40.id } }).wires
    const from = (data: CabledFrom) => screenWiring(wires, { data })
    expect(from('top').data).toEqual({ from: 'top', suggested: 'top', runs: 7, counted: 7, whole: 'columns', off: 0, startsIn: 0 })
    expect([linesOf(from('top')), linesOf(from('top')).at(-1)]).toEqual([linesOf(screenWiring(wires)), '7 18,0>19,0 24'])
    expect(linesOf(from('bottom')).slice(0, 2)).toEqual(['1 0,11>2,0 36', '2 3,11>5,0 36'])
    // From a side a line is whole rows, two of them: six lines where the quote counted seven. The left is the left as it's
    // drawn, from behind, which is the audience's right and the last column: out along the top row and back along the next.
    expect(from('left').data).toEqual({ from: 'left', suggested: 'top', runs: 6, counted: 7, whole: 'rows', off: 0, startsIn: 0 })
    expect([linesOf(from('left')).slice(0, 2), linesOf(from('left')).at(-1)]).toEqual([['1 19,0>19,1 40', '2 19,2>19,3 40'], '6 19,10>19,11 40'])
    expect(from('left').screens[0]!.parts[0]!.lines[0]!.panels.slice(18, 22)).toEqual([[1, 0], [0, 0], [0, 1], [1, 1]])
    expect(linesOf(from('right')).slice(0, 2)).toEqual(['1 0,0>0,1 40', '2 0,2>0,3 40'])
    // In the fewest it is those six, from the side the first port is on.
    expect([from('fewest').data, linesOf(from('fewest'))]).toEqual([{ from: 'fewest', suggested: 'top', runs: 6, counted: 7, whole: 'rows', off: 0, startsIn: 0 }, linesOf(from('right'))])
    // A side can take more lines than the quote counted: 13 by 5 metres is seven lines of four columns, or ten of a row each.
    expect(screenWiring(planOf(26, 10, { picks: { processor: mx40.id } }).wires, { data: 'right' }).data).toEqual({ from: 'right', suggested: 'top', runs: 10, counted: 7, whole: 'rows', off: 0, startsIn: 0 })
    // Ground stacked, the plan's own is the bottom, and every way is there all the same.
    const stacked = planOf(8, 5, { stands: 'ground' }).wires
    expect(CABLED_FROM.map((data) => linesOf(screenWiring(stacked, { data })).join(' | '))).toEqual([
      '1 0,0>3,0 20 | 2 4,0>7,0 20',
      '1 0,4>3,4 20 | 2 4,4>7,4 20',
      '1 7,0>0,2 24 | 2 7,3>7,4 16',
      '1 0,0>7,2 24 | 2 0,3>0,4 16',
      '1 0,4>3,4 20 | 2 4,4>7,4 20',
    ])
  })

  it('takes the way that starts every line at the edge it is cabled from and ends it on one', () => {
    // 6 by 12 metres on an MX30. From the top its eight lines are columns cut in two, so four start half way down. From
    // the side they are whole rows, three to a line, and no more of them: the plan takes the side.
    const tall = planOf(12, 24, { picks: { processor: mx30.id } }).wires
    expect(screenWiring(tall).data).toEqual({ from: 'right', suggested: 'right', runs: 8, counted: 8, whole: 'rows', off: 0, startsIn: 0 })
    expect([linesOf(screenWiring(tall)).slice(0, 2), linesOf(screenWiring(tall)).at(-1)]).toEqual([['1 0,0>11,2 36', '2 0,3>11,5 36'], '8 0,21>11,23 36'])
    expect(screenWiring(tall, { data: 'top' }).data).toEqual({ from: 'top', suggested: 'right', runs: 8, counted: 8, whole: null, off: 6, startsIn: 4 })
    expect(linesOf(screenWiring(tall, { data: 'top' })).filter((_, i) => i === 0 || i === 4)).toEqual(['1 0,0>2,11 36', '5 0,12>2,23 36'])
    // Where no way does, it stays at the end the cables come from and says how many don't: 20 by 5 metres on three VX4S.
    expect(screenWiring(planOf(40, 10, { picks: { processor: vx4s.id } }).wires).data).toEqual({ from: 'top', suggested: 'top', runs: 12, counted: 12, whole: null, off: 9, startsIn: 6 })
  })

  it('cables each half of a screen that two processors drive from its own side, in the fewest', () => {
    // 9 by 4 metres is two VX4S side by side, three lines of three columns each.
    const two = planOf(18, 8, { picks: { processor: vx4s.id } }).wires
    expect(linesOf(screenWiring(two))).toEqual(['1 0,0>2,7 24', '2 3,0>5,7 24', '3 6,0>8,7 24', '1 9,0>11,7 24', '2 12,0>14,7 24', '3 15,0>17,7 24'])
    // From a side each half's lines are whole rows of its own nine columns, two to a processor: the far half's start at the join.
    const side = screenWiring(two, { data: 'right' })
    expect([side.data, linesOf(side)]).toEqual([{ from: 'right', suggested: 'top', runs: 4, counted: 6, whole: null, off: 2, startsIn: 2 }, ['1 0,0>0,3 36', '2 0,4>0,7 36', '1 9,0>9,3 36', '2 9,4>9,7 36']])
    // In the fewest each half is cabled from its own side of the screen, so every line starts and ends on an edge.
    const fewest = screenWiring(two, { data: 'fewest' })
    expect([fewest.data, linesOf(fewest)]).toEqual([{ from: 'fewest', suggested: 'top', runs: 4, counted: 6, whole: null, off: 0, startsIn: 0 }, ['1 0,0>0,3 36', '2 0,4>0,7 36', '1 17,0>17,3 36', '2 17,4>17,7 36']])
  })

  it("draws the plan's own way where a processor hasn't the ports for a side", () => {
    // 10 by 3.5 metres on a VX4S is four lines of five columns, on its four ports. In whole rows it would be seven lines,
    // and with the rows cut in two six: from a side it can't be cabled, so it's drawn as the plan takes it, and says so.
    const wide = planOf(20, 7, { picks: { processor: vx4s.id } }).wires
    const cant = screenWiring(wide, { data: 'left' })
    expect(cant.data).toEqual({ from: 'top', suggested: 'top', runs: 4, counted: 4, whole: 'columns', off: 0, startsIn: 0, cant: { from: 'left', runs: 6 } })
    expect(linesOf(cant)).toEqual(['1 0,0>4,6 35', '2 5,0>9,6 35', '3 10,0>14,6 35', '4 15,0>19,6 35'])
    // The fewest is those four: whole columns of five are no way from a side.
    expect(screenWiring(wide, { data: 'fewest' }).data).toEqual({ from: 'fewest', suggested: 'top', runs: 4, counted: 4, whole: 'columns', off: 0, startsIn: 0 })
    // One screen of several shares its processor's ports: three of 2 by 2 metres on a VX4S have a port each, and take it any way.
    const three = planOf(4, 4, { count: 3, picks: { processor: vx4s.id } }).wires
    expect(EDGES.map((data) => linesOf(screenWiring(three, { data }), 2)[0])).toEqual(['3 0,0>3,0 16', '3 0,3>3,3 16', '3 3,0>3,3 16', '3 0,0>0,3 16'])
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

  it('feeds power in whole columns where the distro has the ways, else in whole rows, and else in the fewest circuits', () => {
    // 4 by 2.5 metres of 160 W panels: 18 to a circuit is three whole columns, and three circuits is the fewest too.
    expect([wiringOf(8, 5).circuitsOver, circuitsOf(wiringOf(8, 5))]).toEqual([0, ['1.1 0,0>2,4 15', '1.2 3,0>5,4 15', '1.3 6,0>7,0 10']])
    // 8 by 3.5 metres is 7 circuits at the fewest, which would split columns: 8 of two columns each, and the distro has 18 ways.
    const tidy = wiringOf(16, 7)
    expect([tidy.circuitsOver, tidy.mostOnCircuit, circuitsOf(tidy).slice(0, 2), circuitsOf(tidy).at(-1)]).toEqual([1, 14, ['1.1 0,0>1,0 14', '1.2 2,0>3,0 14'], '1.8 14,0>15,0 14'])
    expect(tidy.power).toEqual({ from: 'top', suggested: 'top', runs: 8, counted: 7, whole: 'columns', off: 0, startsIn: 0 })
    // 13 by 5 metres would take 26 ways in whole columns and the distro on the quote has 18, and a row of 26 is more than
    // a circuit feeds: the fewest, 15, each carrying on from one column into the next.
    const fewest = wiringOf(26, 10, { picks: { processor: mx40.id } })
    expect([fewest.circuitsOver, fewest.screens[0]!.circuits.length, circuitsOf(fewest).slice(0, 2)]).toEqual([0, 15, ['1.1 0,0>1,2 18', '1.2 1,1>3,4 18']])
    expect(fewest.power).toEqual({ from: 'fewest', suggested: 'fewest', runs: 15, counted: 15, whole: null, off: 15, startsIn: 0 })
    // A panel that draws 147 W at most is 20 to a circuit. 10 by 6 metres of it in whole columns is 20 circuits of a
    // column each, where the distro on the quote has 18 ways; in whole rows it is 12 of 20 panels, which is the fewest
    // there is. So the plan feeds it from the side.
    const rows = wiringOf(20, 12, { panel: lean, picks: { processor: mx40.id } })
    expect(rows.power).toEqual({ from: 'right', suggested: 'right', runs: 12, counted: 12, whole: 'rows', off: 0, startsIn: 0 })
    expect([rows.mostOnCircuit, circuitsOf(rows).slice(0, 2), circuitsOf(rows).at(-1)]).toEqual([20, ['1.1 0,0>19,0 20', '1.2 0,1>19,1 20'], '1.12 0,11>19,11 20'])
    // The ways run on from one distro to the next, and from one screen to the next.
    const two = wiringOf(40, 10, { picks: { processor: vx4s.id } })
    expect(planOf(40, 10, { picks: { processor: vx4s.id } }).wires.distro).toEqual({ name: 'SES 18 way video distro', qty: 2, ways: 18 })
    expect(circuitsOf(two).slice(17, 19).map((c) => c.split(' ')[0])).toEqual(['1.18', '2.1'])
    // A distro whose name doesn't say its ways gives each circuit a number alone; none on the list, the same.
    const unsaid = [absen, product('Video distro', { department: 'power', category: 'Power' }), vx4s, reel]
    expect(circuitsOf(wiringOf(8, 5, { list: unsaid })).map((c) => c.split(' ')[0])).toEqual(['#1', '#2', '#3'])
    // A panel with no power on its product has no circuit drawn.
    const unfed = wiringOf(8, 5, { panel: { ...absen, powerW: null } })
    expect([unfed.screens[0]!.circuits, unfed.power]).toEqual([[], null])
  })

  it('feeds power from any edge of the screen, or in the fewest circuits', () => {
    // 4 by 2.5 metres at 18 to a circuit: three whole columns from the top or the bottom, two whole rows from a side.
    const small = planOf(8, 5).wires
    expect(CABLED_FROM.map((power) => circuitsOf(screenWiring(small, { power })).join(' | '))).toEqual([
      '1.1 0,0>2,4 15 | 1.2 3,0>5,4 15 | 1.3 6,0>7,0 10',
      '1.1 0,4>2,0 15 | 1.2 3,4>5,0 15 | 1.3 6,4>7,4 10',
      '1.1 7,0>7,1 16 | 1.2 7,2>7,3 16 | 1.3 7,4>0,4 8',
      '1.1 0,0>0,1 16 | 1.2 0,2>0,3 16 | 1.3 0,4>7,4 8',
      '1.1 0,0>2,4 15 | 1.2 3,0>5,4 15 | 1.3 6,0>7,0 10',
    ])
    // The lines and the circuits are each cabled their own way.
    const apart = screenWiring(small, { data: 'left', power: 'bottom' })
    expect([apart.data!.from, apart.power!.from, linesOf(apart)[0], circuitsOf(apart)[0]]).toEqual(['left', 'bottom', '1 7,0>0,2 24', '1.1 0,4>2,0 15'])
    // 10 by 6 metres at 20 to a circuit, which the plan feeds in 12 whole rows. From the top it is 20 circuits of a column
    // each: 8 more than the fewest, and 2 more than the distro on the quote has ways, so each is numbered and none given one.
    const big = planOf(20, 12, { panel: lean, picks: { processor: mx40.id } }).wires
    const top = screenWiring(big, { power: 'top' })
    expect([top.power, top.circuitsOver, top.waysShort]).toEqual([{ from: 'top', suggested: 'right', runs: 20, counted: 12, whole: 'columns', off: 0, startsIn: 0 }, 8, 2])
    expect([circuitsOf(top).slice(0, 2), circuitsOf(top).at(-1)]).toEqual([['#1 0,0>0,11 12', '#2 1,0>1,11 12'], '#20 19,0>19,11 12'])
    expect(circuitsOf(screenWiring(big, { power: 'left' })).slice(0, 2)).toEqual(['1.1 19,0>0,0 20', '1.2 19,1>0,1 20'])
    // In the fewest it is the 12 rows, which are the fewest already.
    expect(circuitsOf(screenWiring(big, { power: 'fewest' }))).toEqual(circuitsOf(screenWiring(big)))
    // A row longer than a circuit feeds is cut on its own, so that none runs on from one row into the next: 13 by 5
    // metres at 18 to a circuit is each row in two from a side. Half of them start in the middle, and it says so.
    const wide = screenWiring(planOf(26, 10, { picks: { processor: mx40.id } }).wires, { power: 'right' })
    expect([wide.power, wide.circuitsOver, wide.waysShort]).toEqual([{ from: 'right', suggested: 'fewest', runs: 20, counted: 15, whole: null, off: 16, startsIn: 10 }, 5, 2])
    expect(circuitsOf(wide).slice(0, 3)).toEqual(['#1 0,0>12,0 13', '#2 13,0>25,0 13', '#3 0,1>12,1 13'])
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
      expect(quoteWiring(lines, held).map((s) => [s.id, s.title, s.cabled.data?.from, s.cabled.power?.from, s.screens.map((x) => x.name)])).toEqual([
        ['screen', 'LED screen 8 m × 3.5 m, hung', 'top', 'top', [null]],
        ['other', 'LED screen 2 m × 2 m, ground stacked', 'bottom', 'bottom', ['Screen 1 of 2', 'Screen 2 of 2']],
      ])
      // Each screen is cabled the way asked for it, by its line and its place among the quote's screens: here, from the
      // other end than it's taken to be.
      const turned = quoteWiring(lines, held, (head, at) => (head.id === 'screen' && at === 0 ? { data: 'bottom', power: 'bottom' } : { data: 'top', power: 'top' }))
      expect(turned.map((s) => [s.cabled, s.notes[1]])).toEqual([
        [{ data: { from: 'bottom', suggested: 'top' }, power: { from: 'bottom', suggested: 'top' } }, 'Every line and circuit starts at the bottom.'],
        [{ data: { from: 'top', suggested: 'bottom' }, power: { from: 'top', suggested: 'bottom' } }, 'Every line and circuit starts at the top.'],
      ])
      // One screen asked for and the other not: the other keeps the plan's own way.
      expect(quoteWiring(lines, held, (head) => (head.id === 'other' ? { power: 'left' } : undefined)).map((s) => [s.cabled.data?.from, s.cabled.power?.from])).toEqual([
        ['top', 'top'],
        ['bottom', 'left'],
      ])
      // The quote that counts is the invoiced one, else the newest sent, else the newest draft.
      const q = (status: string, invoicedOn: string | null = null) => ({ status, invoicedOn })
      expect(quoteToWire([q('draft'), q('sent'), q('accepted', '2026-11-01')])).toEqual(q('accepted', '2026-11-01'))
      expect(quoteToWire([q('draft'), q('sent'), q('declined')])).toEqual(q('sent'))
      expect(quoteToWire([q('draft')])).toEqual(q('draft'))
      expect(quoteToWire([])).toBeUndefined()
    })

    describe("the office's way, kept with the job (ADR 0217)", () => {
      const other = line({ id: 'other', what: 'LED screen 2 m × 2 m, ground stacked', qty: 2, screen: { panel: absen.id, cols: 4, rows: 4, stands: 'ground' } })
      const lines = [line({ id: 'desk', modelId: 'desk' }), head, ...under(mx30, reel, distro), other, line({ id: 'x', modelId: vx4s.id, under: 'other' })]
      const big = { panel: absen.id, cols: 16, rows: 7, stands: 'hung' }
      const small = { panel: absen.id, cols: 4, rows: 4, stands: 'ground' }
      // A quote's next version has the same lines under new ids.
      const again = (ls: readonly WiringLine[], tag = '2') => ls.map((l) => ({ ...l, id: `${l.id}${tag}`, ...(l.under ? { under: `${l.under}${tag}` } : {}) }))
      const kept = cablingWith(lines, undefined, 'screen', { data: 'bottom' })

      it('keeps only a way that is not the plan’s own, one screen at a time', () => {
        expect(kept).toEqual([{ line: 'screen', ...big, nth: 1, like: 1, of: 2, data: 'bottom' }])
        // The other screen's power joins it, and the first keeps what it had.
        const both = cablingWith(lines, kept, 'other', { power: 'left' })
        expect(both).toEqual([
          { line: 'screen', ...big, nth: 1, like: 1, of: 2, data: 'bottom' },
          { line: 'other', ...small, nth: 1, like: 1, of: 2, power: 'left' },
        ])
        // One kind set back to the plan's own leaves the other kind kept; a screen with neither is no longer on the list.
        expect(cablingWith(lines, cablingWith(lines, kept, 'screen', { power: 'left' }), 'screen', { data: undefined })).toEqual([{ line: 'screen', ...big, nth: 1, like: 1, of: 2, power: 'left' }])
        expect(cablingWith(lines, both, 'screen', null)).toEqual([{ line: 'other', ...small, nth: 1, like: 1, of: 2, power: 'left' }])
        expect(cablingWith(lines, kept, 'screen', { data: undefined })).toEqual([])
        // A line that is no screen changes nothing.
        expect(cablingWith(lines, kept, 'desk', { data: 'left' })).toEqual(kept)
      })

      it('is the way every copy opens on, with the others one choice away', () => {
        expect(officeCabling(lines, kept)).toEqual([{ data: 'bottom', power: undefined }, undefined])
        const opened = quoteWiring(lines, held, undefined, kept)
        expect(opened.map((s) => s.cabled)).toEqual([
          { data: { from: 'bottom', suggested: 'top', office: 'bottom' }, power: { from: 'top', suggested: 'top' } },
          { data: { from: 'bottom', suggested: 'bottom' }, power: { from: 'bottom', suggested: 'bottom' } },
        ])
        expect(opened.map(officeHasWay)).toEqual([true, false])
        const data = opened[0]!.cabled.data!
        expect([opensOn(data), opensOn(opened[0]!.cabled.power!)]).toEqual(['bottom', 'top'])
        // Both are marked in the list: the plan's own, and the office's.
        expect(CABLED_FROM.map((from) => cabledMark(from, data))).toEqual([' (suggested)', " (office's choice)", '', '', ''])
        // Drawn as the office has it, the plan says nothing of the office: it is what is on the page.
        expect(opened.flatMap((s) => s.facts).join(' ')).not.toContain('The office has')
        // Someone looks at another way on their own copy: it is drawn, the office's is still marked, and the words say what the office has.
        const looked = quoteWiring(lines, held, (h) => (h.id === 'screen' ? { data: 'left', power: 'fewest' } : undefined), kept)
        expect(looked[0]!.cabled).toEqual({ data: { from: 'left', suggested: 'top', office: 'bottom' }, power: { from: 'fewest', suggested: 'top' } })
        expect(looked[0]!.facts.filter((f) => f.includes('The office has'))).toEqual([expect.stringContaining('The office has them cabled from the bottom')])
        // Back at the plan's own, the same: the office's way is another.
        expect(quoteWiring(lines, held, (h) => (h.id === 'screen' ? { data: 'top' } : undefined), kept)[0]!.facts.join(' ')).toContain('The office has them cabled from the bottom')
      })

      it("is found again on the quote's next version by how its screen is built, and never by a guess", () => {
        // Every line has a new id, and both screens are as they were.
        const next = again(lines)
        expect(officeCabling(next, kept)).toEqual([{ data: 'bottom', power: undefined }, undefined])
        expect(quoteWiring(next, held, undefined, kept).map((s) => [s.id, s.cabled.data?.from])).toEqual([
          ['screen2', 'bottom'],
          ['other2', 'bottom'],
        ])
        // The next choice is kept under the new lines.
        expect(cablingWith(next, kept, 'other2', { power: 'left' })).toEqual([
          { line: 'screen2', ...big, nth: 1, like: 1, of: 2, data: 'bottom' },
          { line: 'other2', ...small, nth: 1, like: 1, of: 2, power: 'left' },
        ])
        // The screens changed places, or another was taken away: the one built the same has it, wherever it is.
        const swapped = [...next.filter((l) => l.id === 'other2' || l.under === 'other2'), ...next.filter((l) => l.id === 'screen2' || l.under === 'screen2')]
        expect(officeCabling(swapped, kept)).toEqual([undefined, { data: 'bottom', power: undefined }])
        expect(officeCabling(next.filter((l) => l.id !== 'other2' && l.under !== 'other2'), kept)).toEqual([{ data: 'bottom', power: undefined }])
        // Its screen is gone from the quote: the way goes with it, and is never given to the screen that is left.
        const gone = next.filter((l) => l.id !== 'screen2' && l.under !== 'screen2')
        expect(officeCabling(gone, kept)).toEqual([undefined])
        expect(cablingWith(gone, kept, 'other2', { data: 'left' })).toEqual([{ line: 'other2', ...small, nth: 1, like: 1, of: 1, data: 'left' }])
        // One of several made narrower is no longer the screen the way was chosen for, and no place among them says it is.
        const narrower = (ls: readonly WiringLine[], id: string) => ls.map((l) => (l.screen && l.id === id ? { ...l, screen: { ...l.screen, cols: 12 } } : l))
        expect(officeCabling(narrower(next, 'screen2'), kept)).toEqual([undefined, undefined])
        // While its line is there, it stays with its line however the screen is built.
        expect(officeCabling(narrower(lines, 'screen'), kept)).toEqual([{ data: 'bottom', power: undefined }, undefined])
        // Nothing kept, or a quote with no screen: nothing to open on.
        expect(officeCabling(lines, undefined)).toEqual([undefined, undefined])
        expect(officeCabling([line({ id: 'desk', modelId: 'desk' })], kept)).toEqual([])
      })

      it('stays with the one screen of a job however that screen is changed', () => {
        const alone = [head, ...under(mx30, reel, distro)]
        const its = cablingWith(alone, undefined, 'screen', { data: 'left' })
        expect(its).toEqual([{ line: 'screen', ...big, nth: 1, like: 1, of: 1, data: 'left' }])
        // Sent again and made narrower: there is no other screen to take it for.
        const changed = again(alone).map((l) => (l.screen ? { ...l, screen: { ...l.screen, cols: 12 } } : l))
        expect(officeCabling(changed, its)).toEqual([{ data: 'left', power: undefined }])
        // A second screen beside it, built another way, and it is one of several again: nothing says which it was.
        expect(officeCabling([...changed, line({ id: 'floor', what: 'LED screen 2 m × 2 m, ground stacked', screen: { panel: absen.id, cols: 4, rows: 4, stands: 'ground' } })], its)).toEqual([undefined, undefined])
        // A second screen beside it while it is built as it was: found by its build.
        expect(officeCabling([...again(alone), line({ id: 'floor', what: 'LED screen 2 m × 2 m, ground stacked', screen: { panel: absen.id, cols: 4, rows: 4, stands: 'ground' } })], its)).toEqual([{ data: 'left', power: undefined }, undefined])
      })

      it('tells apart two screens built the same by their order, and drops a way once one of them has gone', () => {
        const twin = line({ id: 'twin', what: 'LED screen 8 m × 3.5 m, hung', screen: { ...screen, backup: true } })
        const twins = [head, ...under(mx30, reel, distro), twin, line({ id: 't0', modelId: mx30.id, under: 'twin' })]
        // Each has a way of its own: each has its own again.
        const each = cablingWith(twins, cablingWith(twins, undefined, 'screen', { data: 'left' }), 'twin', { data: 'right' })
        expect(each.map((k) => [k.line, k.nth, k.like, k.of, k.data])).toEqual([
          ['screen', 1, 2, 2, 'left'],
          ['twin', 2, 2, 2, 'right'],
        ])
        expect(officeCabling(again(twins), each).map((w) => w?.data)).toEqual(['left', 'right'])
        // Only the second has one: it is the second's still, and not the first's for being built the same.
        const second = cablingWith(twins, undefined, 'twin', { data: 'right' })
        expect(officeCabling(twins, second).map((w) => w?.data)).toEqual([undefined, 'right'])
        expect(officeCabling(again(twins), second).map((w) => w?.data)).toEqual([undefined, 'right'])
        // A screen built another way put before them changes nothing of their order.
        const floor = line({ id: 'floor', what: 'LED screen 2 m × 2 m, ground stacked', screen: { panel: absen.id, cols: 4, rows: 4, stands: 'ground' } })
        expect(officeCabling([floor, ...again(twins)], second).map((w) => w?.data)).toEqual([undefined, undefined, 'right'])
        // One of the two taken away: nothing says which is left, so neither way is given to it.
        const one = again(twins).filter((l) => l.id !== 'twin2' && l.under !== 'twin2')
        expect(officeCabling(one, each)).toEqual([undefined])
        expect(officeCabling(one, second)).toEqual([undefined])
        // A third built the same, added after them: the two that were there keep theirs.
        const third = [...again(twins), line({ id: 'third', what: 'LED screen 8 m × 3.5 m, hung', screen: { ...screen, backup: true } })]
        expect(officeCabling(third, each).map((w) => w?.data)).toEqual(['left', 'right', undefined])
      })
    })

    it('says it in words that match the drawing', () => {
      const sheet = wiringSheet(head as Parameters<typeof wiringSheet>[0], new Set([mx30.id, reel.id, distro.id]), held)
      expect(sheet.facts).toEqual([
        '16 panels across by 7 down of Absen NT 3.9: 112 panels.',
        '4 data lines from 1 × Novastar MX30, each with a backup. Cabled from the top in whole columns: no line has more than 28 panels.',
        '8 power circuits of 16 A from 1 × SES 18 way video distro. That is 1 more than the fewest, so that no column is split between two. Cabled from the top in whole columns: none feeds more than 14 panels.',
      ])
      expect(sheet.warns).toEqual([])
      expect(sheet.cabled).toEqual({ data: { from: 'top', suggested: 'top' }, power: { from: 'top', suggested: 'top' } })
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
      expect(byFibre.facts[1]).toBe('4 data lines from 1 × Novastar MX30, by fibre through Novastar CVT Pro, each with a backup. Cabled from the top in whole columns: no line has more than 28 panels.')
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
      // Its columns are cut in two, so half its lines start half way up; and its circuits are the fewest, each carrying on.
      expect(split.facts.slice(1)).toEqual([
        "12 data lines from 3 × Novastar VX4S. Cabled from the bottom: no line has more than 35 panels. 9 of them start or end away from the screen's edge.",
        "23 power circuits of 16 A from 2 × SES 18 way video distro. Cabled in the fewest circuits: none feeds more than 18 panels. Each starts or ends away from the screen's edge.",
      ])
      expect(split.notes.slice(1, 3)).toEqual([
        "The data lines are cabled from the bottom, where a ground-stacked screen's cables come along the floor: 6 of the 12 start further in.",
        'The power circuits are the fewest that feed the screen, whichever way each then runs.',
      ])
      const boxed = wiringSheet(line({ id: 's', screen: { panel: v4st.id, cols: 26, rows: 10, stands: 'hung', backup: true } }) as Parameters<typeof wiringSheet>[0], new Set(), [v4st, distro, reel])
      expect(boxed.screens[0]!.data!.groups[0]!.runs[0]!.also).toEqual(['XD box 1, output 1', 'Backup into port 27, XD box 3, output 7'])
    })

    it('says how it is cabled, each way', () => {
      const sheetOf = (s: object, had: ScreenProduct[], ask: WiringAsk = {}, qty = 1) => wiringSheet(line({ id: 's', qty, screen: { ...screen, ...s } }) as Parameters<typeof wiringSheet>[0], new Set(had.map((m) => m.id)), held, ask)
      // 10 by 6 metres of the 147 W panel on an MX40, every line with a backup. Left alone: its lines from the top, as the
      // quote counted them, and its circuits in whole rows from the side the first column is on.
      const big = { panel: lean.id, cols: 20, rows: 12, backup: true }
      const own = sheetOf(big, [mx40, reel, distro])
      expect(own.cabled).toEqual({ data: { from: 'top', suggested: 'top' }, power: { from: 'right', suggested: 'right' } })
      expect(own.facts.slice(1)).toEqual([
        '7 data lines from 1 × Novastar MX40, each with a backup. Cabled from the top in whole columns: no line has more than 36 panels.',
        "12 power circuits of 16 A from 1 × SES 18 way video distro. Cabled from the right as it's drawn (the audience's left) in whole rows: none feeds more than 20 panels.",
      ])
      expect([own.warns, own.notes.slice(1, 3)]).toEqual([[], ["Every data line starts at the top, where a hung screen's cables come down.", "Every power circuit starts at the right as it's drawn, which is the audience's left."]])
      // Its lines from the left and its circuits from the top: a line fewer than the quote counts, and more circuits than
      // the distro on the quote has ways, so each has its number and the plan says what to do.
      const asked = sheetOf(big, [mx40, reel, distro], { data: 'left', power: 'top' })
      expect(asked.cabled).toEqual({ data: { from: 'left', suggested: 'top' }, power: { from: 'top', suggested: 'right' } })
      expect(asked.facts.slice(1)).toEqual([
        "6 data lines from 1 × Novastar MX40, each with a backup. That is 1 fewer than the quote counts. Cabled from the left as it's drawn (the audience's right) in whole rows: no line has more than 40 panels.",
        '20 power circuits of 16 A from 1 × SES 18 way video distro. That is 8 more than the fewest, so that no column is split between two. Cabled from the top in whole columns: none feeds more than 12 panels.',
      ])
      expect(asked.warns).toEqual(['Cabled from the top this takes 20 circuits, and 1 × SES 18 way video distro has 18 ways: each is numbered and not given a way. Cable it another way, or change the distro on the quote.'])
      expect(asked.notes.slice(1, 3)).toEqual(["Every data line starts at the left as it's drawn, which is the audience's right.", "Every power circuit starts at the top, where a hung screen's cables come down."])
      expect(asked.screens[0]!.data!.groups[0]!.runs[0]).toEqual({ label: 'Port 1', says: '40 panels: column 20, row 1 to column 20, row 2', also: ['Backup into port 7'] })
      expect([asked.screens[0]!.power!.groups[0]!.runs[0]!.label, asked.screens[0]!.power!.figure.key]).toEqual(['Circuit 1', "From behind: column 1, the audience's left, is on the right. A ring is a circuit's first panel, with its number. An arrowhead is its last."])
      // Both in the fewest: one note says so of both.
      const fewest = sheetOf(big, [mx40, reel, distro], { data: 'fewest', power: 'fewest' })
      expect(fewest.facts.slice(1)).toEqual([
        '6 data lines from 1 × Novastar MX40, each with a backup. That is 1 fewer than the quote counts. Cabled in the fewest lines, in whole rows: no line has more than 40 panels.',
        '12 power circuits of 16 A from 1 × SES 18 way video distro. Cabled in the fewest circuits, in whole rows: none feeds more than 20 panels.',
      ])
      expect(fewest.notes[1]).toBe('The lines and the circuits are the fewest that carry the screen, whichever way each then runs.')
      // A way that takes more lines than the quote counted its cables for, and circuits that start in the middle of a row.
      const more = sheetOf({ cols: 26, rows: 10 }, [mx40, reel, distro], { data: 'left', power: 'left' })
      expect(more.facts.slice(1)).toEqual([
        "10 data lines from 1 × Novastar MX40. Cabled from the left as it's drawn (the audience's right) in whole rows: no line has more than 26 panels.",
        "20 power circuits of 16 A from 1 × SES 18 way video distro. That is 5 more than the fewest, so that none runs on from one row into the next. Cabled from the left as it's drawn (the audience's right): none feeds more than 13 panels. 16 of them start or end away from the screen's edge.",
      ])
      expect(more.warns).toEqual([
        "Cabled from the left as it's drawn (the audience's right) this takes 3 more data lines than the quote counts its cables for. Add what they take to the quote, or cable it another way.",
        "Cabled from the left as it's drawn (the audience's right) this takes 20 circuits, and 1 × SES 18 way video distro has 18 ways: each is numbered and not given a way. Cable it another way, or change the distro on the quote.",
      ])
      expect(more.notes.slice(1, 3)).toEqual(["Every data line starts at the left as it's drawn, which is the audience's right.", "The power circuits are cabled from the left as it's drawn, which is the audience's right: 10 of the 20 start further in."])
      // A side its processor hasn't the ports for: drawn the plan's own way, which the choice then shows, and said.
      const cant = sheetOf({ cols: 20, rows: 7 }, [vx4s, distro], { data: 'left' })
      expect(cant.warns).toEqual(["Cabled from the left as it's drawn (the audience's right) this would take 6 data lines, more than Novastar VX4S has ports for. It's drawn from the top."])
      expect([cant.cabled.data, cant.notes[1]]).toEqual([{ from: 'top', suggested: 'top' }, "Every line and circuit starts at the top, where a hung screen's cables come down."])
      // Two screens alike, ground stacked, their lines asked from the top: each kind has its own note, and only the usual end its reason.
      const pair = sheetOf({ cols: 4, rows: 4, stands: 'ground' }, [vx4s, distro], { data: 'top' }, 2)
      expect(pair.facts.slice(1)).toEqual(['1 data line a screen from 1 × Novastar VX4S. Cabled from the top: no line has more than 16 panels.', '1 power circuit of 16 A a screen from 1 × SES 18 way video distro. Cabled from the bottom: none feeds more than 16 panels.'])
      expect(pair.notes.slice(1, 3)).toEqual(['Every data line starts at the top.', "Every power circuit starts at the bottom, where a ground-stacked screen's cables come along the floor."])
      // One of several lines that leaves the edge is said as one: 8 by 3.5 metres on an MX30 in the fewest, three lines running on.
      expect(sheetOf({}, [mx30, reel, distro], { data: 'fewest' }).facts[1]).toBe("3 data lines from 1 × Novastar MX30. That is 1 fewer than the quote counts. Cabled in the fewest lines: no line has more than 40 panels. 2 of them start or end away from the screen's edge.")
    })

    it('names the five ways, and reads one from an address', () => {
      expect(CABLED_FROM.map((from) => CABLED_LABEL[from])).toEqual(['From the top', 'From the bottom', 'From the left', 'From the right', 'Fewest cables'])
      expect(['left', 'fewest', 'Left', 'sideways', '', undefined, null, 3].map(cabledFrom)).toEqual(['left', 'fewest', undefined, undefined, undefined, undefined, undefined, undefined])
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
