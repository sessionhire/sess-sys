import { CODE_EXAMPLE, FIXES_SHOWN, LOGO_SVG, manualWhere, type OfficeDetails, type PastFix } from '@sh/shared'
import { CSS, fieldError, h, invalid, landing, officeBlock, REFUSED, titled, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'

/**
 * Help with kit from a freelancer's private link, /f/<token>/help (ADR 0248, step 2): the person on site with kit that
 * won't behave types the number on its label, or its name, and reads its product's set-up notes, opens its manual and
 * sees what fixed these before. They have no sign-in, no stock list and no camera scan (ADR 0108), so this is the
 * help a scan gives in the app, by the same road as reporting it broken. Looking up is a read, so the form is a GET:
 * the address can be kept, and going back works. Plain forms, no script, like the rest of their page.
 *
 * It says nothing of where the kit is, what it's worth or which job it's on, and a past fix says what was wrong and
 * what was done, never who reported it.
 */

export interface HelpFound {
  /** The product, as it's shown everywhere: "Yamaha QL1", "XLR 10 m". */
  name: string
  /** The label typed, as it's written, when it was an item's. */
  number: string | null
  setupNotes: string
  manualLink: string
  fixes: PastFix[]
}

export interface HelpPage {
  base: string
  office?: OfficeDetails | null
  /** What was typed, drawn back into the form. */
  typed?: { number: string; product: string }
  /** Nothing matched: said under the field it's about. */
  refusal?: { text: string; field: 'number' | 'product' }
  found?: HelpFound
  /** Several products have the name typed: each with the way to its help. */
  choices?: { name: string; code: string }[]
}

const lines = (s: string) => h(s).replace(/\n/g, '<br>')
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Dublin' })

function foundBlock(f: HelpFound, base: string): string {
  const notes = f.setupNotes.trim()
  const nothing = !notes && !f.manualLink && f.fixes.length === 0
  const shown = f.fixes.slice(0, FIXES_SHOWN)
  const more = f.fixes.slice(FIXES_SHOWN)
  const fix = (x: PastFix) => `<li><b>${h(x.note)}</b><span>Fixed by: ${h(x.repair)}</span><small>${h(day(x.closedAt))}</small></li>`
  const broken = `${h(base)}/broken?${h(new URLSearchParams(f.number ? { number: f.number } : { product: f.name }).toString())}`
  return `<section id="found" aria-label="Help with ${h(f.name)}">
    <h2>Help on site</h2>
    <h3>${h(f.name)}${f.number ? ` <span>${h(f.number)}</span>` : ''}</h3>
    ${nothing ? `<p>There are no set-up notes or manual for this yet. Ring the office if you're stuck, and tell the warehouse if it's broken.</p>` : ''}
    ${notes ? `<p class="setup-notes">${lines(notes)}</p>` : ''}
    ${f.manualLink ? `<a class="sheet-link" href="${h(f.manualLink)}" target="_blank" rel="noreferrer noopener">Open the manual ›</a><p class="small">Opens ${h(manualWhere(f.manualLink))}.</p>` : ''}
    ${
      shown.length
        ? `<p class="before"><b>Gone wrong before</b></p><ul class="fixes">${shown.map(fix).join('')}</ul>${
            more.length ? `<details><summary>${more.length} more</summary><ul class="fixes">${more.map(fix).join('')}</ul></details>` : ''
          }`
        : ''
    }
    <a class="sheet-link" href="${broken}">It's broken or missing: tell the warehouse ›</a>
  </section>`
}

export function renderHelp(d: HelpPage): string {
  const wrong = (name: 'number' | 'product') => (d.refusal?.field === name ? `${name}-error` : undefined)
  const [number, product] = [wrong('number'), wrong('product')]
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${titled('Session Hire: help with kit', d.refusal && { ok: false })}</title>
<style>${CSS}${HELP_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>Help with kit</h1><small>Set-up notes, the manual and what fixed it before.</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  ${d.found ? foundBlock(d.found, d.base) : ''}
  ${
    d.choices?.length
      ? `<section id="choices"><h2>Which one?</h2><ul class="choices">${d.choices
          .map((c) => `<li><a class="sheet-link" href="${h(d.base)}/help?${h(new URLSearchParams({ number: c.code }).toString())}">${h(c.name)} ›</a></li>`)
          .join('')}</ul></section>`
      : ''
  }
  <section id="look-up">
    ${d.found || d.choices?.length ? '<h2>Look up something else</h2>' : ''}
    <form method="get" action="${h(d.base)}/help#${d.refusal ? REFUSED : 'found'}">
      <label${landing(number)}>Its number, from the label <input name="number" autocomplete="off" inputmode="text" placeholder="e.g. ${CODE_EXAMPLE}"${number ? invalid(number) : ''} value="${h(d.found ? '' : d.typed?.number)}"></label>${number ? fieldError(number, d.refusal!.text) : ''}
      <label${landing(product)}>Or, with no label, the product <input name="product" autocomplete="off" placeholder="e.g. Shure SM58"${product ? invalid(product) : ''} value="${h(d.found ? '' : d.typed?.product)}"></label>${product ? fieldError(product, d.refusal!.text) : ''}
      <button class="yes">Look it up</button>
    </form>
  </section>
  <footer>
    ${keepLine(d.base, 'answer for you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const HELP_CSS = `
#look-up form{display:grid;gap:12px}
#found{gap:12px}.before{margin:0}
.setup-notes{margin:0;overflow-wrap:anywhere}
.fixes,.choices{list-style:none;margin:0;padding:0;display:grid}
.choices{gap:8px}.choices .sheet-link{display:flex;align-items:center;min-height:44px;box-sizing:border-box}
.fixes li{display:grid;gap:2px;padding:8px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
.fixes small{color:var(--muted)}
#found .sheet-link{display:flex;align-items:center;min-height:44px;box-sizing:border-box}
details summary{min-height:44px;display:flex;align-items:center;font-weight:600;cursor:pointer}
`
