import { dayLabel, irishClock, LOGO_SVG, shortOf, spanLabel, type OfficeDetails } from '@sh/shared'
import type { LinkLoadOutJob, LoadOutLine } from '../load-outs/store.ts'
import { CSS, flash, h, officeBlock, REFUSED, titled, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'

/**
 * A job's load-out check from the crew chief's own link, /f/<token>/loadout/<job> (ADR 0302): what the job has with it,
 * a product a line, to check the van against before it leaves the venue. Each line is answered: ticked as on the van, or
 * given how many aren't. Nothing is ticked for them, so a line nobody looked at can't pass as checked. Plain forms, no
 * script, like the rest of their page.
 */

const pieces = (n: number) => `${n} ${n === 1 ? 'piece' : 'pieces'}`
const irishDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })

/** What a check said, in a line: "All 42 pieces on the van" or "2 of 42 pieces not on the van". */
export const loadOutSaid = (l: { pieces: number; short: { qty: number }[] }) => {
  const short = shortOf(l)
  return short ? `${short} of ${pieces(l.pieces)} not on the van` : `All ${pieces(l.pieces)} on the van`
}

/** Their page's section: each job whose van they can check now, or what was said of one checked. */
export function loadOutsBlock(base: string, jobs: readonly LinkLoadOutJob[], today: string): string {
  if (!jobs.length) return ''
  const line = (j: LinkLoadOutJob) =>
    `<a class="sheet-link${j.checked ? ' done' : ''}" href="${h(base)}/loadout/${encodeURIComponent(j.id)}">${
      j.checked ? `${h(j.name)} <small class="inline">Checked · ${h(loadOutSaid(j.checked))} ›</small>` : `Check the van at the load-out of ${h(j.name)} ›`
    }<small>${h(spanLabel(j.span, today))}</small></a>`
  return `<section id="loadouts">
    <h2>Load-out</h2>
    ${jobs.map(line).join('\n    ')}
    <p class="small">Before the van leaves the venue: the job's kit, line by line. What isn't on the van goes to the warehouse as missing, while it can still be looked for.</p>
  </section>`
}

export interface LoadOutPage {
  base: string
  job: LinkLoadOutJob
  /** What the job has with it; not asked for once it's checked. */
  lines: readonly LoadOutLine[]
  today: string
  office?: OfficeDetails | null
  /** Who checked it, once checked, and what each short product is called. */
  checkedBy?: string
  shortNames?: readonly { name: string; qty: number }[]
  flash?: { ok: boolean; text: string }
  /** What a refused post answered (rule 11), drawn back into the form. */
  kept?: URLSearchParams
}

export function renderLoadOut(d: LoadOutPage): string {
  const done = d.job.checked
  const total = d.lines.reduce((n, l) => n + l.qty, 0)
  const k = d.kept
  const ticked = new Set(k?.getAll('on') ?? [])
  const gone = (id: string) => (k?.get(`gone.${id}`) ?? '').trim()
  // After a refusal, the lines still to answer are marked, and the page lands on the first.
  const open = (l: LoadOutLine) => !!k && !ticked.has(l.modelId) && !gone(l.modelId)
  const firstOpen = k ? d.lines.find(open)?.modelId : undefined
  const line = (l: LoadOutLine) => `<li class="lo-line${open(l) ? ' todo' : ''}"${l.modelId === firstOpen ? ' id="lo-first"' : ''}>
        <label class="lo-on"><input type="checkbox" name="on" value="${h(l.modelId)}"${ticked.has(l.modelId) ? ' checked' : ''}> <span><b>${l.qty} ×</b> ${h(l.name)}</span></label>
        <label class="lo-gone">Not on the van <input type="number" name="gone.${h(l.modelId)}" min="0" max="${l.qty}" inputmode="numeric" placeholder="0" value="${h(gone(l.modelId))}"></label>
      </li>`
  const body = done
    ? `<section id="loadout">
    <p class="lo-said ${done.short.length ? 'bad' : 'ok'}"><b>${h(loadOutSaid(done))}.</b> Checked${d.checkedBy ? ` by ${h(d.checkedBy)}` : ''}, ${h(dayLabel(irishDay(done.savedAt), d.today))} at ${h(irishClock(new Date(done.savedAt)))}.</p>
    ${
      d.shortNames?.length
        ? `<ul class="lo-short">${d.shortNames.map((s) => `<li>${s.qty} × ${h(s.name)}</li>`).join('')}</ul>
    <p class="small">The warehouse has these as missing from the job. If one turns up, tell them, so it's taken off the list.</p>`
        : ''
    }
    <a class="sheet-link" href="${h(d.base)}/broken">Something else broken or missing? Tell the warehouse ›</a>
  </section>`
    : d.lines.length
      ? `<section id="loadout">
    <p>${h(pieces(total))} on our list for this job. Tick each line once it's on the van. Where some aren't, say how many.</p>
    <form method="post" action="${h(d.base)}/loadout/${encodeURIComponent(d.job.id)}#${firstOpen ? 'lo-first' : REFUSED}">
      <ul class="lo-list">
      ${d.lines.map(line).join('\n      ')}
      </ul>
      <button class="yes">The van's checked</button>
    </form>
    <p class="small">Checked once, with your name on it. Anything not on the van goes to the warehouse and the office as missing from the job.</p>
  </section>`
      : `<section id="loadout"><p class="empty">Nothing is out with this job on our list, so there's nothing to check the van against.</p></section>`
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${h(titled(`Session Hire: load-out of ${d.job.name}`, d.flash))}</title>
<style>${CSS}${LOAD_OUT_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>Load-out: ${h(d.job.name)}</h1><small>${h(spanLabel(d.job.span, d.today))}</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  ${d.flash ? flash(d.flash) : ''}
  ${body}
  <footer>
    ${keepLine(d.base, 'answer as you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const LOAD_OUT_CSS = `
.lo-list{list-style:none;margin:0 0 16px;padding:0}
.lo-line{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;padding:12px 0;border-bottom:1px solid var(--line)}
.lo-line.todo{border-left:4px solid var(--bad);padding-left:12px}
.lo-on{display:flex;align-items:center;gap:12px;flex:1 1 14rem;min-height:44px;font-weight:400}
.lo-on input{width:24px;height:24px;flex:none}
.lo-gone{display:flex;align-items:center;gap:8px;font-weight:400;color:var(--muted)}
.lo-gone input{width:4.5rem}
.lo-said.bad{color:var(--bad)}
.lo-short{margin:0 0 12px;padding-left:24px}
`
