import { dsColor, HOLDING, LOGO_SVG, quoteToWire, type QuoteLine } from '@sh/shared'
import type { CabledFrom, WiringAsk, WiringChoice, WiringGroup, WiringSheet } from '@sh/shared/led-wiring'
import type { Queryable } from '../db.ts'
import { quotesOf } from '../finance/store.ts'
import { getProject } from '../projects/store.ts'
import { liveModels } from '../stock/store.ts'
import { CSS, h, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'
import { SHEET_CSS } from './sheet.ts'
import { getCall, offersForCall } from './store.ts'

/**
 * The wiring plan of the LED screens on a job's quote, on a person's private link beside their call sheet:
 * /f/<token>/sheet/<call>/wiring (ADR 0212). For whoever the call sheet is for, and only while it is (ADR 0021).
 *
 * A freelancer's phone, and any phone that isn't sent quotes (ADR 0042), holds nothing to draw the plan from. So it is
 * drawn here, from the quote as it stands, by the same code that draws it in the app (led-wiring.ts): the screen's
 * shape and what feeds it, and never a price.
 *
 * Each screen's data lines and power circuits are cabled the way the office has them, which is kept with the job (ADR
 * 0217), or with none the way the plan takes for them. This person can ask for another way on their own copy, for when
 * something changes on site (ADR 0214): the page has no script, so the two choices are a form that draws the page
 * again, and what was asked is in the address alone (`data1=left&power1=fewest`, the screens counted from 1).
 */

/** The lines of the quote a job's screens are wired from; none where it has no quote. */
async function linesToWire(q: Queryable, projectId: string): Promise<readonly QuoteLine[]> {
  return quoteToWire(await quotesOf(q, projectId))?.lines ?? []
}

/**
 * How many LED screens the job of a call has on its quote, a line of two counting as two: what the call sheet shows its
 * link by. It reads the quote and works nothing out.
 */
export async function screensOfCall(q: Queryable, callId: string): Promise<number> {
  const call = await getCall(q, callId)
  return call?.projectId ? (await linesToWire(q, call.projectId)).reduce((n, l) => n + (l.screen ? Math.max(1, l.qty) : 0), 0) : 0
}

export interface WiringPage {
  job: string
  sheets: WiringSheet[]
  /** The ways this person asked for, each screen's in turn: nothing where the page is as it opens. */
  asks: WiringAsk[]
  /** The five ways a screen is cabled, each with the words a choice names it by. */
  ways: readonly (readonly [CabledFrom, string])[]
  /**
   * What a choice's list marks a way with, the way a copy opens on, and whether the office has a way of its own for a
   * screen: the plan's own words for them (led-wiring.ts), carried here since its sums come in only once a plan is drawn.
   */
  says: { mark: (from: CabledFrom, c: WiringChoice) => string; opensOn: (c: WiringChoice) => CabledFrom; officeHasWay: (s: WiringSheet) => boolean }
}

/**
 * A call's wiring plan for one of the people on it; nothing where the sheet isn't theirs or the job has no screen.
 * `said` is the address's own words for how each screen is cabled: anything that isn't one of the five ways is no choice.
 */
export async function wiringFor(q: Queryable, personId: string, callId: string, said: URLSearchParams): Promise<WiringPage | undefined> {
  const call = await getCall(q, callId)
  if (!call || call.status !== 'open' || !call.projectId) return undefined
  if (!(await offersForCall(q, call.id)).some((o) => o.personId === personId && HOLDING.includes(o.status))) return undefined
  const project = await getProject(q, call.projectId)
  const lines = project ? await linesToWire(q, project.id) : []
  if (!project || !lines.some((l) => l.screen)) return undefined
  // The sums, and the solver they carry, come in only now: no other page of the server's loads them.
  const { quoteWiring, cabledFrom, cabledMark, opensOn, officeHasWay, CABLED_FROM, CABLED_LABEL } = await import('@sh/shared/led-wiring')
  const asks: WiringAsk[] = []
  const sheets = quoteWiring(lines, await liveModels(q), (_, at) => (asks[at] = { data: cabledFrom(said.get(`data${at + 1}`)), power: cabledFrom(said.get(`power${at + 1}`)) }), project.cabled)
  return { job: project.name, sheets, asks, ways: CABLED_FROM.map((from) => [from, CABLED_LABEL[from]] as const), says: { mark: cabledMark, opensOn, officeHasWay } }
}

/** A list is open while it's short enough to read at a glance, and folded behind its count when it's long: as in the app (WiringPlan.tsx). */
const OPEN_UP_TO = 12

/**
 * Something folded on the screen, and written again for paper: a page with no script can't open what's folded when it's
 * printed, and a plan printed without its lists would be worse than none. The page shows one or the other.
 */
const folded = (summary: string, body: string, open = false) => `<details class="wire-words"${open ? ' open' : ''}><summary>${h(summary)}</summary>${body}</details><div class="wire-paper">${body}</div>`

function runs(groups: readonly WiringGroup[], what: 'line' | 'circuit'): string {
  const count = groups.reduce((n, g) => n + g.runs.length, 0)
  return folded(
    `Each ${what} in words (${count.toLocaleString('en-IE')})`,
    groups
      .map(
        (g) =>
          `${g.title ? `<p class="wire-unit">${h(g.title)}</p>` : ''}<ul class="wire-runs">${g.runs
            .map((r) => `<li><b>${h(r.label)}</b><span>${h(r.says)}</span>${r.also.map((a) => `<small>${h(a)}</small>`).join('')}</li>`)
            .join('')}</ul>`
      )
      .join(''),
    count <= OPEN_UP_TO
  )
}

// The drawing is the shared code's own string of SVG, every word in it escaped there.
const figure = (title: string, f: { svg: string; key: string }, groups: readonly WiringGroup[], what: 'line' | 'circuit') =>
  `<div class="wire-part-of"><h3>${h(title)}</h3><figure class="wire-figure"><div class="wire-scroll" tabindex="0" role="group" aria-label="${h(title)}, drawn">${f.svg}</div><figcaption>${h(f.key)}</figcaption></figure>${runs(groups, what)}</div>`

export function renderWiring(w: WiringPage, base: string, callId: string, wiringCss: string, paper: string): string {
  const sheet = `${h(base)}/sheet/${encodeURIComponent(callId)}`
  /** What every other screen was asked for, which one screen's form and its way back carry along. */
  const others = (but: number): [string, CabledFrom][] =>
    w.asks.flatMap((a, i) => (i === but ? [] : [...(a.data ? [[`data${i + 1}`, a.data] as [string, CabledFrom]] : []), ...(a.power ? [[`power${i + 1}`, a.power] as [string, CabledFrom]] : [])]))
  const pick = (name: string, label: string, c: WiringChoice) =>
    `<label>${label}<select name="${name}">${w.ways.map(([from, says]) => `<option value="${h(from)}"${from === c.from ? ' selected' : ''}>${h(says)}${h(w.says.mark(from, c))}</option>`).join('')}</select></label>`
  /**
   * One screen's two choices: a form that draws the page again where it stood. Its way back is there while either isn't
   * the way the page opens on (the office's, else the plan's own), one that was asked for and can't be cabled included,
   * since its warning stays until then. It sits under the screen's name and before the facts, as on the office's card,
   * where a choice changes what comes after it.
   */
  const choices = (s: WiringSheet, i: number) => {
    if (!s.cabled.data && !s.cabled.power) return ''
    const asked = w.asks[i]
    const differs = (way: CabledFrom | undefined, c: WiringChoice | null) => !!way && !!c && way !== w.says.opensOn(c)
    const changed = differs(asked?.data, s.cabled.data) || differs(asked?.power, s.cabled.power)
    const kept = others(i)
    const back = `${sheet}/wiring${kept.length ? `?${kept.map(([k, v]) => `${k}=${h(v)}`).join('&amp;')}` : ''}#screen-${i + 1}`
    return `<form class="wire-ways" method="get" action="${sheet}/wiring#screen-${i + 1}">${kept.map(([k, v]) => `<input type="hidden" name="${k}" value="${h(v)}">`).join('')}${
      s.cabled.data ? pick(`data${i + 1}`, 'Data cabled', s.cabled.data) : ''
    }${s.cabled.power ? pick(`power${i + 1}`, 'Power cabled', s.cabled.power) : ''}<button type="submit">Draw it this way</button><p class="small">Left and right are as it's drawn, from behind. It opens as the office has it: another way is on this copy only, and isn't kept.</p>${
      changed ? `<a class="sheet-link" href="${back}">${w.says.officeHasWay(s) ? "Back to the office's cabling" : 'Back to the suggested cabling'} ›</a>` : ''
    }</form>`
  }
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>Wiring plan: ${h(w.job)}</title>
<style>${CSS}${SHEET_CSS}${wiringCss}${WIRING_PAGE_CSS}@page{size:${paper};margin:12mm}</style>
</head>
<body>
<main class="sheet wiring">
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><small>Wiring plan</small></div></header>
  <a class="back" href="${sheet}">‹ Call sheet</a>
  <section class="head">
    <h1>${h(w.job)}</h1>
    <p class="small">${w.sheets.reduce((n, s) => n + Math.max(1, s.screens.length), 0) > 1 ? 'The LED screens' : 'The LED screen'} on this job, each data line with its port and each power circuit with its way.</p>
  </section>
  ${w.sheets
    .map(
      (s, i) => `<section class="wire-sheet" id="screen-${i + 1}" aria-label="${h(s.title)}">
    <h2>${h(s.title)}</h2>
    ${choices(s, i)}
    ${s.facts.map((f) => `<p>${h(f)}</p>`).join('')}
    ${s.warns.map((x) => `<p class="flash warn">${h(x)}</p>`).join('')}
    ${s.screens
      .map(
        (screen) =>
          `${screen.data ? figure(`${screen.name ? `${screen.name}: ` : ''}Data lines`, screen.data.figure, screen.data.groups, 'line') : ''}${
            screen.power ? figure(`${screen.name ? `${screen.name}: ` : ''}Power`, screen.power.figure, screen.power.groups, 'circuit') : ''
          }`
      )
      .join('')}
    ${s.notes.length ? folded('How to read it', `<ul class="wire-notes">${s.notes.map((n) => `<li>${h(n)}</li>`).join('')}</ul>`) : ''}
  </section>`
    )
    .join('')}
  <footer>
    <span>This plan shows the quote as the office has it as you open it: open it again on the day for any changes.</span>
    ${keepLine(base, 'answer for you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const runColours = (theme: 'light' | 'dark') => `--wire-1:${dsColor[theme].chart.series[1]};--wire-2:${dsColor[theme].chart.series[2]};--wire-3:${dsColor[theme].chart.series[3]}`

/**
 * The page around the drawing, in the call sheet's own look. The three run colours are the design system's series
 * colours, taken in turn so that two runs side by side part: which is which is said by its number.
 */
const WIRING_PAGE_CSS = `
:root{${runColours('light')}}
@media (prefers-color-scheme:dark){:root{${runColours('dark')}}}
@media print{:root{${runColours('light')}}}
main.wiring{max-width:880px}
.wiring .small{margin:0;color:var(--muted)}
.wiring h3{margin:0;font-size:1rem}
.wiring .wire-part-of{display:grid;gap:8px;min-width:0}
.wiring .wire-figure{margin:0;display:grid;gap:8px;min-width:0}
.wiring figcaption,.wiring .wire-runs small,.wiring .wire-notes{color:var(--muted);font-size:.875rem}
.wiring .wire-unit{font-weight:600;margin:8px 0 4px}
.wiring .wire-runs{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 12px;font-variant-numeric:tabular-nums}
.wiring .wire-runs li{display:grid;grid-template-columns:subgrid;grid-column:1/-1}
.wiring .wire-runs li>b{grid-column:1;grid-row:1/span 3}
.wiring .wire-runs li>span,.wiring .wire-runs li>small{grid-column:2}
.wiring .wire-notes{margin:0;padding-left:1.1em;display:grid;gap:4px}
.wiring .wire-ways{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:8px 12px;align-items:end;min-width:0}
.wiring .wire-ways label{color:var(--muted);min-width:0}
.wiring .wire-ways>:is(.small,button,.sheet-link){grid-column:1/-1;justify-self:start}
.wiring .wire-ways .sheet-link{display:inline-flex;align-items:center;min-height:44px}
.wiring .wire-paper{display:none}
@media print{
  .wiring .wire-ways,.wiring details.wire-words{display:none}
  main.wiring,.wiring .wire-paper,.wiring section.wire-sheet,.wiring .wire-part-of,.wiring .wire-figure,.wiring .wire-notes{display:block}
  .wiring section.wire-sheet{break-inside:auto;border:0;padding:0;background:none}
  main.wiring>*+*,.wiring section.wire-sheet>*+*{margin-top:12px}
  .wiring .wire-part-of>*+*,.wiring .wire-figure>*+*,.wiring .wire-notes li+li{margin-top:6px}
  .wiring .wire-figure,.wiring .wire-runs li{break-inside:avoid}
  .wiring h2,.wiring h3,.wiring .wire-unit{break-after:avoid}
}
`
