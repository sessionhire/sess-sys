import {
  CHECK_KINDS,
  checkLabel,
  checkOf,
  checkState,
  dayLabel,
  DOCUMENT_ACCEPT,
  faultOrder,
  irishToday,
  LOGO_SVG,
  newId,
  offRoadLine,
  VEHICLE_DOCUMENT_KINDS,
  VEHICLE_PHOTOS_AT_ONCE,
  vehicleDocumentLabel,
  vehicleDocumentOrder,
  type OfficeDetails,
  type Vehicle,
  type VehicleDocument,
  type VehicleFault,
} from '@sh/shared'
import { CSS, fieldError, flash, h, invalid, landing, officeBlock, REFUSED, STATUS_BAR, TEXT_SIZE_META, TEXT_SIZE_SCRIPT, titled } from '../crew/page.ts'

/**
 * A vehicle's own page, /v/<code> (ADR 0353): what the QR code inside it
 * opens. Whoever has the vehicle opens its documents, sends photos of new
 * ones and logs a fault, with no sign-in. Plain forms that work with no
 * script; the script here only makes the photos smaller, gathers several
 * shots, and keeps what was typed when there's no signal.
 */

export type VehicleForm = 'document' | 'fault'

export interface VehiclePageData {
  /** Its address, which the forms post under. */
  base: string
  vehicle: Vehicle
  documents: readonly VehicleDocument[]
  faults: readonly VehicleFault[]
  today: string
  /** Whether the server can keep files: without, a fault is logged in words and nothing else is sent. */
  files: boolean
  office?: OfficeDetails | null
  /** The message after a post; a refusal names its form, and the field it's about, when it's about one. */
  flash?: { ok: boolean; text: string; form?: VehicleForm; field?: 'file' | 'note' | 'sender' }
  /** What a refused form had typed, drawn back into it. */
  kept?: Record<string, string>
}

const head = (title: string) => `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${TEXT_SIZE_META}
${STATUS_BAR}
<title>${h(title)}</title>
<style>${CSS}${VEHICLE_CSS}</style>
</head>`

/** Its photos: the camera, or a file already on the phone. Both are called "file", so with no script whichever was used is sent. */
function photoFields(form: VehicleForm, label: string, hint: string, wrong: string | undefined): string {
  const id = `${form}-file`
  const error = wrong && `${id}-error`
  return `<div class="field shots"${landing(error)}>
        <b id="${id}-label">${label}</b>
        <small class="hint" id="${id}-hint">${hint}</small>
        <div class="takers">
          <label class="take"><span>Take a photo</span><input type="file" name="file" accept="image/*" capture="environment"${error ? invalid(error, `${id}-hint`) : ` aria-describedby="${id}-hint"`}></label>
          <label class="take"><span>Choose a file</span><input type="file" name="file" accept="${DOCUMENT_ACCEPT}" multiple${error ? invalid(error, `${id}-hint`) : ` aria-describedby="${id}-hint"`}></label>
        </div>
        <ul class="taken" aria-labelledby="${id}-label" hidden></ul>
        <p class="small said" role="status"></p>
      </div>${error ? fieldError(error, wrong) : ''}`
}

const senderField = (form: VehicleForm, name: string, kept: string | undefined, wrong: string | undefined) => {
  const error = wrong && `${form}-sender-error`
  return `<label${landing(error)}>${name} <input name="sender" maxlength="100" autocomplete="name" required${error ? invalid(error) : ''} value="${h(kept)}"></label>${error ? fieldError(error, wrong) : ''}`
}

function documentLine(d: VehiclePageData, doc: VehicleDocument): string {
  const href = doc.file ? `${d.base}/documents/${encodeURIComponent(doc.id)}` : doc.link
  return href ? `<li><a class="sheet-link" href="${h(href)}"${doc.file ? '' : ' rel="noreferrer"'}>${h(doc.title)} ›</a></li>` : ''
}

export function renderVehicle(d: VehiclePageData): string {
  const v = d.vehicle
  const f = d.flash
  const wrong = (form: VehicleForm, field: 'file' | 'note' | 'sender') => (f && !f.ok && f.form === form && f.field === field ? f.text : undefined)
  const kept = (form: VehicleForm) => (f?.form === form ? d.kept : undefined) ?? {}
  const whole = f && !f.field
  const [doc, fault] = [kept('document'), kept('fault')]
  const formId = (k: Record<string, string>) => h(/^[\w-]{8,40}$/.test(k.id ?? '') ? k.id : newId())
  const checks = CHECK_KINDS.map((kind) => ({ kind, c: checkOf(v, kind) })).filter(({ c }) => c.needed && c.expires)
  const open = [...d.faults].sort(faultOrder)
  const note = wrong('fault', 'note')
  return `${head(titled(`Session Hire: ${v.name}`, f))}
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>${h(v.name)}</h1>${v.registration.trim() ? `<small class="reg">${h(v.registration.trim())}</small>` : ''}</div></header>
  ${whole ? flash(f) : ''}
  ${v.outOfService && offRoadLine(v) ? `<p class="clash">${h(offRoadLine(v))}</p>` : ''}

  <section id="faults">
    <h2>Faults</h2>
    ${
      open.length
        ? `<ul class="plain">${open
            .map((x) => `<li class="${x.safe ? 'warn' : 'bad'}"><b>${x.safe ? 'Not fixed yet' : 'Not safe to drive'}</b><span>${h(x.note)}</span><small>Logged ${h(dayLabel(irishToday(new Date(x.at)), d.today))}</small></li>`)
            .join('')}</ul>`
        : '<p class="empty">None logged.</p>'
    }
    <details id="log-fault"${f?.form === 'fault' && !f.ok ? ' open' : ''}><summary>Log a fault</summary>
      <form method="post" action="${h(d.base)}/faults#${REFUSED}" enctype="multipart/form-data" data-sends>
        <input type="hidden" name="id" value="${formId(fault)}">
        <label${landing(note)}>What's wrong <textarea name="note" rows="3" maxlength="1500" required${note ? invalid('fault-note-error') : ''} placeholder="e.g. Brake light out, back left">${h(fault.note)}</textarea></label>${note ? fieldError('fault-note-error', note) : ''}
        <fieldset class="choice"><legend>Is it safe to drive?</legend>
          <label><input type="radio" name="safe" value="yes" required${fault.safe === 'yes' ? ' checked' : ''}> Yes</label>
          <label><input type="radio" name="safe" value="no"${fault.safe === 'no' ? ' checked' : ''}> No</label>
        </fieldset>
        ${d.files ? photoFields('fault', 'Photos, if they help', 'Up to 10.', wrong('fault', 'file')) : ''}
        ${senderField('fault', 'Your name', fault.sender, wrong('fault', 'sender'))}
        <button class="yes">Log the fault</button>
      </form>
    </details>
  </section>

  <section id="documents">
    <h2>Documents</h2>
    ${
      d.documents.length
        ? `<ul class="plain docs">${[...d.documents].sort(vehicleDocumentOrder).map((x) => documentLine(d, x)).join('')}</ul>`
        : '<p class="empty">None in here yet. Ring the office if you need one.</p>'
    }
    ${
      checks.length
        ? `<dl class="facts">${checks
            .map(({ kind, c }) => {
              const s = checkState(c, kind, d.today)
              return `<dt>${h(checkLabel(kind, v.kind))}</dt><dd${s.tone === 'quiet' ? '' : ` class="${s.tone}"`}>${h(s.text)}</dd>`
            })
            .join('')}</dl>`
        : ''
    }
    ${
      d.files
        ? `<details id="add-document"${f?.form === 'document' && !f.ok ? ' open' : ''}><summary>Add a document</summary>
      <form method="post" action="${h(d.base)}/documents#${REFUSED}" enctype="multipart/form-data" data-sends="needed">
        <input type="hidden" name="id" value="${formId(doc)}">
        <label>What is it <select name="kind" required><option value="">Choose</option>${VEHICLE_DOCUMENT_KINDS.map(
          (k) => `<option value="${k}"${doc.kind === k ? ' selected' : ''}>${h(vehicleDocumentLabel(k, v.kind))}</option>`
        ).join('')}</select></label>
        ${photoFields('document', 'The document', `Photos of it, a page each, up to ${VEHICLE_PHOTOS_AT_ONCE}, or a PDF.`, wrong('document', 'file'))}
        ${senderField('document', 'Your name', doc.sender, wrong('document', 'sender'))}
        <button class="yes">Send to the office</button>
      </form>
    </details>`
        : ''
    }
  </section>

  <footer>
    ${officeBlock(d.office)}
    <span>This page is for whoever has the vehicle. Don't pass it on.</span>
  </footer>
</main>
<script>${VEHICLE_SCRIPT}</script>
<script>${TEXT_SIZE_SCRIPT}</script>
</body>
</html>`
}

/** A code that opens nothing: one replaced since, or a vehicle that's gone. */
export function renderNoVehicle(office?: OfficeDetails | null, text = "This code doesn't open a vehicle any more. It may have a newer one: look for another inside it, or ring the office."): string {
  return `${head('Session Hire')}
<body><main><header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b></div></header>
<p class="flash bad">${h(text)}</p>${officeBlock(office)}</main><script>${TEXT_SIZE_SCRIPT}</script></body></html>`
}

const VEHICLE_CSS = `
fieldset.choice legend{font-size:inherit;color:inherit}
.reg{font-weight:600;letter-spacing:.03em}
.plain{list-style:none;margin:0;padding:0;display:grid;gap:8px}
#faults li{display:grid;gap:2px;padding:12px;border:1px solid var(--line);border-left:4px solid var(--warn);border-radius:12px;background:var(--panel);overflow-wrap:anywhere;white-space:pre-line}
#faults li.bad{border-left-color:var(--bad)}#faults li.bad b{color:var(--bad)}#faults li small{color:var(--muted)}
.docs .sheet-link{display:block;overflow-wrap:anywhere}
.facts dd.bad{color:var(--bad);font-weight:600}.facts dd.warn{color:var(--warn);font-weight:600}
section>details{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:0 16px}section>details[open]{padding-bottom:16px}
section>details summary{color:var(--ink);font-weight:600}
.takers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10em),1fr));gap:8px}
.take{font-weight:600}
.js .take{position:relative;display:flex;align-items:center;justify-content:center;min-height:48px;padding:8px 12px;border:1px solid var(--field-line);border-radius:8px;text-align:center;cursor:pointer}
.js .take input{position:absolute;inset:0;width:100%;height:100%;min-height:0;opacity:0;cursor:pointer}
.js .take:focus-within{outline:2px solid var(--accent);outline-offset:2px}
.taken{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}.taken[hidden]{display:none}
.taken li{display:grid;gap:4px;width:96px}.taken img,.taken .pdf{width:96px;height:96px;object-fit:cover;border:1px solid var(--line);border-radius:8px;display:grid;place-items:center;font-weight:600}
.taken button{min-height:44px;padding:8px;font-weight:400}
.said:empty{display:none}
`

/** The longest side a photo is sent at: enough to read small print on a whole A4 page. */
const PHOTO_SIDE = 2000

/**
 * For each form that sends photos: what's taken or chosen is made a small
 * JPEG and gathered, so a receipt of three pages is three presses of the
 * camera and one send. It's sent from the page rather than by leaving it,
 * so with no signal the photos and the words are still there to try again.
 */
export const VEHICLE_SCRIPT = `
    (function () {
      if (!window.createImageBitmap || !window.DataTransfer || !window.File || !window.fetch || !window.DOMParser || !HTMLCanvasElement.prototype.toBlob) return
      var most = ${VEHICLE_PHOTOS_AT_ONCE}
      document.documentElement.className += ' js'
      var draw = function (bmp, side) {
        var scale = Math.min(1, side / Math.max(bmp.width, bmp.height))
        var canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(bmp.width * scale))
        canvas.height = Math.max(1, Math.round(bmp.height * scale))
        canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
        return canvas
      }
      var open = function (file) {
        return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file) })
      }
      Array.prototype.forEach.call(document.querySelectorAll('form[data-sends]'), function (form) {
        var picks = form.querySelectorAll('input[type=file]'), list = form.querySelector('.taken'), said = form.querySelector('.said'), button = form.querySelector('button.yes')
        var taken = [], busy = false
        var words = button.textContent
        var isPdf = function (t) { return t.type === 'application/pdf' }
        var show = function (text) {
          list.textContent = ''
          list.hidden = !taken.length
          taken.forEach(function (t, n) {
            var li = document.createElement('li'), pic, x = document.createElement('button')
            if (t.small) { pic = document.createElement('img'); pic.src = t.small; pic.alt = 'Photo ' + (n + 1) }
            else { pic = document.createElement('span'); pic.className = 'pdf'; pic.textContent = 'PDF' }
            x.type = 'button'
            x.textContent = 'Remove'
            x.setAttribute('aria-label', 'Remove ' + (t.small ? 'photo ' + (n + 1) : 'the PDF'))
            x.addEventListener('click', function () { if (busy) return; taken.splice(n, 1); show() })
            li.appendChild(pic)
            li.appendChild(x)
            list.appendChild(li)
          })
          said.textContent = text || (!taken.length || !taken[0].small ? '' : taken.length >= most ? most + ' is the most in one go.' : taken.length === 1 ? 'One photo. Take another if there are more pages.' : taken.length + ' photos.')
        }
        var add = function (files) {
          var at = 0, text = ''
          busy = true
          var next = function () {
            if (at >= files.length) { busy = false; show(text); return }
            var file = files[at++]
            if (taken.length >= most) { at = files.length; return next() }
            if (isPdf(file)) {
              if (taken.length) text = 'Send one PDF, or photos, not both together.'
              else taken.push({ type: file.type, blob: file, name: 'document.pdf' })
              return next()
            }
            if (taken.length && !taken[0].small) { text = 'Send one PDF, or photos, not both together.'; return next() }
            said.textContent = 'Getting the photo ready.'
            open(file).then(function (bmp) {
              var small = draw(bmp, 192).toDataURL('image/jpeg', 0.7)
              return new Promise(function (done, fail) { draw(bmp, ${PHOTO_SIDE}).toBlob(function (b) { b ? done(b) : fail() }, 'image/jpeg', 0.85) }).then(function (b) {
                taken.push({ type: 'image/jpeg', blob: b, name: 'photo.jpg', small: small })
              })
            }).catch(function () { text = "That one couldn't be opened as a photo. Take it again, or choose a PDF." }).then(next)
          }
          next()
        }
        Array.prototype.forEach.call(picks, function (pick) {
          pick.addEventListener('change', function () {
            var files = Array.prototype.slice.call(pick.files)
            pick.value = ''
            if (files.length && !busy) add(files)
          })
        })
        form.addEventListener('submit', function (e) {
          e.preventDefault()
          if (busy) return
          if (!taken.length && form.getAttribute('data-sends') === 'needed') { said.textContent = 'Take a photo of it, or choose the file, first.'; picks[0].focus(); return }
          var body = new FormData(form)
          body.delete('file')
          taken.forEach(function (t) { body.append('file', t.blob, t.name) })
          busy = true
          button.disabled = true
          button.textContent = 'Sending…'
          said.textContent = taken.length ? 'Sending. Keep this page open.' : ''
          var stop = function (text) { busy = false; button.disabled = false; button.textContent = words; said.textContent = text }
          fetch(form.action, { method: 'POST', body: body, credentials: 'same-origin' }).then(function (res) {
            if (res.ok && res.redirected) {
              if (res.url.split('#')[0] === location.href.split('#')[0]) location.reload()
              else location.href = res.url
              return
            }
            return res.text().then(function (t) {
              var alert = new DOMParser().parseFromString(t, 'text/html').querySelector('[role=alert], .flash.bad')
              stop(alert ? alert.textContent : "That didn't send. Try again, or ring the office.")
            })
          }).catch(function () { stop('No signal, so nothing was sent. Keep this page open and try again.') })
        })
      })
    })()
    `
