import { dayLabel, dsText, LOGO_SVG, newId, REPORT_KIND_ASKS, REPORT_KIND_LABELS, REPORT_KINDS, REPORT_LENGTH, REPORT_SHOTS, REPORT_STATE_LABELS, FILE_TYPES, SHOT_TYPES, type AppReport, type OfficeDetails } from '@sh/shared'
import { CSS, fieldError, flash, h, invalid, keepLine, landing, officeBlock, REFUSED, STATUS_BAR, titled, TEXT_SIZE_META, TEXT_SIZE_SCRIPT, sized } from './page.ts'

/**
 * A bug in the app, or an idea for it, from a freelancer's own page, /f/<token>/app (ADR 0317): which of the two, what it
 * is, and under it what they've sent before with where each is at. Plain forms, no script, like the rest of their page.
 */
export interface ReportsPage {
  base: string
  today: string
  /** What they've sent, newest first. */
  reports: AppReport[]
  /** Whether the server can keep files: without, the form has no place for screenshots. */
  files: boolean
  office?: OfficeDetails | null
  /** A message after a post; `field` puts a refusal where it's about, or above the form when it's about the whole of it ('form'). */
  flash?: { ok: boolean; text: string; field?: 'kind' | 'what' | 'shots' | 'form' }
  /** What a refused post typed (rule 11), drawn back into the form. */
  kept?: URLSearchParams
}

const dayOf = (at: string, today: string) => dayLabel(new Date(at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' }), today)

export function renderReports(d: ReportsPage): string {
  const k = d.kept
  const wrong = (name: 'kind' | 'what' | 'shots') => (d.flash && !d.flash.ok && d.flash.field === name ? `${name}-error` : undefined)
  const [kind, what, shots] = [wrong('kind'), wrong('what'), wrong('shots')]
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${titled('Session Hire: report a bug or send an idea', d.flash)}</title>
<style>${CSS}${REPORTS_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>Report a bug or send an idea</h1><small>About this app. It goes to the office.</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  ${d.flash && !kind && !what && !shots ? flash(d.flash) : ''}
  <section id="report">
    <form method="post" action="${h(d.base)}/app#${REFUSED}"${d.files ? ' enctype="multipart/form-data"' : ''}>
      <input type="hidden" name="id" value="${h(k?.get('id') || newId())}">
      <fieldset${landing(kind)}${kind ? ` aria-describedby="${kind}"` : ''}>
        <legend>What is it?</legend>
        ${REPORT_KINDS.map((x) => `<label class="pick"><input type="radio" name="kind" value="${x}" required${k?.get('kind') === x ? ' checked' : ''}> ${h(REPORT_KIND_ASKS[x])}</label>`).join('\n        ')}
      </fieldset>${kind ? fieldError(kind, d.flash!.text) : ''}
      <div class="field"${landing(what)}><label for="what">Tell us about it</label>
        <small class="hint" id="what-hint">If something isn't working, say what you pressed and what happened.</small>
        <textarea id="what" name="what" rows="5" required maxlength="${REPORT_LENGTH}"${what ? invalid(what, 'what-hint') : ' aria-describedby="what-hint"'}>${h(k?.get('what'))}</textarea></div>${what ? fieldError(what, d.flash!.text) : ''}
      ${
        d.files
          ? `<div class="field"${landing(shots)}><label for="shots">Screenshots, if you have any</label>
        <small class="hint" id="shots-hint">Up to ${REPORT_SHOTS}, together. Only the office sees them.</small>
        <input id="shots" type="file" name="file" accept="${SHOT_TYPES.map((t) => FILE_TYPES[t].mime).join(',')}" multiple${shots ? invalid(shots, 'shots-hint') : ' aria-describedby="shots-hint"'}></div>${shots ? fieldError(shots, d.flash!.text) : ''}`
          : ''
      }
      <button class="yes">Send it</button>
    </form>
    <p class="small">Your name and the kind of phone or computer you're on go with it. For broken kit, <a href="${h(d.base)}/broken">tell the warehouse</a> instead.</p>
  </section>
  ${
    d.reports.length
      ? `<section id="sent"><h2>What you've sent (${d.reports.length})</h2><ul class="sent">${d.reports
          .map(
            (r) =>
              `<li><p class="meta">${h(REPORT_KIND_LABELS[r.kind])}, ${h(dayOf(r.sentAt, d.today))} <span class="tag">${h(REPORT_STATE_LABELS[r.state])}</span></p><p>${h(r.what).replace(/\n/g, '<br>')}</p>${r.shots.length ? `<p class="with">With ${r.shots.length === 1 ? '1 screenshot' : `${r.shots.length} screenshots`}</p>` : ''}${r.movedAt && r.state !== 'open' ? `<p class="with">${h(REPORT_STATE_LABELS[r.state])} since ${h(dayOf(r.movedAt, d.today))}</p>` : ''}</li>`
          )
          .join('')}</ul></section>`
      : ''
  }
  <footer>
    ${keepLine(d.base, 'report as you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const REPORTS_CSS = `
fieldset{border:1px solid var(--line);border-radius:12px;padding:8px 16px;margin:0;display:grid;gap:4px}
legend{font-weight:600;padding:0 4px}
.pick{display:flex;gap:12px;align-items:center;min-height:44px;font-weight:400}
.pick input{flex:none;width:20px;height:20px;accent-color:var(--accent)}
.sent{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.sent li{display:grid;gap:4px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px}
.sent p{margin:0;font-size:${sized(dsText.touch.body.size)};overflow-wrap:anywhere}
.sent .with{color:var(--muted)}
#shots{min-height:44px;width:100%}
.sent .meta{display:flex;justify-content:space-between;align-items:baseline;gap:8px;color:var(--muted)}
`
