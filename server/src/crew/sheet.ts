import { ARRAYCALC_VIEWER, isArrayCalc, LOGO_SVG, nameWithLength, phoneShown, callSheet, sheetDocuments, fileLabel, fileSize, linkLabel, HOLDING, irishToday, jobOnHold, lateDayWord, lateLine, roadTimes, vanLine, vehicleName, type CallSheet, type OfficeDetails, type SheetDocument, type SheetKitLine, type SheetPerson } from '@sh/shared'
import type { Queryable } from '../db.ts'
import { getClient, getPhase, getProject, getVenue } from '../projects/store.ts'
import { lateOnOffers } from './late.ts'
import { CSS, officeBlock, STATUS_BAR, keepLine, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from './page.ts'
import { getCall, getPerson, offersForCall, openCallsFor } from './store.ts'
import { toBooking, vehiclesFor } from '../vehicles/store.ts'
import { roadOf } from '../vehicles/drives.ts'
import { crewAttachments } from '../documents/attachments.ts'

/**
 * A call sheet on a person's private link, /f/<token>/sheet/<call> (ADR
 * 0021): for a call they've accepted or are booked on, and only while it's
 * going ahead. The contact on the day sees the crew's numbers and the kit;
 * everyone else sees who's on by name and role, and the contact's number.
 */
export async function sheetFor(q: Queryable, personId: string, callId: string): Promise<CallSheet | undefined> {
  const call = await getCall(q, callId)
  if (!call || call.status !== 'open') return undefined
  const offers = await offersForCall(q, call.id)
  if (!offers.some((o) => o.personId === personId && HOLDING.includes(o.status))) return undefined

  const project = call.projectId ? await getProject(q, call.projectId) : undefined
  const phase = call.phaseId ? await getPhase(q, call.phaseId) : undefined
  const client = project?.clientId ? await getClient(q, project.clientId) : undefined
  const venueId = phase?.venueId ?? project?.venueId ?? null
  const venue = venueId ? await getVenue(q, venueId) : undefined

  // The whole phase's crew; a call not for one phase is a sheet of its own.
  const calls = phase ? await openCallsFor(q, { phaseId: phase.id }) : [call]
  const offersOf = new Map([[call.id, offers]])
  for (const c of calls) if (!offersOf.has(c.id)) offersOf.set(c.id, await offersForCall(q, c.id))
  const ids = new Set([...offersOf.values()].flat().map((o) => o.personId))
  if (phase?.contactId) ids.add(phase.contactId)
  const people = new Map<string, SheetPerson>()
  for (const id of ids) {
    const p = await getPerson(q, id)
    if (p) people.set(id, { id, name: p.name, phone: p.phone })
  }
  const contact = (phase?.contactId && people.get(phase.contactId)) || null
  const reader = contact?.id === personId ? 'contact' : 'crew'
  // Who's running late today (ADR 0028), for the contact on the day only: the rest of the crew never see it.
  const today = irishToday()
  const late = reader === 'contact' ? await lateOnOffers(q, [...offersOf.values()].flat().map((o) => o.id), today) : []

  return callSheet(
    {
      // On a job the client hasn't said yes to yet, the sheet opens by saying it's to hold the day (ADR 0150).
      job: project ? { name: project.name, notes: project.notes, hold: jobOnHold(project.status) } : { name: call.project, notes: '' },
      client: client ? { name: client.name, contacts: client.contacts } : null,
      phase: phase ? { name: phase.name, start: phase.start, end: phase.end, notes: phase.notes } : null,
      venue: venue ?? (call.venue ? { name: call.venue, address: '', notes: '' } : null),
      contact,
      calls: calls.map((c) => ({ ...c, offers: offersOf.get(c.id) ?? [] })),
      people,
      kit: reader === 'contact' && project ? await kitFor(q, project.id, phase?.id ?? null) : [],
      // The job's documents for the crew and its venue's (ADR 0196), for everyone on it.
      documents: sheetDocuments(await crewAttachments(q, project?.id ?? null, venue && 'id' in venue ? venue.id : null)),
      readerId: personId,
      // One said the evening before, for tomorrow, says so.
      late: late.map((l) => ({ personId: l.personId, line: l.day === today ? lateLine(l) : `${lateLine(l)} (${lateDayWord(l.day, today)})` })),
      // Who's driving what (ADR 0047), for everyone on it: how they get there, and who to ask about a lift.
      vans: project
        ? await Promise.all(
            (await vehiclesFor(q, project.id, phase?.id ?? null)).map(async (v) => {
              // When it leaves and is back, as the planner works it out (user flows of 24 November 2026, gap 5).
              const booking = toBooking(v)
              const times = roadTimes(await roadOf(q, booking), booking)
              return { name: vehicleName(v), start: v.start_day, end: v.end_day, driver: v.driver, notes: v.notes, ...(times ? { times } : {}) }
            })
          )
        : [],
    },
    reader
  )
}

/** The phase's kit and the whole job's, as a crew chief loads the van. */
async function kitFor(q: Queryable, projectId: string, phaseId: string | null): Promise<SheetKitLine[]> {
  const { rows } = await q.query<{ name: string; length_m: number | string | null; colour: string | null; department: SheetKitLine['department']; qty: number; subhire_qty: number; supplier: string }>(
    `SELECT m.name, m.length_m, m.colour, m.department, k.qty, k.subhire_qty, k.supplier
       FROM kit_lines k JOIN models m ON m.id = k.model_id
      WHERE k.project_id = $1 AND (k.phase_id IS NULL OR k.phase_id = $2)`,
    [projectId, phaseId]
  )
  return rows.map((r) => ({ name: nameWithLength({ name: r.name, lengthM: r.length_m === null ? null : Number(r.length_m), colour: r.colour }), department: r.department, qty: r.qty, subhireQty: r.subhire_qty, supplier: r.supplier }))
}

const h = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const lines = (s: string) => h(s).replace(/\n/g, '<br>')
const tel = (phone: string) => `<a href="tel:${h(phone.replace(/[^\d+]/g, ''))}">${h(phoneShown(phone))}</a>`
/** Who to ask for at the venue (ADR 0119), in the words the app and the message use, with their number to press. */
const venueContactHtml = (c: { name: string; role: string; phone: string | null }) =>
  `At the venue, ask for <b>${h(c.name)}</b>${c.role ? ` (${h(c.role)})` : ''}${c.phone ? ` on ${tel(c.phone)}` : ''}.`

/** The way to the venue in 3D (ADR 0330), its size said as it's a lot to fetch on a phone's data. */
const plan3d = (d: SheetDocument, base: string, callId: string) =>
  `<li><a class="sheet-link" href="${h(base)}/sheet/${encodeURIComponent(callId)}/venue/${encodeURIComponent(d.id)}">${d.title === '3D plan' ? 'See it in 3D' : `See it in 3D: ${h(d.title)}`} ›</a><small>The building to turn and look round, with what's marked on it${d.file ? ` · ${fileSize(d.file.bytes)}` : ''}</small></li>`

/** How to open an ArrayCalc file (ADR 0342), said once, under the first. */
const VIEWER_HTML = `<small>It opens in ${ARRAYCALC_VIEWER.name}, d&amp;b's free app. Get that first (<a href="${ARRAYCALC_VIEWER.iphone}" rel="noreferrer noopener" target="_blank">iPhone</a> or <a href="${ARRAYCALC_VIEWER.android}" rel="noreferrer noopener" target="_blank">Android</a>), then press the file and choose the app to open it with.</small>`

/** What the job has beside its call sheet, drawn by the pages that show it. */
export interface SheetExtras {
  /** How many LED screens, for the way to their wiring plan. */
  screens?: number
  /** The links to its fly sheets (fly-page.ts). */
  fly?: string
  /** What keeps those on the phone, as a script of the page's. */
  keeps?: string
}

export function renderSheet(s: CallSheet, base: string, office: OfficeDetails | null | undefined, callId: string, { screens = 0, fly = '', keeps = '' }: SheetExtras = {}): string {
  const mine = s.calls.filter((c) => c.crew.some((p) => p.me))
  // The venue's 3D plans are under Where, with its map (ADR 0330); the rest are its documents.
  const plans = s.documents?.filter((d) => d.file?.type === 'venue') ?? []
  const documents = s.documents?.filter((d) => d.file?.type !== 'venue') ?? []
  const viewer = documents.find((d) => isArrayCalc(d.file?.type))
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>Call sheet: ${h(s.job)}${s.phase ? `, ${h(s.phase)}` : ''}</title>
<style>${CSS}${SHEET_CSS}</style>
</head>
<body>
<main class="sheet">
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><small>Call sheet</small></div></header>
  ${officeBlock(office)}
  <a class="back" href="${h(base)}">‹ Your work</a>
  <section class="head">
    <h1>${h(s.job)}${s.phase ? ` <span>${h(s.phase)}</span>` : ''}</h1>
    <p class="when">${h(s.when)}</p>
    ${s.client ? `<p class="small">For ${h(s.client.name)}</p>` : ''}
    ${s.hold ? `<p class="hold-line">${h(s.hold)}</p>` : ''}
  </section>

  ${mine
    .map((c) => {
      const me = c.crew.find((p) => p.me)!
      // What the call needs as it is now (ADR 0028), so a card asked for since the offer isn't missed on the day.
      return `<section class="you"><h2>You</h2><p><b>${h(c.role)}</b>${c.callTime ? `, call <b>${h(c.callTime)}</b>` : ''}${me.days || c.days ? `, ${h(me.days ?? c.days)}` : ''}${c.department ? `, ${h(c.department)}` : ''}${me.status === 'to confirm' ? ' <small>(the office will confirm)</small>' : ''}</p>${c.needs ? `<p>Needs ${h(c.needs)}.</p>` : ''}${c.details ? `<p class="details">${lines(c.details)}</p>` : ''}</section>`
    })
    .join('')}

  ${
    s.contact
      ? `<section class="contact"><h2>On the day</h2>${
          s.contact.me
            ? '<p>You\'re the contact on the day: crew will ring you. Their numbers are below.</p>'
            : `<p>Ring <b>${h(s.contact.name)}</b>${s.contact.phone ? ` on ${tel(s.contact.phone)}` : ''}.</p>`
        }</section>`
      : ''
  }

  ${
    // Under who to ring, as it's what the contact on the day acts on first (ADR 0028).
    s.late?.length
      ? `<section class="late"><h2>Running late</h2><ul>${s.late
          .map((l) => `<li><b>${h(l.name)}</b>: ${h(l.line)}${l.phone ? ` · ${tel(l.phone)}` : ''}</li>`)
          .join('')}</ul></section>`
      : ''
  }

  ${
    s.venue
      ? `<section><h2>Where</h2><p><b>${h(s.venue.name)}</b>${s.venue.address ? `<br>${lines(s.venue.address)}` : ''}</p>
    <p><a class="map" href="${h(s.venue.map)}">Open the map</a></p>${plans.length ? `<ul class="docs">${plans.map((d) => plan3d(d, base, callId)).join('')}</ul>` : ''}${s.venue.notes ? `<p class="details">${lines(s.venue.notes)}</p>` : ''}${
      s.venue.contact ? `<p>${venueContactHtml(s.venue.contact)}</p>` : ''
    }</section>`
      : ''
  }

  ${s.vans?.length ? `<section><h2>Vehicles</h2><ul>${s.vans.map((v) => `<li>${h(vanLine(v))}</li>`).join('')}</ul></section>` : ''}

  ${s.notes.phase ? `<section><h2>${h(s.phase || 'Running order')}</h2><p class="details">${lines(s.notes.phase)}</p></section>` : ''}
  ${s.notes.job ? `<section><h2>About the job</h2><p class="details">${lines(s.notes.job)}</p></section>` : ''}

  ${
    // The job's PA hangs (ADR 0390), over the documents: what a rigger opens this page for.
    fly
  }

  ${
    // Under the notes, as the stage plot or run sheet is what they read them against (ADR 0196). A file opens through
    // this link, so it's theirs alone to open; a link alone opens where it's shared.
    documents.length
      ? `<section id="documents"><h2>Documents</h2><ul class="docs">${documents
          .map((d) => {
            const href = d.file ? `${h(base)}/sheet/${encodeURIComponent(callId)}/documents/${encodeURIComponent(d.id)}` : h(d.link ?? '')
            const about = [d.kind, d.of === 'venue' ? 'from the venue' : '', d.file ? fileLabel(d.file) : d.link ? linkLabel(d.link) : 'a link', d.added].filter(Boolean).join(' · ')
            return `<li><a class="sheet-link" href="${href}"${d.file ? '' : ' rel="noreferrer noopener" target="_blank"'}>${h(d.title)}${isArrayCalc(d.file?.type) ? ', for ArrayCalc' : ''} ›</a><small>${h(about)}</small>${d === viewer ? VIEWER_HTML : ''}</li>`
          })
          .join('')}</ul></section>`
      : ''
  }

  ${
    // The job's LED screens, wired (ADR 0212): with the documents, as what the screen is built by. Drawn through this
    // link from the quote, which a crew phone is never sent.
    screens
      ? `<section id="wiring"><h2>${screens > 1 ? 'LED screens' : 'LED screen'}</h2><ul class="docs"><li><a class="sheet-link" href="${h(base)}/sheet/${encodeURIComponent(callId)}/wiring">Wiring plan ›</a><small>${
          screens > 1 ? 'Each screen' : 'The screen'
        } from behind: every data line with its port, every power circuit with its way.</small></li></ul></section>`
      : ''
  }

  <section><h2>Crew</h2>
    ${s.calls
      .map(
        (c) => `<article class="call"><p><b>${c.callTime ? `${h(c.callTime)} · ` : ''}${h(c.role)}</b>${c.department ? ` <small>${h(c.department)}</small>` : ''}${c.days ? ` <small>${h(c.days)}</small>` : ''}${c.needs ? ` <small>needs ${h(c.needs)}</small>` : ''}</p>
      ${
        c.crew.length
          ? `<ul>${c.crew
              .map(
                (p) =>
                  `<li${p.me ? ' class="me"' : ''}>${h(p.name)}${p.me ? ' (you)' : ''}${p.days ? ` <small>${h(p.days)}</small>` : ''}${p.status === 'to confirm' && !p.me ? ' <small>to confirm</small>' : ''}${p.phone ? ` · ${tel(p.phone)}` : ''}${p.late ? ` <small class="late">${h(p.late)}</small>` : ''}</li>`
              )
              .join('')}</ul>`
          : '<p class="small">To be confirmed.</p>'
      }</article>`
      )
      .join('')}
  </section>

  ${
    s.kit?.length
      ? `<section><h2>Kit</h2>${s.kit
          .map(
            (d) =>
              `<article class="call"><p><b>${h(d.department)}</b></p><ul>${d.lines.map((l) => `<li>${l.qty} × ${h(l.name)}${l.note ? ` <small>${h(l.note)}</small>` : ''}</li>`).join('')}</ul></article>`
          )
          .join('')}</section>`
      : ''
  }

  <footer>
    <span>This sheet shows what the office has as you open it: open it again on the day for any changes.</span>
    ${keepLine(base, 'answer for you')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script>${keeps}</body>
</html>`
}

/** Not this person's, or the job's changed since the link was sent. */
export function renderNoSheet(base: string, what: 'call sheet' | 'timesheet' = 'call sheet', words?: string): string {
  return `<!doctype html><html lang="en-IE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex"><title>Session Hire</title><style>${CSS}${SHEET_CSS}</style></head>
<body><main><header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b></div></header>
<p class="flash warn">${words ? h(words) : `There's no ${what} here for you: you may not be booked on it any more, or the job has changed.`}</p>
<a class="back" href="${h(base)}">‹ Your work</a></main><script>${TEXT_SIZE_SCRIPT}</script></body></html>`
}

export const SHEET_CSS = `
.sheet h1{margin:0;font-size:1.4rem;line-height:1.2}.sheet h1 span{font-weight:500;color:var(--muted)}
.head{gap:4px}.when{margin:0;font-weight:600}
.sheet section{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px;gap:8px}
.sheet section.head{background:none;border:0;padding:0}
.sheet section p{margin:0}.sheet h2{margin:0}
.you{border-left:4px solid var(--ink)!important}.contact{border-left:4px solid var(--accent)!important}
.call{display:grid;gap:4px;padding-top:8px;border-top:1px solid var(--line)}.call:first-of-type{border-top:0;padding-top:0}
.call ul{margin:0;padding-left:1.1em;display:grid;gap:2px}.call small,.head small{color:var(--muted)}
.call li.me{font-weight:600}
.sheet section.late{border-left:4px solid var(--warn)!important}.sheet section.late ul{margin:0;padding-left:1.1em;display:grid;gap:2px}.call small.late{color:var(--warn);font-weight:600}
a[href^="tel:"]{white-space:nowrap}
.map{display:inline-flex;align-items:center;min-height:44px}
.docs{list-style:none;margin:0;padding:0;display:grid;gap:12px}.docs li{display:grid;gap:4px}.docs .sheet-link{display:flex;align-items:center;min-height:44px;box-sizing:border-box}.docs small{color:var(--muted)}
@media print{
  :root{--bg:#fff;--panel:#fff;color-scheme:light}
  .back,footer span:last-child{display:none}
  .docs .sheet-link{border:0;padding:0;min-height:0}
  main{max-width:none;padding:0}
  .sheet section{break-inside:avoid}
}
`
