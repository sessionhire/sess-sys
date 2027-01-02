import {
  boxSaid,
  dateLabel,
  FLY_NOT_A_SIGN_OFF,
  hangInWords,
  HOLDING,
  irishClock,
  irishDay,
  irishToday,
  LOGO_SVG,
  NOT_GIVEN,
  PA_BOXES,
  stampLabel,
  ticksThatCount,
  toTick,
  weekdayLabel,
  type FlyIssue,
  type FlyRow,
  type FlySheet,
} from '@sh/shared'
import type { Queryable } from '../db.ts'
import { issuedSheetsOf } from '../fly-sheets/store.ts'
import { getProject } from '../projects/store.ts'
import { KEEP_SCRIPT } from './fly-keep.ts'
import { CSS, h, keepLine, STATUS_BAR, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'
import { SHEET_CSS } from './sheet.ts'
import { getCall, getPerson, offersForCall } from './store.ts'

/**
 * A job's fly sheet on a person's private link, beside their call sheet: /f/<token>/sheet/<call>/fly/<sheet> (ADR 0390).
 * For whoever the call sheet is for, and only while it is. It's the sheet as it was issued: what's being typed since is
 * the office's until someone checks it and puts their name to it.
 *
 * The page reads without its script, as every page under a link does. With it, a line is ticked as it's done and the
 * others on the hang see it; with no signal the ticks wait on the phone, and the page opens from the copy kept there.
 */

/** A tick as the page shows it: who, and when in words, worked out here so every phone says the same. */
interface SaidTick {
  row: string
  who: string
  when: string
}
/** Where a sheet stands, as the page asks for it every half a minute. */
export interface FlyState {
  /** When this was read, for a page to go by the later of two. */
  at: string
  version: number
  ticks: SaidTick[]
}

export interface FlyPage {
  job: string
  sheet: FlySheet
  issue: FlyIssue
  by: string
  state: FlyState
  /** The last day a phone keeps its copy: the day after the job is over. */
  keepUntil: string
}

const whenSaid = (at: string) => (irishDay(at) === irishToday() ? irishClock(at) : `${weekdayLabel(irishDay(at))} ${irishClock(at)}`)

async function stateOf(q: Queryable, sheet: FlySheet, issue: FlyIssue): Promise<FlyState> {
  const ticks = [...ticksThatCount(issue, sheet.ticks).values()]
  const names = new Map<string, string>()
  for (const by of new Set(ticks.flatMap((t) => t.by ?? []))) names.set(by, (await getPerson(q, by))?.name ?? '')
  return { at: new Date().toISOString(), version: issue.version, ticks: ticks.map((t) => ({ row: t.row, who: names.get(t.by ?? '') || 'someone', when: whenSaid(t.at) })) }
}

/** The job of a call this person is on, while it's going ahead. */
async function jobFor(q: Queryable, personId: string, callId: string): Promise<string | undefined> {
  const call = await getCall(q, callId)
  if (!call || call.status !== 'open' || !call.projectId) return undefined
  return (await offersForCall(q, call.id)).some((o) => o.personId === personId && HOLDING.includes(o.status)) ? call.projectId : undefined
}

/** The fly sheets a call sheet links to, for whoever it has been settled is on it. */
export async function flySheetsOfCall(q: Queryable, callId: string): Promise<FlySheet[]> {
  const call = await getCall(q, callId)
  return call?.projectId ? issuedSheetsOf(q, call.projectId) : []
}

/** One of them for one of the people on the call; nothing where it isn't theirs, or isn't there any more. */
export async function flyFor(q: Queryable, personId: string, callId: string, sheetId: string): Promise<FlyPage | undefined> {
  const jobId = await jobFor(q, personId, callId)
  const sheet = jobId ? (await issuedSheetsOf(q, jobId)).find((s) => s.id === sheetId) : undefined
  const project = jobId ? await getProject(q, jobId) : undefined
  if (!sheet?.issued || !project) return undefined
  const { rows } = await q.query<{ last: string | null }>('SELECT max(end_day)::text AS last FROM phases WHERE project_id = $1', [project.id])
  const last = rows[0]?.last ?? (await getCall(q, callId))?.end ?? irishToday()
  const over = new Date(`${last > irishToday() ? last : irishToday()}T12:00:00Z`)
  over.setUTCDate(over.getUTCDate() + 1)
  return {
    job: project.name,
    sheet,
    issue: sheet.issued,
    by: (sheet.issued.by && (await getPerson(q, sheet.issued.by))?.name) || 'the office',
    state: await stateOf(q, sheet, sheet.issued),
    keepUntil: over.toISOString().slice(0, 10),
  }
}

/** The call sheet's way to each, kept on the phone as it opens (KEEP_SCRIPT), with a word where it changed since this person read it. */
export function flyLinks(sheets: readonly FlySheet[], base: string, callId: string, personId: string): string {
  if (!sheets.length) return ''
  return `<section id="fly"><h2>${sheets.length > 1 ? 'Fly sheets' : 'Fly sheet'}</h2><ul class="docs">${sheets
    .map((s) => {
      const href = `${h(base)}/sheet/${encodeURIComponent(callId)}/fly/${encodeURIComponent(s.id)}`
      const read = s.opened.find((o) => o.personId === personId)?.version
      const news = read !== undefined && read < s.issued!.version
      return `<li><a class="sheet-link" href="${href}" data-keep="${s.issued!.version}">${h(s.name)} ›</a><small>${h(hangInWords(s))}, each box's angle from the top down · version ${s.issued!.version}, ${h(stampLabel(s.issued!.at))}</small>${news ? '<small class="was">Changed since you opened it</small>' : ''}</li>`
    })
    .join('')}</ul></section>`
}

/** One line: its tick where it's something to do, what goes there and the number it's set to, and what it was if it changed. */
function row(r: FlyRow, version: number): string {
  const id = `line-${r.key}`
  const said = `<span class="fly-what"><b>${h(r.label)}</b>${r.what ? ` <span>${h(r.what)}</span>` : ''}</span>`
  const value = r.value === null ? `<strong class="was">${NOT_GIVEN}</strong>` : r.value ? `<strong>${h(r.value)}</strong>` : ''
  const changed = r.was === undefined ? '' : `<small class="was">Changed in version ${r.since}${r.since === version ? '' : ` (this is ${version})`}, was ${h(r.was)}</small>`
  return r.tick
    ? `<li data-row="${h(r.key)}"><label for="${id}"><input type="checkbox" id="${id}" disabled>${said}${value}${changed}<small data-by></small></label></li>`
    : `<li><div class="fly-read">${said}${value}${changed}</div></li>`
}

export function renderFly(f: FlyPage, base: string, callId: string): string {
  const { issue, sheet } = f
  const lines = (keys: RegExp) => issue.rows.filter((r) => keys.test(r.key)).map((r) => row(r, issue.version)).join('')
  const path = `${new URL(base).pathname}/sheet/${encodeURIComponent(callId)}/fly/${encodeURIComponent(sheet.id)}`
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>Fly sheet: ${h(sheet.name)}, ${h(f.job)}</title>
<style>${CSS}${SHEET_CSS}${FLY_CSS}</style>
</head>
<body>
<main class="sheet fly" data-fly="${h(path)}" data-version="${issue.version}" data-state="${h(JSON.stringify(f.state))}">
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><small>Fly sheet</small></div></header>
  <a class="back" href="${h(base)}/sheet/${encodeURIComponent(callId)}">‹ Call sheet</a>
  <section class="head">
    <h1>${h(sheet.name)} <span>${h(f.job)}</span></h1>
    <p class="when">Version ${issue.version}, checked and issued by ${h(f.by)}, ${h(stampLabel(issue.at))}</p>
    <p class="small">${h(hangInWords(sheet))}. Typed from ${h(sheet.design)}.</p>
  </section>
  <div class="fly-bar">
    <p data-count>${f.state.ticks.length} of ${toTick(issue)} done</p>
    <p data-signal hidden role="status"></p>
    <div data-newer hidden role="alert"><p></p><button type="button" class="yes"></button></div>
  </div>
  ${
    issue.changes.length
      ? `<section class="fly-changes"><h2>Changed in version ${issue.version}</h2><ul>${issue.changes.map((c) => `<li>${h(c)}</li>`).join('')}</ul><p class="small">Each changed line needs doing and ticking again.</p></section>`
      : ''
  }
  ${sheet.note ? `<section><h2>Note</h2><p class="details">${h(sheet.note).replace(/\n/g, '<br>')}</p></section>` : ''}
  <section><h2>From the top down</h2>
    <ol class="fly-rows">${lines(/^(frame|b\d+)$/)}</ol>
    ${PA_BOXES[sheet.box].angles ? "<p class=\"small\">Each box's angle is the joint to the box above it.</p>" : `<p class="small">${h(boxSaid(sheet.box))} boxes set their own angles, so there are none to set.</p>`}
  </section>
  <section><h2>How high it goes</h2><ul class="fly-rows">${lines(/^(top|bottom)$/)}</ul></section>
  <section><h2>What it weighs</h2><ul class="fly-rows">${lines(/^(weight|p\d+)$/)}</ul></section>
  <p class="small">${h(FLY_NOT_A_SIGN_OFF)}</p>
  <footer>
    <span data-kept hidden>Kept on this phone until ${h(dateLabel(f.keepUntil))}, so it opens with no signal.</span>
    <span class="fly-paper">Printed from version ${issue.version}. Check the page on your phone for a newer one before the hang goes up.</span>
    ${keepLine(base, 'answer for you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script><script>${FLY_SCRIPT}</script><script>${KEEP_SCRIPT}</script></body>
</html>`
}

/**
 * A line is a row as tall as a gloved thumb with its number the largest thing on it, read at arm's length. One done goes
 * quiet, so the next to do stands out; what changed is in the attention colour until it's done.
 */
const FLY_CSS = `
.fly-bar{position:sticky;top:0;z-index:1;margin:0 -16px;padding:8px max(16px,env(safe-area-inset-right)) 8px max(16px,env(safe-area-inset-left));background:var(--bg);border-bottom:1px solid var(--line);display:grid;gap:8px}
.fly-bar p{margin:0}.fly-bar [data-count]{font-weight:600;font-variant-numeric:tabular-nums}.fly-bar [data-signal]{color:var(--muted)}
.fly-bar [data-newer]:not([hidden]){display:grid;gap:8px;padding:12px 16px;border-radius:10px;background:var(--warn-soft);color:var(--warn);font-weight:600}
html:has(.fly-bar){scroll-padding-top:96px}
.sheet section.fly-changes{border-left:4px solid var(--warn)}.fly-changes ul{margin:0;padding-left:1.1em;display:grid;gap:4px}
.fly-rows{list-style:none;margin:0;padding:0}
.fly-rows li{border-top:1px solid var(--line)}.fly-rows li:first-child{border-top:0}
.fly-rows :is(label,.fly-read){display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px;row-gap:2px;align-items:center;min-height:56px;padding:8px 0;font-size:1rem}
.fly-rows[class] li>label{grid-template-columns:28px minmax(0,1fr) auto;cursor:pointer}
.fly-rows input[type=checkbox]{width:28px;height:28px;margin:0;padding:0;accent-color:var(--accent);cursor:inherit}
.fly-rows strong{white-space:nowrap;font-size:1.4rem;line-height:1.2;text-align:right;font-variant-numeric:tabular-nums}.fly-rows strong.was{font-size:1rem}
.fly-what span{color:var(--muted)}.fly-rows small{color:var(--muted);font-size:.875rem}.fly-rows small.was{color:var(--warn)}
.fly-rows label small{grid-column:2/-1}.fly-rows .fly-read small{grid-column:1/-1}.fly-rows small:empty{display:none}
.fly-rows .done :is(b,strong){color:var(--muted);font-weight:500}.fly-rows .done small.was{color:var(--muted);font-weight:500}
@media (hover:hover){.fly-rows label:has(:enabled):hover{background:var(--wash-hover)}}
.fly-rows label:has(:enabled):active{background:var(--wash-pressed)}
.fly-paper{display:none}
@media print{
  @page{margin:12mm}
  .fly-bar{display:none}.fly-paper{display:block}footer [data-kept]{display:none}
  .sheet.fly{gap:8px;font-size:11px}.sheet.fly section{padding:6px 10px;gap:2px}.sheet.fly section.head{padding:0}
  .sheet.fly .fly-rows :is(label,.fly-read){min-height:0;padding:2px 0;font-size:11px}.sheet.fly .fly-rows strong{font-size:14px}
  .sheet.fly .fly-rows input[type=checkbox]{width:14px;height:14px}.sheet.fly .fly-rows li>label{grid-template-columns:16px minmax(0,1fr) auto}
  .sheet.fly :is(.small,.fly-rows small){font-size:10px}
}
`

/**
 * Ticks (ADR 0390). Each is drawn as it's pressed, waits on the phone, and goes when it can; the answer is where the
 * sheet stands, with everyone's. Asked again every half a minute while it's on the screen, and as the signal comes back
 * or the phone is woken. A newer version is said at the top, and nothing more is ticked until it's the one in front of
 * them. Named by its hash in the pages' policy (app.ts), so it is kept exactly as it is here.
 */
export const FLY_SCRIPT = `
    (function () {
      var main = document.querySelector('main[data-fly]')
      if (!main) return
      var at = main.dataset.fly, version = Number(main.dataset.version), KEY = 'sh.f.fly.' + at
      var state = JSON.parse(main.dataset.state), kept = null
      try { kept = JSON.parse(localStorage.getItem(KEY)) } catch (e) {}
      var waiting = (kept && kept.waiting) || [], opened = (kept && kept.opened) || null
      // A page from the phone's own copy was drawn a while ago: what was last heard is later.
      if (kept && kept.state && kept.state.at > state.at) state = kept.state
      var keep = function () { try { localStorage.setItem(KEY, JSON.stringify({ state: state, waiting: waiting, opened: opened })) } catch (e) {} }

      var rows = [].slice.call(main.querySelectorAll('[data-row]'))
      var count = main.querySelector('[data-count]'), signal = main.querySelector('[data-signal]'), newer = main.querySelector('[data-newer]')
      var OK = '', NONE = 'none', AGAIN = 'again', GONE = 'gone'
      var told = OK
      var clock = function (iso) { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Dublin' }) }
      var say = function (el, text) { if (el.textContent !== text) el.textContent = text }

      var draw = function () {
        var on = {}
        state.ticks.forEach(function (t) { on[t.row] = 'Done by ' + t.who + ', ' + t.when })
        waiting.forEach(function (t) { if (t.on) on[t.row] = 'Done by you, ' + clock(t.at) + (told === OK ? '' : '. Saved on this phone'); else delete on[t.row] })
        var old = state.version > version, shut = old || told === GONE || told === AGAIN, done = 0
        rows.forEach(function (li) {
          var box = li.querySelector('input'), by = on[li.dataset.row]
          box.checked = !!by
          box.disabled = shut
          li.classList.toggle('done', !!by)
          say(li.querySelector('[data-by]'), by || '')
          if (by) done++
        })
        say(count, done + ' of ' + rows.length + ' done')
        say(signal, told === NONE ? 'No signal. This is as it was at ' + clock(state.at) + '. Ticks are saved on this phone and go when it\\'s back.' : '')
        signal.hidden = told !== NONE
        newer.hidden = !shut
        if (shut) {
          say(newer.querySelector('p'), told === GONE ? "This sheet isn't here any more. Ask whoever is running the job before going on." : old ? 'Version ' + state.version + ' is out. Stop and load it before going on: this one is out of date.' : 'Load the page again to carry on.')
          var press = newer.querySelector('button')
          press.hidden = told === GONE
          say(press, old ? 'Load version ' + state.version : 'Load it again')
        }
      }

      var sending = false, more = false
      var send = function () {
        if (sending) { more = true; return }
        sending = true
        var sent = waiting.slice(), stop = new AbortController(), timer = setTimeout(function () { stop.abort() }, 12000)
        var body = { sentAt: new Date().toISOString(), version: version, ticks: sent }
        if (!opened || opened.version !== version) opened = { version: version, at: body.sentAt, told: false }
        if (!opened.told) body.openedAt = opened.at
        keep()
        fetch(at, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: stop.signal, cache: 'no-store' }).then(function (res) {
          if (res.status >= 500 || res.status === 429) throw new Error(String(res.status))
          // Not an answer about the sheet but a page: they've been signed out, or the link asks for a code again.
          if ((res.headers.get('content-type') || '').indexOf('application/json') !== 0) { told = AGAIN; return }
          if (res.status === 404) {
            told = GONE
            if ('caches' in window) caches.open('sh-fly').then(function (c) { return c.delete(at) }).catch(function () {})
            return
          }
          if (!res.ok) { told = AGAIN; return }
          return res.json().then(function (now) {
            told = OK
            state = now
            opened.told = true
            waiting = waiting.filter(function (t) { return !sent.some(function (s) { return s.row === t.row && s.at === t.at }) })
          })
        }).catch(function () { told = NONE }).then(function () {
          clearTimeout(timer)
          sending = false
          keep()
          draw()
          if (more) { more = false; if (told === OK) send() }
        })
      }

      rows.forEach(function (li) {
        li.querySelector('input').addEventListener('change', function (e) {
          waiting = waiting.filter(function (t) { return t.row !== li.dataset.row })
          waiting.push({ row: li.dataset.row, on: e.target.checked, version: version, at: new Date().toISOString() })
          keep()
          draw()
          send()
        })
      })
      newer.querySelector('button').addEventListener('click', function () { location.reload() })
      var look = function () { if (document.visibilityState === 'visible' && told !== GONE) send() }
      setInterval(look, 30000)
      addEventListener('online', look)
      addEventListener('offline', function () { told = NONE; draw() })
      addEventListener('pageshow', function (e) { if (e.persisted) look() })
      document.addEventListener('visibilitychange', look)
      if (!navigator.onLine) told = NONE
      draw()
      look()
    })()
    `
