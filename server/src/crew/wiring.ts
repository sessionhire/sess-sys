import { dsColor, HOLDING, LOGO_SVG, quoteToWire, type QuoteLine } from '@sh/shared'
import type { WiringGroup, WiringSheet } from '@sh/shared/led-wiring'
import type { Queryable } from '../db.ts'
import { quotesOf } from '../finance/store.ts'
import { getProject } from '../projects/store.ts'
import { liveModels } from '../stock/store.ts'
import { CSS, h } from './page.ts'
import { SHEET_CSS } from './sheet.ts'
import { getCall, offersForCall } from './store.ts'

/**
 * The wiring plan of the LED screens on a job's quote, on a person's private link beside their call sheet:
 * /f/<token>/sheet/<call>/wiring (ADR 0212). For whoever the call sheet is for, and only while it is (ADR 0021).
 *
 * A freelancer's phone, and any phone that isn't sent quotes (ADR 0042), holds nothing to draw the plan from. So it is
 * drawn here, from the quote as it stands, by the same code that draws it in the app (led-wiring.ts): the screen's
 * shape and what feeds it, and never a price.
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
  /** Drawn fed from the other end than each screen is taken to be. */
  turned: boolean
}

/** A call's wiring plan for one of the people on it; nothing where the sheet isn't theirs or the job has no screen. */
export async function wiringFor(q: Queryable, personId: string, callId: string, turned: boolean): Promise<WiringPage | undefined> {
  const call = await getCall(q, callId)
  if (!call || call.status !== 'open' || !call.projectId) return undefined
  if (!(await offersForCall(q, call.id)).some((o) => o.personId === personId && HOLDING.includes(o.status))) return undefined
  const project = await getProject(q, call.projectId)
  const lines = project ? await linesToWire(q, project.id) : []
  if (!project || !lines.some((l) => l.screen)) return undefined
  // The sums, and the solver they carry, come in only now: no other page of the server's loads them.
  const { quoteWiring } = await import('@sh/shared/led-wiring')
  return { job: project.name, sheets: quoteWiring(lines, await liveModels(q), turned), turned }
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
  // What the link turns it to: the end one screen isn't taken to be fed at, or with screens of both kinds, the other.
  const ends = new Set(w.sheets.map((s) => (w.turned ? s.fed : s.fed === 'top' ? 'bottom' : 'top')))
  const other = ends.size === 1 ? `the ${[...ends][0]}` : 'the other end'
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#ee3744">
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
      (s) => `<section class="wire-sheet" aria-label="${h(s.title)}">
    <h2>${h(s.title)}</h2>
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
  <p class="turn"><a class="sheet-link" href="${sheet}/wiring${w.turned ? '' : '?fed=other'}">${w.turned ? 'Back to how it was drawn ›' : `Draw it fed from ${other} ›`}</a></p>
  <footer>
    <span>This plan shows the quote as the office has it as you open it: open it again on the day for any changes.</span>
    <span>Keep this link to yourself: anyone with it can answer for you.</span>
  </footer>
</main>
</body>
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
.wiring .turn{margin:0}.wiring .turn .sheet-link{display:inline-flex;align-items:center;min-height:44px}
.wiring .wire-paper{display:none}
@media print{
  .wiring .turn,.wiring details.wire-words{display:none}
  main.wiring,.wiring .wire-paper,.wiring section.wire-sheet,.wiring .wire-part-of,.wiring .wire-figure,.wiring .wire-notes{display:block}
  .wiring section.wire-sheet{break-inside:auto;border:0;padding:0;background:none}
  main.wiring>*+*,.wiring section.wire-sheet>*+*{margin-top:12px}
  .wiring .wire-part-of>*+*,.wiring .wire-figure>*+*,.wiring .wire-notes li+li{margin-top:6px}
  .wiring .wire-figure,.wiring .wire-runs li{break-inside:avoid}
  .wiring h2,.wiring h3,.wiring .wire-unit{break-after:avoid}
}
`
