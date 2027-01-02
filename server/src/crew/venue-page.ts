import { fileSize, LAYOUT_KINDS, LAYOUT_WORDS, layoutFacts, LOADS_AS_TYPED, LOGO_SVG, markFacts, noteForCrew, VENUE_MARK_KINDS, VENUE_MARK_WORDS, type LayoutItem, type SheetDocument, SIGHT_IS_TO_LOOK_AT, type VenueMark, VENUE_SIGHT_KINDS, VENUE_SIGHT_WORDS, type VenueSight } from '@sh/shared'
import { pagePolicy } from '../http.ts'
import { IN_APP_SCRIPT } from './in-app.ts'
import { CSS, h, keepLine, STATUS_BAR, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'
import { SHEET_CSS } from './sheet.ts'

/**
 * The venue in 3D for the crew, on a person's private link beside their call sheet: /f/<token>/sheet/<call>/venue/<plan>
 * (ADR 0330). For whoever the call sheet is for, only while it is, and only a plan the office lets crew see.
 *
 * What's marked on it is in the page itself, in words, so it's read before the drawing comes, or where it can't. The
 * drawing is the app's own (web/src/venuePage.ts), a script the web build makes: the one page under a link that loads one.
 */

/** Where the web build puts the script that draws it (web/vite.config.ts). */
const DRAWS = '/venue-page.js'

const NOT_COME = "The 3D drawing didn't come. It needs signal: try again when you have some."

/** Asks for that script, and says so if it can't be had: a page still waiting for one would only say it's on its way. */
const START_SCRIPT = `
    (function () {
      var s = document.createElement('script')
      s.type = 'module'
      s.src = '${DRAWS}'
      s.onerror = function () {
        document.getElementById('plan-said').textContent = ${JSON.stringify(NOT_COME)}
        document.getElementById('plan-again').hidden = false
      }
      document.head.appendChild(s)
      document.getElementById('plan-again').addEventListener('click', function () { location.reload() })
    })()
    `

export const VENUE_PAGE_POLICY = pagePolicy([START_SCRIPT, IN_APP_SCRIPT, TEXT_SIZE_SCRIPT], { draws: true })

const lines = (s: string) => h(s).replace(/\n/g, '<br>')
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function renderVenuePlan(venue: string, plan: SheetDocument, marks: readonly VenueMark[], layout: readonly LayoutItem[], sights: readonly VenueSight[], base: string, callId: string): string {
  const sheet = `${h(base)}/sheet/${encodeURIComponent(callId)}`
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>${h(venue)} in 3D</title>
<style>${CSS}${SHEET_CSS}${VENUE_PAGE_CSS}</style>
</head>
<body>
<main class="sheet venue-page">
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><small>The venue in 3D</small></div></header>
  <a class="back" href="${sheet}">‹ Call sheet</a>
  <section class="head">
    <h1>${h(venue)}${plan.title === '3D plan' ? '' : ` <span>${h(plan.title)}</span>`}</h1>
  </section>

  <section id="plan" data-plan="${sheet}/venue/${encodeURIComponent(plan.id)}/drawing" data-name="${h(venue)}" aria-label="In 3D">
    <div id="plan-looks" class="looks" role="group" aria-label="Look at it" hidden></div>
    <div id="plan-scene" class="scene" hidden></div>
    <p id="plan-said" class="small" role="status">Getting the 3D drawing${plan.file ? ` (${fileSize(plan.file.bytes)})` : ''}…</p>
    <noscript><p class="small">The drawing needs JavaScript, which is off in this browser.</p></noscript>
    <button type="button" id="plan-again" hidden>Try again</button>
  </section>

  ${
    // Each a button the drawing's script brings to life, so with no script there's nothing here to press.
    sights.length
      ? `<section id="sights" hidden><h2>What it looks like</h2><p class="small">${SIGHT_IS_TO_LOOK_AT}</p>${VENUE_SIGHT_KINDS.map((kind) => {
          const these = sights.filter((s) => s.kind === kind)
          if (!these.length) return ''
          return `
    <div class="call"><h3>${VENUE_SIGHT_WORDS[kind].heading}</h3><div class="looks">${these.map((s) => `<button type="button" data-sight="${h(s.id)}">${h(s.name)}</button>`).join('')}</div></div>`
        }).join('')}
  </section>`
      : ''
  }
  ${marks.length || layout.length || sights.length ? '<p id="plan-moved" class="flash warn" hidden></p>' : ''}
  ${
    layout.length
      ? `<section id="layout"><h2>What goes where</h2>${LAYOUT_KINDS.map((kind) => {
          const these = layout.filter((i) => i.kind === kind)
          if (!these.length) return ''
          return `
    <div class="call"><h3>${LAYOUT_WORDS[kind].heading}</h3><ul>${these
      .map((i) => `<li><b>${h(i.name)}</b><br>${h(capital(layoutFacts(i).join(' · ')))}${i.note ? `<br><small>${lines(i.note)}</small>` : ''}</li>`)
      .join('')}</ul></div>`
        }).join('')}
  </section>`
      : ''
  }
  ${
    marks.length
      ? `<section id="marks"><h2>Marked on it</h2>${VENUE_MARK_KINDS.map((kind) => {
      const these = marks.filter((m) => m.kind === kind)
      if (!these.length) return ''
      return `
    <div class="call"><h3>${VENUE_MARK_WORDS[kind].heading}</h3>${kind === 'rigging' ? `<p class="check"><b>${LOADS_AS_TYPED}</b></p>` : ''}<ul>${these
      .map((m) => {
        const facts = markFacts(m).join(' · ')
        return `<li><b>${h(m.name)}</b>${facts ? `<br>${h(capital(facts))}` : ''}${noteForCrew(m.note) ? `<br><small>${lines(noteForCrew(m.note))}</small>` : ''}</li>`
      })
      .join('')}</ul></div>`
    }).join('')}
  </section>`
      : ''
  }

  <footer>
    <span>Drawn from the plan the office has for the venue. It's a guide, not a survey.</span>
    ${keepLine(base, 'answer for you')}
  </footer>
</main>
<script>${START_SCRIPT}</script>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

/** What a 3D view on a page of the server's needs, on this one and on a client's (finance/quote-room-page.ts). */
export const STAGE_CSS = `
main.venue-page{max-width:880px}
.venue-page h3{margin:0;font-size:1rem}
.venue-page [hidden]{display:none}
.looks{display:flex;flex-wrap:wrap;gap:8px}
.looks button[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:var(--panel)}
.scene{position:relative;height:clamp(260px,50vh,560px);border-radius:8px;background:var(--bg);overflow:hidden;cursor:grab}
.scene canvas{display:block;width:100%;height:100%}
.whole-holder{position:absolute;inset:0}
.whole-open{position:absolute;right:8px;bottom:8px}
.whole-screen{width:100vw;max-width:none;height:100dvh;max-height:none;margin:0;padding:0;border:0;overflow:hidden;background:var(--panel);color:var(--ink)}
.whole-screen[open]{display:flex;flex-direction:column}
.whole-screen .photo-viewer-bar{display:flex;align-items:center;gap:8px;padding:max(8px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) 8px max(12px,env(safe-area-inset-left));border-bottom:1px solid var(--line)}
.whole-screen .photo-viewer-bar span{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:700}
.whole-screen .whole-holder{position:relative;inset:auto;flex:1;min-height:0;background:var(--bg);touch-action:none}
.whole-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px max(12px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));border-top:1px solid var(--line)}
.whole-foot p{flex:1 1 16rem;margin:0}
.whole-foot:has(>.whole-part){align-items:start;gap:12px}
.whole-foot:has(>.whole-part)>p{flex-basis:100%}
.whole-part{flex:1 1 18rem;min-width:0;display:grid;gap:4px}
.whole-part-word{font-size:.8125rem;font-weight:700;color:var(--muted)}
.whole-looks{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:4px;padding:4px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.whole-looks button{min-height:44px;min-width:0;padding:0 4px;border:0;border-radius:8px;background:transparent;color:var(--muted);line-height:1.2;white-space:normal;overflow-wrap:anywhere}
.whole-looks button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.whole-part .venue-tools-bar button{flex:1 1 0;min-width:min-content;padding-inline:8px}
.whole-part .venue-tools-bar .venue-tools-clear{flex-basis:100%}
.venue-tools button[data-on]{border-color:var(--ink);box-shadow:inset 0 -3px 0 var(--ink)}
.whole-foot:has(.venue-tools[data-open])>p{display:none}
.venue-tools-word{font-size:.8125rem;font-weight:700;color:var(--muted)}
.venue-tools .venue-tools-ways{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:4px;padding:4px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.venue-tools-ways button{min-width:0;padding:0 4px;border:0;border-radius:8px;background:transparent;color:var(--muted)}
.venue-tools .venue-tools-ways button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.venue-tools input[type=range],.venue-tools input[type=checkbox]{accent-color:var(--ink)}
.venue-tools-layers input[type=checkbox]{flex:none;width:1.25rem;height:1.25rem;margin:0}
.whole-part .venue-tools-layers:not([hidden]){display:grid;grid-template-columns:repeat(auto-fill,minmax(9rem,1fr));gap:0 12px;max-height:none;overflow:visible}
.whole-screen .whole-foot{max-height:50%;overflow-y:auto;overscroll-behavior:contain}
.whole-part .venue-tools-layers label{min-width:0;overflow-wrap:anywhere}
.whole-part .venue-tools-slide input{min-height:44px}
@media (orientation:landscape) and (max-height:540px){
.whole-screen[open]{display:grid;grid-template:auto minmax(0,1fr)/minmax(0,1fr) minmax(15rem,38%)}
.whole-screen .photo-viewer-bar{grid-column:1/-1}
.whole-screen .whole-foot{flex-direction:column;flex-wrap:nowrap;align-items:stretch;max-height:none;overflow-y:auto;border-top:0;border-left:1px solid var(--line)}
.whole-screen .whole-foot>p,.whole-screen .whole-part{flex:none}
}
.look-round .whole-holder canvas{display:block;width:100%;height:100%}
.venue-pins{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.venue-pin{position:absolute;inset:0 auto auto 0;max-width:12ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 4px;border:1px solid var(--ink);border-radius:4px;background:var(--panel);color:var(--ink);font-size:.8125rem;font-weight:700;line-height:1.4}
.venue-tools{display:grid;gap:8px}
.scene>.venue-tools{position:absolute;inset:8px auto auto 8px;max-width:min(24rem,calc(100% - 16px));max-height:calc(100% - 16px);overflow:auto;cursor:auto}
.venue-tools-bar,.venue-tools-ways{display:flex;flex-wrap:wrap;gap:8px}
.venue-tools button[aria-pressed=true],.venue-tools button[aria-expanded=true]{background:var(--ink);border-color:var(--ink);color:var(--panel)}
.scene :is(.venue-tools-said,.venue-tools-cut,.venue-tools-layers){padding:8px;border-radius:8px;background:var(--panel)}
.venue-tools-said{margin:0}
.venue-tools-cut,.venue-tools-slide{display:grid;gap:8px;font-variant-numeric:tabular-nums}
.venue-tools-slide input{width:100%}
.venue-tools-layers{display:flex;flex-wrap:wrap;gap:0 16px;max-height:30vh;overflow:auto}
.venue-tools-layers label{display:flex;align-items:center;gap:8px;min-height:44px}
.venue-tools-layers input{width:auto;min-height:0}
.venue-length{position:absolute;inset:0 auto auto 0;padding:0 8px;border-radius:4px;background:var(--ink);color:var(--panel);font-size:.8125rem;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
`

const VENUE_PAGE_CSS = `${STAGE_CSS}
.venue-page #plan>button{justify-self:start}
#marks .call ul,#layout .call ul{gap:8px;overflow-wrap:anywhere}
#marks .check{color:var(--warn)}
@media print{#plan{display:none}}
`
