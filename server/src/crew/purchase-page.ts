import { CREW_DEPARTMENTS, LOGO_SVG, dayLabel, PURCHASE_DETAILS_LENGTH, PURCHASE_LINK_LENGTH, PURCHASE_OPEN, PURCHASE_SETTLED, PURCHASE_STATUS_LABELS, PURCHASE_TITLE_LENGTH, newId, tidyDepartment, type OfficeDetails, dsText } from '@sh/shared'
import type { PurchaseOnLink } from '../purchases/store.ts'
import { CSS, fieldError, flash, h, invalid, landing, officeBlock, REFUSED, titled, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT, sized } from './page.ts'

/**
 * The purchase list on a freelancer's private link, /f/<token>/buy (ADR
 * 0108): the same list the app keeps under Stock › Purchase list (ADR
 * 0077), for the people the company books most, who have no sign-in. They
 * see what's been asked for and where each is at, ask for something, and
 * vote, one vote each, pressed again to take it back. Plain forms, no
 * script, like the rest of their page.
 */

export interface PurchasePage {
  requests: PurchaseOnLink[]
  /** Their own department, as the Crew tab has it: what a new request starts on. */
  department: string | null
  base: string
  today: string
  office?: OfficeDetails | null
  /** A message after a post; `field` puts a refusal of an ask under the field it's about, or above the form when it's about the whole of it ('ask'), rather than at the top. */
  flash?: { ok: boolean; text: string; field?: 'ask' | 'title' | 'details' | 'link' }
  /** What a refused ask typed (rule 11), drawn back into the form. */
  kept?: URLSearchParams
}

const lines = (s: string) => h(s).replace(/\n/g, '<br>')

export function renderPurchases(d: PurchasePage): string {
  const open = d.requests.filter((r) => PURCHASE_OPEN.includes(r.status))
  const ordered = d.requests.filter((r) => r.status === 'ordered')
  const settled = d.requests.filter((r) => PURCHASE_SETTLED.includes(r.status))
  const k = d.kept
  // A refused ask is drawn again with what was typed, and the page lands on what the refusal is about (rule 11).
  const refusal = d.flash && !d.flash.ok && d.flash.field ? { field: d.flash.field, text: d.flash.text } : undefined
  const wrong = (name: 'title' | 'details' | 'link') => (refusal?.field === name ? `ask-${name}-error` : undefined)
  const [title, details, link] = [wrong('title'), wrong('details'), wrong('link')]
  // Their own department to start on, there to be changed: whoever asks is often asking for another's (24 December 2026).
  const theirs = tidyDepartment(d.department ?? '')
  const department = tidyDepartment(k?.get('department') ?? theirs ?? '')
  const departments = [...new Set([...CREW_DEPARTMENTS, theirs, department].filter((x) => x !== null))]
  const under = (id: string | undefined) => (id ? fieldError(id, refusal!.text) : '')
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${titled('Session Hire: kit to buy', d.flash)}</title>
<style>${CSS}${BUY_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>Kit to buy</h1><small>The purchase list, as the office and crew see it.</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  ${d.flash && !refusal ? flash(d.flash) : ''}

  <section id="ask">
    <details class="ask"${k || !d.requests.length ? ' open' : ''}>
      <summary><h2>Ask for something to be bought</h2></summary>
      <p class="small">Something you'd find useful on our jobs. The office decides what's bought, and you'll see where it's at here.</p>
      ${refusal?.field === 'ask' ? flash(d.flash!) : ''}
      <form method="post" action="${h(d.base)}/buy#${REFUSED}">
        <input type="hidden" name="id" value="${h(k?.get('id') || newId())}">
        <label${landing(title)}>What to buy <input name="title" required maxlength="${PURCHASE_TITLE_LENGTH}" placeholder="e.g. NL4T connectors"${title ? invalid(title) : ''} value="${h(k?.get('title'))}"></label>${under(title)}
        <label${landing(details)}>How many, and details (optional) <textarea name="details" rows="3" maxlength="${PURCHASE_DETAILS_LENGTH}" placeholder="e.g. 20, for the amp racks"${details ? invalid(details) : ''}>${h(k?.get('details'))}</textarea></label>${under(details)}
        <div class="field"${landing(link)}><label for="ask-link">Link to it (optional)</label>
          <small class="hint" id="ask-link-hint">Copy it from the shop's page.</small>
          <input id="ask-link" name="link" inputmode="url" maxlength="${PURCHASE_LINK_LENGTH}"${link ? invalid(link, 'ask-link-hint') : ' aria-describedby="ask-link-hint"'} value="${h(k?.get('link'))}"></div>${under(link)}
        <label>Department it's for <select name="department"><option value="">None in particular</option>${departments
          .map((x) => `<option${x === department ? ' selected' : ''}>${h(x)}</option>`)
          .join('')}</select></label>
        <button class="yes">Ask for it</button>
      </form>
    </details>
  </section>

  <section id="asked">
    <h2>Asked for (${open.length})</h2>
    ${open.length ? `<p class="small">Most votes first. Vote for what you'd find useful; tap again to take your vote back.</p><ul class="buy">${open.map((r) => row(d, r)).join('')}</ul>` : '<p class="empty">Nothing waiting. Ask for something above.</p>'}
  </section>

  ${ordered.length ? `<section id="ordered"><h2>Ordered (${ordered.length})</h2><ul class="buy">${ordered.map((r) => row(d, r)).join('')}</ul></section>` : ''}

  ${settled.length ? `<section><details class="settled"><summary>Arrived or not buying (${settled.length})</summary><ul class="buy">${settled.map((r) => row(d, r)).join('')}</ul></details></section>` : ''}

  <footer>
    ${keepLine(d.base, 'ask and vote as you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

/** One request: the vote, while it's still to decide or to buy; what it is, who asked and when, and where it's at. */
function row(d: PurchasePage, r: PurchaseOnLink): string {
  const votes = `${r.votes} ${r.votes === 1 ? 'vote' : 'votes'}`
  const vote = PURCHASE_OPEN.includes(r.status)
    ? `<form method="post" action="${h(d.base)}/buy/${encodeURIComponent(r.id)}/vote#p-${h(r.id)}" class="vote">
        <input type="hidden" name="vote" value="${r.mine ? 'no' : 'yes'}">
        <button aria-pressed="${r.mine}" aria-label="Vote for ${h(r.title)}, ${h(votes)}${r.mine ? ', yours among them' : ''}"><b>${r.votes}</b><span>${r.mine ? 'Voted' : 'Vote'}</span></button>
      </form>`
    : `<span class="vote-count"><b>${r.votes}</b><span>${r.votes === 1 ? 'vote' : 'votes'}</span></span>`
  const link = r.link ? ` · <a href="${h(r.link)}" rel="noopener noreferrer" target="_blank">See it</a>` : ''
  return `<li id="p-${h(r.id)}">${vote}<div>
      <b>${h(r.title)}</b>${r.status === 'asked' ? '' : ` <span class="tag">${h(PURCHASE_STATUS_LABELS[r.status])}</span>`}
      ${r.details ? `<p>${lines(r.details)}</p>` : ''}
      <p class="meta">${h(r.askerName)}, ${h(dayLabel(r.askedOn, d.today))}${r.department ? ` · ${h(r.department)}` : ''}${link}</p>
      ${r.notes ? `<p class="notes">${lines(r.notes)}</p>` : ''}
    </div></li>`
}

const BUY_CSS = `
.ask{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:4px 16px}.ask[open]{padding-bottom:16px}
.ask summary{padding:12px 0;list-style-position:inside}.ask summary h2{display:inline;margin:0}
.buy{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.buy li{display:flex;gap:12px;align-items:flex-start;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px}
.buy li>div{flex:1;min-width:0;display:grid;gap:2px}
.buy p{margin:0;font-size:${sized(dsText.touch.body.size)};overflow-wrap:anywhere}.buy .meta{color:var(--muted)}.buy .notes{padding:8px 12px;background:var(--bg);border-radius:8px}
.vote button,.vote-count{display:grid;justify-items:center;min-width:3.5rem;min-height:48px;padding:4px 8px;line-height:1.15}
.vote button b,.vote-count b{font-size:${sized(dsText.touch.title.size)};font-variant-numeric:tabular-nums}
.vote button span,.vote-count span{font-size:${sized(dsText.touch.caption.size)};font-weight:600;color:var(--muted)}
.vote button[aria-pressed=true]{border-color:var(--accent);color:var(--accent-ink)}.vote button[aria-pressed=true] span{color:var(--accent-ink)}
.vote-count{color:var(--muted)}
.buy .tag{justify-self:start}
.settled{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:0 12px}.settled[open]{padding-bottom:12px}
`
