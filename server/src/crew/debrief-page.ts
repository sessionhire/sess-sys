import { DEBRIEF_ANSWER_LENGTH, DEBRIEF_QUESTIONS, LOGO_SVG, spanLabel, wentToPlan, type Debrief, type OfficeDetails } from '@sh/shared'
import { CSS, flash, h, officeBlock, REFUSED, titled, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'

/**
 * A job's debrief from the crew chief's own link, /f/<token>/debrief/<job>
 * (ADR 0257, step 3): the same three questions the job's page asks staff,
 * for whoever ran the day for the office, the contact on the day. Their
 * page offers it from the job's last day until a month after; it is never
 * sent to them. Plain forms, no script, like the rest of their page.
 */

/** A job the link's person can say how it went of: one they ran the day on. */
export interface LinkDebriefJob {
  id: string
  name: string
  span: { start: string; end: string }
  /** Theirs, once written. */
  mine?: Debrief
}

export interface DebriefPage {
  base: string
  job: LinkDebriefJob
  today: string
  office?: OfficeDetails | null
  flash?: { ok: boolean; text: string }
  /** What a refused post typed (rule 11), drawn back into the form. */
  kept?: URLSearchParams
}

/** Their page's section: each job they ran the day on that's over, with the way to say how it went or change what they said. */
export function debriefsBlock(base: string, jobs: readonly LinkDebriefJob[], today: string): string {
  if (!jobs.length) return ''
  const line = (j: LinkDebriefJob) =>
    `<a class="sheet-link${j.mine ? ' done' : ''}" href="${h(base)}/debrief/${encodeURIComponent(j.id)}">${
      j.mine ? `${h(j.name)} <small class="inline">${wentToPlan(j.mine) ? 'All went to plan' : 'Said'} · Change ›</small>` : `Say how ${h(j.name)} went ›`
    }<small>${h(spanLabel(j.span, today))}</small></a>`
  return `<section id="debriefs">
    <h2>How it went</h2>
    ${jobs.map(line).join('\n    ')}
    <p class="small">You ran the day for us. Three questions, so the next crew and the next quote know: the office reads it, not the rest of the crew.</p>
  </section>`
}

export function renderDebrief(d: DebriefPage): string {
  const k = d.kept
  const mine = d.job.mine
  const value = (key: (typeof DEBRIEF_QUESTIONS)[number]['key']) => (k ? (k.get(key) ?? '') : (mine?.[key] ?? ''))
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${h(titled(`Session Hire: how ${d.job.name} went`, d.flash))}</title>
<style>${CSS}${DEBRIEF_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>How ${h(d.job.name)} went</h1><small>${h(spanLabel(d.job.span, d.today))}</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  ${d.flash ? flash(d.flash) : ''}
  <section id="debrief">
    <form method="post" action="${h(d.base)}/debrief/${encodeURIComponent(d.job.id)}#${REFUSED}">
      ${DEBRIEF_QUESTIONS.map(
        (q) =>
          `<label>${h(q.ask)} <small class="hint">${h(q.hint)}</small><textarea name="${q.key}" rows="3" maxlength="${DEBRIEF_ANSWER_LENGTH}">${h(value(q.key))}</textarea></label>`,
      ).join('\n      ')}
      <button class="yes" name="answer" value="save">${mine ? 'Save changes' : 'Save debrief'}</button>
      ${mine ? '' : '<button name="answer" value="plan">It all went to plan</button>'}
    </form>
    <p class="small">${mine ? 'Saved. You can change it here until a month after the job.' : 'Leave any you have nothing for. It goes to the office and to the job, for next time.'}</p>
  </section>
  <footer>
    ${keepLine(d.base, 'answer as you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const DEBRIEF_CSS = `
#debrief form{display:grid;gap:12px}
#debrief label{font-weight:600}
#debrief .hint{display:block;font-weight:400;color:var(--muted)}
`
