import { CODE_EXAMPLE, LOGO_SVG, newId, type OfficeDetails } from '@sh/shared'
import { CSS, fieldError, flash, h, invalid, landing, officeBlock, REFUSED, titled, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'

/**
 * Broken or missing kit, reported from a freelancer's private link,
 * /f/<token>/broken (audit, 5 November 2026, finding 75). Their role can
 * report a fault (ADR 0051), but they have no sign-in (ADR 0108), so
 * without this the ability was out of their reach: the person holding the
 * broken mic at the gig had to text someone. It lands on Repairs as any
 * report does, with their name on it. Plain forms, no script, like the
 * rest of their page.
 */

export interface BrokenPage {
  base: string
  office?: OfficeDetails | null
  /** A message after a post; a refusal about the number or the product is said under that field. */
  flash?: { ok: boolean; text: string; field?: 'number' | 'product' }
  /** What a refused report typed (rule 11), drawn back into the form. */
  kept?: URLSearchParams
  /**
   * The jobs of theirs it could be from (ADR 0299), the likeliest first: a report with a job reaches that job, its check back
   * and its damage statement. None when they've been on no job lately, and the question isn't asked.
   */
  jobs?: { id: string; name: string; when: string }[]
}

export function renderBroken(d: BrokenPage): string {
  const k = d.kept
  const kind = k?.get('kind') === 'missing' ? 'missing' : 'damaged'
  const usable = k?.get('usable') === 'yes'
  // A refused report is drawn again with what was typed, and the page lands on what the refusal is about (rule 11).
  const wrong = (name: 'number' | 'product') => (d.flash && !d.flash.ok && d.flash.field === name ? `${name}-error` : undefined)
  const [number, product] = [wrong('number'), wrong('product')]
  const jobs = d.jobs ?? []
  // The likeliest job is chosen already (the one they're on, or just off): most reports are from it. What they chose stays on a refusal.
  const chosen = k?.has('job') ? k.get('job') : jobs[0]?.id
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${titled('Session Hire: broken or missing kit', d.flash)}</title>
<style>${CSS}${BROKEN_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>Broken or missing kit</h1><small>Tell the warehouse, so it's checked before it goes out again.</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  ${d.flash && !d.flash.field ? flash(d.flash) : ''}
  <section id="report">
    <form method="post" action="${h(d.base)}/broken#${REFUSED}">
      <input type="hidden" name="id" value="${h(k?.get('id') || newId())}">
      <label${landing(number)}>Its number, from the label <input name="number" autocomplete="off" placeholder="e.g. ${CODE_EXAMPLE}"${number ? invalid(number) : ''} value="${h(k?.get('number'))}"></label>${number ? fieldError(number, d.flash!.text) : ''}
      <label${landing(product)}>Or, with no label, the product <input name="product" autocomplete="off" placeholder="e.g. Shure SM58"${product ? invalid(product) : ''} value="${h(k?.get('product'))}"></label>${product ? fieldError(product, d.flash!.text) : ''}
      <fieldset>
        <legend>What's wrong</legend>
        <label class="pick"><input type="radio" name="kind" value="damaged"${kind === 'damaged' ? ' checked' : ''}> It's damaged</label>
        <label class="pick"><input type="radio" name="kind" value="missing"${kind === 'missing' ? ' checked' : ''}> It's missing</label>
      </fieldset>
      ${
        jobs.length
          ? `<label>Which job was it on <select name="job">${jobs.map((j) => `<option value="${h(j.id)}"${j.id === chosen ? ' selected' : ''}>${h(j.name)}, ${h(j.when)}</option>`).join('')}<option value=""${chosen ? '' : ' selected'}>Not on a job</option></select></label>`
          : ''
      }
      <label class="pick"><input type="checkbox" name="usable" value="yes"${usable ? ' checked' : ''}> Damaged, but it still works</label>
      <label>What happened (optional) <textarea name="note" rows="3" maxlength="1500" placeholder="e.g. Crackles when the cable moves">${h(k?.get('note'))}</textarea></label>
      <button class="yes">Tell the warehouse</button>
    </form>
    <p class="small">Unless it still works, it's held back from jobs until the warehouse has looked at it.</p>
  </section>
  <footer>
    ${keepLine(d.base, 'report as you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const BROKEN_CSS = `
#report form{display:grid;gap:12px}
fieldset{border:1px solid var(--line);border-radius:12px;padding:8px 16px;margin:0;display:grid;gap:4px}
legend{font-weight:600;padding:0 4px}
.pick{display:flex;gap:12px;align-items:center;min-height:44px;font-weight:400}
.pick input{flex:none;width:20px;height:20px;accent-color:var(--accent)}
`
