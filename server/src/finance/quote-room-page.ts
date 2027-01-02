import { LOGO_SVG, PICTURE_WORDS, pictureHeading, quoteNumberLabel, type QuotePicture } from '@sh/shared'
import { CSS, h, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from '../crew/page.ts'
import { STAGE_CSS } from '../crew/venue-page.ts'
import { pagePolicy } from '../http.ts'
import type { Sheet } from './quote-pdf.ts'

/**
 * A quote's LED screens for its client to turn in 3D and stand in their own room: /q/<key>/3d (ADR 0336). One job: to see
 * what they're being offered. The answer is on the quote, one tap back. The picture they already have is what shows until
 * the drawing comes, and where it can't.
 */

/** Where the web build puts the script that draws it (web/src/quoteRoom.ts). */
const DRAWS = '/quote-room.js'

const START_SCRIPT = `
    (function () {
      var s = document.createElement('script')
      s.type = 'module'
      s.src = '${DRAWS}'
      s.onerror = function () {
        document.getElementById('room-said').textContent = "It didn't come in 3D. It needs signal: try again when you have some."
        document.getElementById('room-again').hidden = false
      }
      document.head.appendChild(s)
      document.getElementById('room-again').addEventListener('click', function () { location.reload() })
    })()
    `

export const QUOTE_ROOM_POLICY = pagePolicy([START_SCRIPT, TEXT_SIZE_SCRIPT], { draws: true })

export function renderQuoteRoom(sheet: Sheet, picture: QuotePicture, base: string): string {
  const heading = pictureHeading(picture)
  const number = quoteNumberLabel(sheet.q)
  const many = picture.places.length > 1
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${h(heading)}</title>
<style>${CSS}${STAGE_CSS}${ROOM_CSS}</style>
</head>
<body>
<main class="venue-page quote-room">
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>${h(heading)}</h1><small>${h([sheet.job.name, number && `Quote ${number}`].filter(Boolean).join(' · '))}</small></div></header>
  <a class="back" href="${h(base)}">‹ Back to the quote</a>
  <section id="room" data-from="${h(base)}/3d" data-name="${h(heading)}" aria-label="In 3D">
    <div id="room-looks" class="looks" role="group" aria-label="Look at it" hidden></div>
    <img id="room-picture" src="${h(base)}/picture" width="${picture.width}" height="${picture.height}" alt="${h(heading)}, drawn in 3D">
    <div id="room-scene" class="scene" hidden></div>
    <p id="room-said" class="small" role="status">Getting it in 3D…</p>
    <noscript><p class="small">Turning it needs JavaScript, which is off in this browser. This is the picture on your quote.</p></noscript>
    <button type="button" id="room-again" hidden>Try again</button>
  </section>
  <section id="yours" hidden aria-labelledby="yours-head">
    <h2 id="yours-head">See ${many ? 'them' : 'it'} in your own room</h2>
    <p id="yours-how"></p>
    <p id="yours-go"></p>
    <p id="yours-said" class="small" role="status"></p>
  </section>
  <p class="small">${h(PICTURE_WORDS)}</p>
</main>
<div id="room-ar" class="room-ar" hidden>
  <p id="room-ar-said" role="status"></p>
  <div class="looks"><button type="button" id="room-ar-size" aria-pressed="false">Small, on a table</button><button type="button" id="room-ar-close">Close</button></div>
</div>
<script>${START_SCRIPT}</script>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const ROOM_CSS = `
.quote-room [hidden],.room-ar[hidden]{display:none!important}
#room-picture{display:block;width:100%;height:auto;border-radius:8px}
#room{display:grid;gap:12px}
#yours{display:grid;gap:12px}
#yours p{margin:0}
.ar-link img{height:28px;width:auto;border-radius:4px;margin-right:8px;vertical-align:middle}
.room-ar{position:fixed;inset:auto 0 0;display:grid;gap:12px;padding:16px max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:var(--panel);color:var(--ink)}
.room-ar p{margin:0}
`
