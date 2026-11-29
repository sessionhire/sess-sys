import { nameWithLength } from './cable-colours.ts'
import type { ScreenCabling } from './jobs.ts'
import { CABLED_FROM, CIRCUIT_W, keptPlan, screenWiring, showWords, usualShow, type CabledFrom, type PanelAt, type PlanWires, type ScreenPart, type ScreenProduct, type ScreenWiring, type WiredBox, type WiringAsk } from './led-screen.ts'
import type { ScreenStands } from './quotes.ts'

/**
 * The crew's wiring plan for an LED screen (ADR 0212): the screen drawn from behind, each data line with its port and
 * each power circuit with its way on the distro, and the same said in words beside it.
 *
 * It is drawn from the screen as it's kept on the job's quote, by the sums that counted it (led-screen.ts), and it holds
 * no price: the app draws it for whoever holds the quote, and the server draws it on a call sheet for crew whose phones
 * are never sent one. What is drawn is one string of SVG and plain lines of words, so both say the same thing.
 *
 * The data lines and the power circuits are each cabled one of five ways (ADR 0214): from the top, the bottom, the left
 * or the right, or in the fewest cables. The plan takes its own way for each, unless the office has another for the
 * screen, which is kept with the job and is what every copy opens on (ADR 0217). A person looking at a copy can still
 * ask for another way: that is a way of looking, kept nowhere.
 */

export { CABLED_FROM, type CabledFrom, type WiringAsk }

/** A way of cabling, as a choice names it. Left and right are as the plan is drawn, from behind. */
export const CABLED_LABEL: Record<CabledFrom, string> = { top: 'From the top', bottom: 'From the bottom', left: 'From the left', right: 'From the right', fewest: 'Fewest cables' }

/** One of the five, read from an address or a form: anything else is no choice. */
export const cabledFrom = (said: unknown): CabledFrom | undefined => CABLED_FROM.find((from) => from === said)

/**
 * The way a sheet's lines, or its circuits, are drawn, the way the plan takes where nobody asks, and the way the office
 * has them where it has one (ADR 0217): what a choice is drawn from.
 */
export interface WiringChoice {
  from: CabledFrom
  suggested: CabledFrom
  office?: CabledFrom
}

/** The way a copy of the plan opens on: the office's where it has one, else the plan's own. */
export const opensOn = (c: WiringChoice): CabledFrom => c.office ?? c.suggested

/** What a way is marked with in a choice's list: the plan's own, and the office's where it has another. */
export const cabledMark = (from: CabledFrom, c: WiringChoice): string => (from === c.suggested ? ' (suggested)' : from === c.office ? " (office's choice)" : '')

/** Whether the office has a way of its own for a sheet's lines or its circuits: one that isn't the plan's. */
export const officeHasWay = (s: Pick<WiringSheet, 'cabled'>): boolean => [s.cabled.data, s.cabled.power].some((c) => !!c?.office && c.office !== c.suggested)

const num = (x: number) => x.toLocaleString('en-IE', { maximumFractionDigits: 0 })
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** A screen's line on a quote, as much of it as the plan is drawn from. */
export interface WiringLine {
  id: string
  what: string
  qty: number
  modelId?: string | null | undefined
  under?: string | undefined
  screen?: { panel: string; cols: number; rows: number; stands: ScreenStands; backup?: boolean | undefined; hz?: number | undefined; bits?: number | undefined } | undefined
}

/** One line of the list beside a drawing: a data line or a power circuit. */
export interface WiringRun {
  /** "Port 3", "Way 2". */
  label: string
  /** How many panels, and from which to which. */
  says: string
  /** The box it leaves by and where its backup goes, each a short line. */
  also: string[]
}

export interface WiringGroup {
  /** "Processor 2 of 3: columns 14 to 26", where a list is for one of several. */
  title: string | null
  runs: WiringRun[]
}

export interface WiringFigure {
  /** The drawing, as SVG to put in the page as it is: every word in it is escaped. */
  svg: string
  /** What its marks mean, said under it. */
  key: string
}

export interface WiringScreen {
  /** "Screen 2 of 3", where there is more than one. */
  name: string | null
  data: { figure: WiringFigure; groups: WiringGroup[] } | null
  power: { figure: WiringFigure; groups: WiringGroup[] } | null
}

export interface WiringSheet {
  /** The quote line the screen is: its id, for an address, and its words, for a heading. */
  id: string
  title: string
  /** What it is and what feeds it, a sentence each. */
  facts: string[]
  /** What couldn't be drawn, or wants a look before it's cabled. */
  warns: string[]
  screens: WiringScreen[]
  /** How to read it, and what it takes as read. */
  notes: string[]
  /** How its data lines and its power circuits are cabled; none where none is drawn. */
  cabled: { data: WiringChoice | null; power: WiringChoice | null }
  /** How wide its drawings are in px, 0 with none: what a page is turned on its side for (`wiringPaper`). */
  wide: number
}

const CELL = 40
const LEFT = 26
const TOP = 22
const EDGE = 6

/** A panel's box in the drawing, in its own shape, neither side under a thumb's width of the marks it carries. */
function cellOf(widthMm: number, heightMm: number): [w: number, h: number] {
  const tall = heightMm / widthMm
  return tall >= 1 ? [CELL, Math.round(CELL * Math.min(2, tall))] : [Math.round(CELL * Math.min(2, 1 / tall)), CELL]
}

interface Drawn {
  /** What its first panel's mark says, and with a backup its last panel's. */
  mark: string
  end?: string
  panels: readonly PanelAt[]
}

/**
 * The screen from behind: its first column, the audience's left, is on the right, and every number is written the right
 * way round. Each run is a line through its panels in the order its cable goes, from a ring on its first panel to an
 * arrowhead on its last, or to a square where a backup goes back from it. Runs side by side take the three series
 * colours in turn so that neighbours part; which is which is said by the number, never by the colour.
 */
function draw(cols: number, rows: number, cell: readonly [number, number], runs: readonly Drawn[], parts: readonly { col: number; row: number; cols: number; rows: number }[], label: string): string {
  const [cw, ch] = cell
  // The rows are numbered down both sides: a wide screen opens at its first column, on the right, and is pushed from there.
  const w = LEFT + cols * cw + LEFT
  const h = TOP + rows * ch + EDGE
  const x = (c: number) => LEFT + (cols - 1 - c) * cw + cw / 2
  const y = (r: number) => TOP + r * ch + ch / 2
  const at = (n: number) => String(Math.round(n * 10) / 10)
  const out: string[] = [
    // On a screen it is never drawn smaller than this, so that its numbers stay at the size they're set: the page lets a
    // wide one be pushed sideways instead. Paper has no sideways, so there it shrinks to fit (WIRING_CSS, wiringPaper).
    `<svg class="wire-fig" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="min-width:${w}px" role="img" aria-label="${esc(label)}">`,
    `<rect class="wire-edge" x="${LEFT}" y="${TOP}" width="${cols * cw}" height="${rows * ch}"/>`,
  ]
  const grid: string[] = []
  for (let c = 1; c < cols; c++) grid.push(`M${LEFT + c * cw} ${TOP}v${rows * ch}`)
  for (let r = 1; r < rows; r++) grid.push(`M${LEFT} ${TOP + r * ch}h${cols * cw}`)
  if (grid.length) out.push(`<path class="wire-grid" d="${grid.join('')}"/>`)
  for (let c = 0; c < cols; c++) out.push(`<text class="wire-axis" x="${at(x(c))}" y="${TOP - 7}">${c + 1}</text>`)
  for (let r = 0; r < rows; r++) for (const side of [LEFT - 13, LEFT + cols * cw + 13]) out.push(`<text class="wire-axis" x="${side}" y="${at(y(r) + 4)}">${r + 1}</text>`)
  // The part each processor drives, where the screen is more than one drives.
  if (parts.length > 1) for (const p of parts) out.push(`<rect class="wire-part" x="${at(x(p.col + p.cols - 1) - cw / 2)}" y="${at(y(p.row) - ch / 2)}" width="${p.cols * cw}" height="${p.rows * ch}"/>`)
  // A mark is as wide as its number: a ring for one or two figures, drawn out along the row for more ("2.18", a distro
  // and its way), so that what's in it is never set smaller. The widest still sits inside its own panel.
  const marked = (shape: 'ring' | 'square', cx: number, cy: number, text: string) => {
    const r = 10.5
    const half = text.length > 2 ? Math.min(cw / 2 - 1, ([...text].reduce((n, c) => n + (c >= '0' && c <= '9' ? 7.2 : 3.6), 0) + 9) / 2) : r
    const body =
      shape === 'ring'
        ? half > r
          ? `<rect x="${at(cx - half)}" y="${at(cy - r)}" width="${at(2 * half)}" height="${2 * r}" rx="${r}"/>`
          : `<circle cx="${at(cx)}" cy="${at(cy)}" r="${r}"/>`
        : `<rect x="${at(cx - half + 1)}" y="${at(cy - r + 1)}" width="${at(2 * half - 2)}" height="${2 * r - 2}" rx="3"/>`
    return `${body}<text class="wire-mark" x="${at(cx)}" y="${at(cy)}">${esc(text)}</text>`
  }
  runs.forEach((run, i) => {
    const first = run.panels[0]
    const last = run.panels.at(-1)
    if (!first || !last) return
    const g: string[] = [`<g class="wire-run wire-t${(i % 3) + 1}">`]
    if (run.panels.length > 1) g.push(`<polyline points="${run.panels.map(([c, r]) => `${at(x(c))},${at(y(r))}`).join(' ')}"/>`)
    const alone = run.panels.length === 1
    // A line of one panel that has a backup carries both marks, side by side.
    const nudge = alone && run.end ? Math.min(cw / 2 - 11, 11) : 0
    if (run.end) g.push(marked('square', x(last[0]) + nudge, y(last[1]), run.end))
    else if (!alone) {
      const before = run.panels.at(-2)!
      const dx = Math.sign(x(last[0]) - x(before[0]))
      const dy = Math.sign(y(last[1]) - y(before[1]))
      const tip = [x(last[0]) + dx * 10, y(last[1]) + dy * 10]
      const back = [x(last[0]) - dx * 3, y(last[1]) - dy * 3]
      g.push(`<polygon points="${at(tip[0]!)},${at(tip[1]!)} ${at(back[0]! - dy * 7)},${at(back[1]! + dx * 7)} ${at(back[0]! + dy * 7)},${at(back[1]! - dx * 7)}"/>`)
    }
    g.push(marked('ring', x(first[0]) - nudge, y(first[1]), run.mark), '</g>')
    out.push(g.join(''))
  })
  out.push('</svg>')
  return out.join('')
}

/**
 * What every page that shows a wiring plan styles its drawing by. The three run colours and the page's own roles come
 * from the page.
 *
 * The drawing sits in a box that is pushed sideways where the screen is wider than the page, and only sideways, so a
 * thumb on it still moves the page up and down. The box opens at its right end, where the first column and port 1
 * are: it is laid out right to left for that alone, and the drawing in it keeps to the left where there is room.
 */
export const WIRING_CSS = `
.wire-scroll{overflow-x:auto;overflow-y:hidden;direction:rtl}
.wire-fig{display:block;max-width:100%;height:auto;margin:0 auto 0 0;direction:ltr;font-variant-numeric:tabular-nums}
.wire-edge{fill:var(--panel);stroke:var(--muted);stroke-width:1.5}
.wire-grid{fill:none;stroke:var(--line);stroke-width:1}
.wire-part{fill:none;stroke:var(--ink);stroke-width:2.5}
.wire-axis{fill:var(--muted);font-size:12px;text-anchor:middle}
.wire-t1{--wire:var(--wire-1)}.wire-t2{--wire:var(--wire-2)}.wire-t3{--wire:var(--wire-3)}
.wire-run polyline{fill:none;stroke:var(--wire);stroke-width:3;stroke-linejoin:round;stroke-linecap:round}
.wire-run polygon{fill:var(--wire)}
.wire-run circle,.wire-run rect{fill:var(--panel);stroke:var(--wire);stroke-width:2.5}
.wire-mark{fill:var(--ink);font-size:12px;font-weight:600;text-anchor:middle;dominant-baseline:central}
@media print{.wire-scroll{overflow:visible}.wire-fig{min-width:0!important}.wire-edge,.wire-run circle,.wire-run rect{fill:#fff}}
`

/** The widest drawing an upright A4 page takes at its own size, inside 12 mm margins: 16 panels across at their narrowest. */
const UPRIGHT_PX = 700
/**
 * The paper a plan prints on, as CSS's `size`: A4, turned on its side where a drawing is wider than an upright page
 * takes, since on paper a drawing shrinks to fit and its numbers with it.
 */
export const wiringPaper = (sheets: readonly Pick<WiringSheet, 'wide'>[]): string => (sheets.some((s) => s.wide > UPRIGHT_PX) ? 'A4 landscape' : 'A4')

/** Said under every drawing, since it is the thing to get wrong. */
const BEHIND = "From behind: column 1, the audience's left, is on the right."

const place = ([c, r]: PanelAt) => `column ${num(c + 1)}, row ${num(r + 1)}`
const reach = (panels: readonly PanelAt[]) => (panels.length > 1 ? `${place(panels[0]!)} to ${place(panels.at(-1)!)}` : panels[0] ? place(panels[0]) : '')
const span = (from: number, count: number, one: string, many: string) => (count === 1 ? `${one} ${num(from + 1)}` : `${many} ${num(from + 1)} to ${num(from + count)}`)

/** The screens' lines on a quote, each with the products on the lines under it. */
export function screensOn(lines: readonly WiringLine[]): { head: WiringLine & { screen: NonNullable<WiringLine['screen']> }; had: Set<string> }[] {
  return lines.flatMap((head) =>
    head.screen ? [{ head: head as WiringLine & { screen: NonNullable<WiringLine['screen']> }, had: new Set(lines.flatMap((l) => (l.under === head.id && l.modelId ? [l.modelId] : []))) }] : []
  )
}

type Head = WiringLine & { screen: NonNullable<WiringLine['screen']> }

/** How a screen is built: its panel, how many across and down, and how it stands. Two built the same have the same words. */
const builtAs = (s: Pick<ScreenCabling, 'panel' | 'cols' | 'rows' | 'stands'>) => [s.panel, s.cols, s.rows, s.stands].join(' ')

/**
 * The way the office has each screen of a quote cabled (ADR 0217), in the quote's order: nothing for a screen it has no
 * way for. `lines` is the quote the plan is drawn from and `kept` what its job holds.
 *
 * A kept way belongs to a screen's line. A new version of a quote gives every line a new id, so a way whose line isn't
 * on this quote is found again by how its screen was built: the same one, in their order, of the screens built that way,
 * so long as none of them has gone. And a job that had one screen and has one still keeps its way on that screen however
 * it is built now, since there is no other to take it for. Anything else is left out: a way is never given to a screen
 * by its place among several, because one cabled the wrong way by a guess is worse than one cabled the plan's own.
 */
export function officeCabling(lines: readonly WiringLine[], kept: readonly ScreenCabling[] | undefined): (WiringAsk | undefined)[] {
  const heads = screensOn(lines).map((s) => s.head)
  const found: (ScreenCabling | undefined)[] = heads.map((h) => kept?.find((k) => k.line === h.id))
  if (kept?.length) {
    const here = new Set(lines.map((l) => l.id))
    const byBuild = (k: ScreenCabling) => {
      const alike = heads.flatMap((h, i) => (builtAs(h.screen) === builtAs(k) ? [i] : []))
      return alike.length >= k.like ? alike[k.nth - 1] : undefined
    }
    const theOnlyOne = (k: ScreenCabling) => (k.of === 1 && heads.length === 1 ? 0 : undefined)
    let lost = kept.filter((k) => !here.has(k.line))
    for (const where of [byBuild, theOnlyOne])
      lost = lost.filter((k) => {
        const at = where(k)
        if (at === undefined || found[at]) return true
        found[at] = k
        return false
      })
  }
  return found.map((k) => (k ? { data: k.data, power: k.power } : undefined))
}

/**
 * What the job keeps once one screen's way is changed (ADR 0217): every screen of the quote the office has a way for,
 * each under its line on this quote, so that a way found again on a new version is kept under that version's line from
 * then on. `change` is the screen's lines' way, its circuits' or both; a way said as `undefined` is the plan's own for
 * that one, and `null` the plan's own for both.
 */
export function cablingWith(lines: readonly WiringLine[], kept: readonly ScreenCabling[] | undefined, line: string, change: WiringAsk | null): ScreenCabling[] {
  const heads = screensOn(lines).map((s) => s.head)
  const office = officeCabling(lines, kept)
  return heads.flatMap((h, i) => {
    const way: WiringAsk = h.id === line ? (change ? { ...office[i], ...change } : {}) : (office[i] ?? {})
    if (!way.data && !way.power) return []
    const alike = heads.map((x) => builtAs(x.screen) === builtAs(h.screen))
    return [
      {
        line: h.id,
        panel: h.screen.panel,
        cols: h.screen.cols,
        rows: h.screen.rows,
        stands: h.screen.stands,
        nth: alike.slice(0, i + 1).filter(Boolean).length,
        like: alike.filter(Boolean).length,
        of: heads.length,
        ...(way.data ? { data: way.data } : {}),
        ...(way.power ? { power: way.power } : {}),
      },
    ]
  })
}

/**
 * The wiring plan of every LED screen on a quote, in the quote's order. Each is cabled the way the office has it
 * (`kept`, the job's, ADR 0217), else the way the plan takes for it, unless `asks` says another for that screen on this
 * copy: by its line, and its place among the quote's screens from 0.
 */
export function quoteWiring(
  lines: readonly WiringLine[],
  models: readonly ScreenProduct[],
  asks: (head: WiringLine, at: number) => WiringAsk | undefined = () => undefined,
  kept?: readonly ScreenCabling[]
): WiringSheet[] {
  const office = officeCabling(lines, kept)
  return screensOn(lines).map(({ head, had }, at) => {
    const own = asks(head, at)
    return wiringSheet(head, had, models, { data: own?.data ?? office[at]?.data, power: own?.power ?? office[at]?.power }, office[at])
  })
}

/**
 * The most panels a plan is worked out and drawn for, over every screen on its line. It is several times the biggest
 * screen anybody hires (26 m by 10 m of half-metre panels is 1,040), and what keeps a slip on the quote, 400 across for
 * 40, from stalling a phone or the server: the builder lets a screen be 400 by 200, which is a second and a half of sums
 * and three megabytes of drawing.
 */
export const MOST_WIRED_PANELS = 10_000

/**
 * One screen's wiring plan, from its line on the quote and the products on the lines under it: cabled as `ask` says, and
 * saying the way the office has it (`office`) where that isn't what is drawn.
 */
export function wiringSheet(head: Head, had: ReadonlySet<string>, models: readonly ScreenProduct[], ask: WiringAsk = {}, office: WiringAsk = {}): WiringSheet {
  const cabled = { data: null, power: null }
  const panels = head.screen.cols * head.screen.rows * Math.max(1, head.qty)
  if (panels > MOST_WIRED_PANELS)
    return { id: head.id, title: head.what, wide: 0, facts: [], warns: [`At ${num(panels)} panels this is more than a wiring plan is drawn for, which is ${num(MOST_WIRED_PANELS)}. Check the screen's size on the quote.`], screens: [], notes: [], cabled }
  const kept = keptPlan(head.screen, head.qty, had, models)
  if (!kept)
    return { id: head.id, title: head.what, wide: 0, facts: [], warns: ["Its panel isn't in the stock list with a size any more, so its wiring can't be drawn. Open the screen on the quote and choose its panel again."], screens: [], notes: [], cabled }
  const w = kept.plan.wires
  return { id: head.id, title: head.what, ...sheetOf(w, screenWiring(w, ask), nameWithLength(kept.panel), kept.panel.panel!, kept.off, office) }
}

/** A way of cabling in a sentence, after "cabled". A side is said both ways, since it is the thing to get wrong. */
const cabledSays = (from: CabledFrom, what: 'lines' | 'circuits') =>
  from === 'fewest' ? `in the fewest ${what}` : from === 'left' ? "from the left as it's drawn (the audience's right)" : from === 'right' ? "from the right as it's drawn (the audience's left)" : `from the ${from}`

function sheetOf(
  w: PlanWires,
  wiring: ScreenWiring,
  panel: string,
  size: { widthMm: number; heightMm: number },
  off: readonly ScreenPart[],
  office: WiringAsk
): Pick<WiringSheet, 'facts' | 'warns' | 'screens' | 'notes' | 'wide' | 'cabled'> {
  const cell = cellOf(size.widthMm, size.heightMm)
  const several = w.count > 1
  const each = several ? ' a screen' : ''
  const first = wiring.screens[0]!
  const lines = first.parts.reduce((n, p) => n + p.lines.length, 0)
  const circuits = first.circuits.length
  const undrawn = !!w.picture && first.parts.some((p) => !p.lines.length)
  /** A backup is asked for and drawn: not where the processor has no second port for it. */
  const backed = first.parts.some((p) => p.lines.some((l) => l.back))
  const boxName = w.byFibre ? 'converter' : w.can?.box ? `${w.can.box.name} box` : ''
  const boxSays = (b: WiredBox, backup = false) => `${backup && w.byFibre ? 'backup ' : ''}${boxName} ${num(b.n)}, output ${num(b.out)}`
  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  const distros = w.distro?.ways ? Math.max(1, w.distro.qty) : 0
  /** How the lines and the circuits that are drawn are cabled. */
  const data = lines && !undrawn ? wiring.data : null
  const power = circuits ? wiring.power : null
  /** The runs that start or end away from the screen's edge, said where a way leaves any: the plan takes a way that leaves none where it can. */
  const offEdge = (c: NonNullable<ScreenWiring['data']>) => (c.off ? ` ${c.off === c.runs ? 'Each starts or ends' : `${num(c.off)} of them ${c.off === 1 ? 'starts or ends' : 'start or end'}`} away from the screen's edge.` : '')
  /**
   * The office's way, said where another is drawn (ADR 0217): on a copy somebody asked another way of, on paper too,
   * so that a way tried on site is never taken for the one the office settled. Not where the office's can't be cabled:
   * the warning says that.
   */
  const officeHas = (c: NonNullable<ScreenWiring['data']>, has: CabledFrom | undefined, what: 'lines' | 'circuits') =>
    has && has !== c.from && c.cant?.from !== has ? ` The office has them cabled ${cabledSays(has, what)}.` : ''
  /** "in whole columns", where there is more than one run and each is. */
  const inWhole = (c: NonNullable<ScreenWiring['data']>, runs: number) => (c.whole && runs > 1 ? `${c.from === 'fewest' ? ',' : ''} in whole ${c.whole}` : '')

  const facts = [`${num(w.cols)} ${w.cols === 1 ? 'panel' : 'panels'} across by ${num(w.rows)} down of ${panel}: ${plural(w.cols * w.rows, 'panel')}${several ? `, and ${num(w.count)} screens like it` : ''}.`]
  if (data)
    facts.push(
      `${plural(lines, 'data line')}${each} from ${w.processor ? `${num(wiring.units)} × ${w.processor}` : 'the processor'}${w.byFibre ? `, by fibre${w.converter ? ` through ${w.converter}` : ''}` : ''}${
        backed ? `, ${lines === 1 && !several ? 'with a backup' : 'each with a backup'}` : ''
      }${usualShow(w.show) ? '' : `, counted for ${showWords(w.show)}`}.${data.runs < data.counted ? ` That is ${num(data.counted - data.runs)} fewer than the quote counts.` : ''} Cabled ${cabledSays(data.from, 'lines')}${inWhole(
        data,
        lines
      )}: no line has more than ${plural(wiring.mostOnLine, 'panel')}.${offEdge(data)}${officeHas(data, office.data, 'lines')}`
    )
  if (power) {
    /** Why it is more circuits than the fewest: so that each is whole columns or rows, or stops where its own column or row does. */
    const sake = power.whole ? `no ${power.whole === 'columns' ? 'column' : 'row'} is split between two` : `none runs on from one ${power.from === 'left' || power.from === 'right' ? 'row' : 'column'} into the next`
    facts.push(
      `${plural(circuits, 'power circuit')} of 16 A${each}${w.distro && !off.includes('distro') ? ` from ${num(w.distro.qty)} × ${w.distro.name}` : ''}.${
        wiring.circuitsOver ? ` That is ${num(wiring.circuitsOver)} more than the fewest, so that ${sake}.` : ''
      } Cabled ${cabledSays(power.from, 'circuits')}${inWhole(power, circuits)}: none feeds more than ${plural(wiring.mostOnCircuit, 'panel')}.${offEdge(power)}${officeHas(power, office.power, 'circuits')}`
    )
  }

  const warns: string[] = []
  if (!w.picture) warns.push("The panel's pixels aren't on its product, so its data lines can't be drawn. Add them on the quote, in the screen builder.")
  else if (undrawn) warns.push('One panel alone is more than a data line carries, so its data lines can\'t be drawn.')
  else if (!w.can) warns.push(`${w.processor ? `${w.processor} isn't a processor with figures known here` : 'No processor here has figures to count by'}, so the lines are laid at ${num(w.perLine)} pixels each and numbered in turn. Check them against the processor.`)
  else if (off.includes('processor') && w.processor) warns.push(`The quote has no processor for this screen. The ports are as ${num(wiring.units)} × ${w.processor} would carry them.`)
  if (w.backed && lines && !undrawn && !backed) warns.push(`${w.processor ?? 'The processor'} has one port, so no backup is drawn: a backup wants a second port to go back into.`)
  // A way that was asked for and its processor hasn't the ports for, and one that takes more lines than the quote has cables for.
  if (data?.cant)
    warns.push(
      `Cabled ${cabledSays(data.cant.from, 'lines')} this would take ${data.cant.runs ? `${plural(data.cant.runs, 'data line')}${each}, more than` : 'more data lines than'} ${w.processor ?? 'the processor'} has ports for. It's drawn ${cabledSays(
        data.from,
        'lines'
      )}.`
    )
  else if (data && data.runs > data.counted) {
    const over = data.runs - data.counted
    warns.push(`Cabled ${cabledSays(data.from, 'lines')} this takes ${num(over)} more data ${over === 1 ? 'line' : 'lines'}${each} than the quote counts its cables for. Add what ${over === 1 ? 'it takes' : 'they take'} to the quote, or cable it another way.`)
  }
  if (!w.panelW) warns.push("The panel's power isn't on its product, so its circuits can't be drawn.")
  else if (!w.distro || off.includes('distro')) warns.push('The quote has no power distro for this screen, so each circuit is numbered and not given a way.')
  else if (!w.distro.ways) warns.push(`${w.distro.name} doesn't say its ways in its name, so each circuit is numbered and not given a way.`)
  else if (wiring.waysShort)
    warns.push(
      // The distros on a quote are counted for the fewest circuits, so only a way that takes more comes short of them.
      `Cabled ${cabledSays(power?.from ?? 'fewest', 'circuits')} this takes ${plural(circuits * w.count, 'circuit')}, and ${num(w.distro.qty)} × ${w.distro.name} has ${plural(w.distro.ways * Math.max(1, w.distro.qty), 'way')}: each is numbered and not given a way. Cable it another way, or change the distro on the quote.`
    )

  const ways = !!w.distro?.ways && !off.includes('distro') && !wiring.waysShort
  const screens = wiring.screens.map((screen, i): WiringScreen => {
    const drawn = screen.parts.some((p) => p.lines.length) && !undrawn
    const split = screen.parts.length > 1
    const which = several ? `Screen ${num(i + 1)} of ${num(w.count)}, from` : 'The screen from'
    return {
      name: several ? `Screen ${num(i + 1)} of ${num(w.count)}` : null,
      data: drawn
        ? {
            figure: {
              svg: draw(
                w.cols,
                w.rows,
                cell,
                screen.parts.flatMap((p) => p.lines.map((l) => ({ mark: String(l.port), ...(l.back ? { end: String(l.back) } : {}), panels: l.panels }))),
                screen.parts,
                `${which} behind: its ${plural(screen.parts.reduce((n, p) => n + p.lines.length, 0), 'data line')}, each from its first panel to its last. The list after it says the same.`
              ),
              key: `${BEHIND} A ring is a line's first panel, with its port. ${backed ? 'A square is its last, with the port its backup goes back into.' : 'An arrowhead is its last.'}${split ? ' A heavy outline is what one processor drives.' : ''}`,
            },
            groups: screen.parts.map((p) => ({
              title:
                wiring.units > 1
                  ? `Processor ${num(p.unit)} of ${num(wiring.units)}${split ? `: ${[p.cols < w.cols ? span(p.col, p.cols, 'column', 'columns') : '', p.rows < w.rows ? span(p.row, p.rows, 'row', 'rows') : ''].filter(Boolean).join(', ')}` : ''}`
                  : null,
              runs: p.lines.map((l) => ({
                label: `Port ${num(l.port)}`,
                says: `${plural(l.panels.length, 'panel')}: ${reach(l.panels)}`,
                also: [
                  ...(l.box ? [`${capital(boxSays(l.box))}`] : []),
                  ...(l.back ? [`Backup into port ${num(l.back)}${l.backBox ? `, ${boxSays(l.backBox, true)}` : ''}`] : []),
                ],
              })),
            })),
          }
        : null,
      power: screen.circuits.length
        ? {
            figure: {
              svg: draw(
                w.cols,
                w.rows,
                cell,
                screen.circuits.map((c) => ({ mark: ways && c.way ? (distros > 1 ? `${c.way.distro}.${c.way.way}` : String(c.way.way)) : String(c.n), panels: c.panels })),
                [],
                `${which} behind: its ${plural(screen.circuits.length, 'power circuit')}, each from its first panel to its last. The list after it says the same.`
              ),
              key: `${BEHIND} A ring is a circuit's first panel, with ${ways ? (distros > 1 ? 'its distro and its way on it' : 'its way on the distro') : 'its number'}. An arrowhead is its last.`,
            },
            groups: [
              {
                title: null,
                runs: screen.circuits.map((c) => ({
                  label: ways && c.way ? (distros > 1 ? `Distro ${num(c.way.distro)}, way ${num(c.way.way)}` : `Way ${num(c.way.way)}`) : `Circuit ${num(c.n)}`,
                  says: `${plural(c.panels.length, 'panel')}, ${num(c.watts)} W at most: ${reach(c.panels)}`,
                  also: [],
                })),
              },
            ],
          }
        : null,
    }
  })

  /** Where a run cabled from an edge starts: the end a screen's cables come from says why. */
  const startsAt = (from: Exclude<CabledFrom, 'fewest'>) =>
    from === 'left'
      ? "the left as it's drawn, which is the audience's right"
      : from === 'right'
        ? "the right as it's drawn, which is the audience's left"
        : `the ${from}${from === (w.stands === 'ground' ? 'bottom' : 'top') ? (from === 'top' ? ", where a hung screen's cables come down" : ", where a ground-stacked screen's cables come along the floor") : ''}`
  /** Where the runs of a kind start: at the edge they're cabled from, every one unless some are said to start further in. */
  const starts = (what: string, c: NonNullable<ScreenWiring['data']>, runs: number, fewest: string) =>
    c.from === 'fewest'
      ? `${fewest}, whichever way each then runs.`
      : c.startsIn
        ? `The ${what}s are cabled from ${startsAt(c.from)}: ${num(c.startsIn)} of ${several ? "each screen's" : 'the'} ${num(runs)} ${c.startsIn === 1 ? 'starts' : 'start'} further in.`
        : `Every ${what} starts at ${startsAt(c.from)}.`
  const notes = ["It's drawn from behind, as you stand to cable it: the audience's left is on your right. Columns are counted from the audience's left, rows from the top."]
  if (data && power && data.from === power.from && !data.startsIn && !power.startsIn) notes.push(starts('line and circuit', data, lines, 'The lines and the circuits are the fewest that carry the screen'))
  else {
    if (data) notes.push(starts('data line', data, lines, 'The data lines are the fewest the processor carries the screen in'))
    if (power) notes.push(starts('power circuit', power, circuits, 'The power circuits are the fewest that feed the screen'))
  }
  if (lines && !undrawn) {
    notes.push("The ports are a suggestion, taken in order with none left idle: cable it this way and lay the processor's screen out to match, or cable it to the layout the processor already has.")
    if (backed) notes.push("A backup runs from a line's last panel back into a second port, which takes over if the first feed fails.")
    if (w.byFibre) notes.push("Wipe each fibre's end with alcohol before it goes in, and plug it no more often than the job needs: NovaStar rates an optical module for 200 plug-ins.")
    notes.push(`The lines are counted for ${showWords(w.show)}: a faster frame rate or a deeper colour may be more than they carry.`)
  }
  if (circuits) notes.push(`A circuit is 16 A loaded to four fifths: ${num(Math.round(CIRCUIT_W))} W at most.`)
  notes.push("It's a first pass to cable from: the links between panels and the mains cables aren't counted, and it is not an electrical check.")
  const choice = (c: ScreenWiring['data'], has: CabledFrom | undefined): WiringChoice | null => (c ? { from: c.from, suggested: c.suggested, ...(has ? { office: has } : {}) } : null)
  return { facts, warns, screens, notes, wide: screens.some((x) => x.data || x.power) ? LEFT + w.cols * cell[0] + LEFT : 0, cabled: { data: choice(data, office.data), power: choice(power, office.power) } }
}
