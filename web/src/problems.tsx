import { dayLabel, DEPARTMENT_LABELS, GRADE_LABELS, isGrade, levelLabel, normaliseNumber, quoteNumberLabel, ROLE_LABELS, spanLabel, STEP_LABELS, type JobStep, type Department, type Mutation, type Role, type View, shownName } from '@sh/shared'
import { attachmentTitleInSentence, titleInSentence } from '@sh/shared'
import { foldProblems, orderNumber, quoteChanges, typedInto } from '@sh/shared'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { reasonOf } from './act.tsx'
import { when } from './format.ts'
import { client } from './sync.ts'
import { thisDevice } from './thisDevice.ts'

/**
 * Changes that weren't done (audit finding 11). A change the server turns
 * down after a sync used to show only on the screen of its own area: an
 * offer sent from a job's page was refused on the Crew tab, and a scan
 * refused on a pick list was invisible from Stock or the job. Now every
 * screen's top bar counts them all, beside what's waiting, and one list
 * opens from it, inside the bar, saying what was asked, when, and why not,
 * in plain words, until each is dismissed. A change this device turns down
 * before keeping it isn't here: that's said where it was asked for
 * (act.tsx).
 *
 * Text the person typed into a change that was turned down is kept with
 * it, to copy, until it's dismissed (audit, 18 October 2026, finding 5): a
 * job sheet typed with no signal that met a newer one from the office is
 * turned down rather than saved over it, and the words aren't lost.
 *
 * A form that saves itself is one entry however many of its saves were
 * turned down, and a quote's says what it would have changed (audit,
 * 1 January 2027; shared/src/not-done.ts).
 */

/** The count for the top bar and the list for under it, wired together: the count opens and closes the list. */
export function useNotDone(view: View): { count: ReactNode; list: ReactNode } {
  const [open, setOpen] = useState(false)
  // Counted as they're listed: eight saves of one quote turned down for one reason are one thing not done.
  const n = foldProblems(view.problems).length
  // The server keeps saying no to everything this device sends: the same list says so, with what's waiting there to copy.
  const stuck = view.connection === 'refused' && view.pendingCount > 0
  // Dismissing the last one closes the list, so the next refusal doesn't pop it open unasked.
  useEffect(() => {
    if (n === 0 && !stuck) setOpen(false)
  }, [n, stuck])
  // The count sits in a live region that's there before any refusal arrives, which is what a screen reader needs to read the change out (audit finding 22).
  return {
    count: (
      <span className="not-done-live" aria-live="polite">
        {(n > 0 || stuck) && (
          <button type="button" className="not-done" aria-expanded={open} aria-label={n > 0 ? undefined : 'Why it isn’t sending'} onClick={() => setOpen(!open)}>
            {n > 0 ? `${n} not done` : 'Why?'}
          </button>
        )}
      </span>
    ),
    list: open && (n > 0 || stuck) ? <NotDoneList view={view} stuck={stuck} /> : null,
  }
}

/** Changes listed under "Not sent" before the rest are counted: the list is for copying what was typed, not for reading a day's work. */
const NOT_SENT_SHOWN = 20

/**
 * What's waiting while the server says no to every send (audit, 1 January 2027). The bar said "No signal" and the phone
 * tried for ever; now it says it isn't sending, and here is what that means for the person: nothing is lost, it's the
 * office's to put right, and what they typed can be copied out meanwhile.
 */
function NotSent({ view, say }: { view: View; say: (m: Mutation) => string }) {
  // Read as the view changes: the count in it is of these.
  const waiting = view.pendingCount ? client.unsent : []
  const shown = waiting.slice(0, NOT_SENT_SHOWN)
  const many = waiting.length !== 1
  return (
    <div className="row not-sent">
      <div>
        <b>{many ? `${waiting.length} changes` : 'A change'} not sent yet</b>
        <p>
          Session Hire has turned down what {thisDevice()} sent, several times running, so this isn’t the signal. {many ? 'They are' : 'It is'} kept here, and {thisDevice()} keeps trying. Tell the office: it’s theirs
          to put right. Anything you typed is under each, to copy.
        </p>
        <ul>
          {shown.map((m) => (
            <li key={m.id}>
              {say(m)}
              <Typed m={m} view={view} />
            </li>
          ))}
        </ul>
        {waiting.length > shown.length && <p className="meta">And {waiting.length - shown.length} more.</p>}
      </div>
    </div>
  )
}

function NotDoneList({ view, stuck }: { view: View; stuck: boolean }) {
  const say = describer(view)
  // Newest first: the one that just arrived is the one to read.
  const problems = foldProblems(view.problems).reverse()
  return (
    <section className="card attention not-done-list" aria-label="Not done" aria-live="polite">
      <h2>Not done</h2>
      {stuck && <NotSent view={view} say={say} />}
      {problems.length > 0 && <p className="hint">The server turned these down, so they weren't made. Sort out what each says and ask again, or dismiss it. Anything you typed stays here to copy until you do.</p>}
      {problems.map(({ newest: p, oldest, ids }) => {
        const times = ids.length
        const what = times > 1 ? `${say(p.mutation)}, ${times.toLocaleString('en-IE')} times` : say(p.mutation)
        return (
          <div className="row" key={p.mutation.id}>
            <div>
              <b>{what}</b>
              <p>{reasonOf(p.reason.message)}</p>
              <Typed m={p.mutation} view={view} />
              <p className="meta">
                {times > 1 ? `Asked from ${when(oldest.mutation.createdAt)} to ${when(p.mutation.createdAt)}` : `Asked ${when(p.mutation.createdAt)}`}
                {p.at.slice(0, 16) !== p.mutation.createdAt.slice(0, 16) && `, turned down ${when(p.at)}`}
              </p>
            </div>
            <button type="button" className="link quiet" onClick={() => void client.dismissProblem(ids)} aria-label={`Dismiss: ${what}`}>
              Dismiss
            </button>
          </div>
        )
      })}
    </section>
  )
}

/** What was typed, ready to paste: the text alone when there's one piece, each under its name when there are more. */
function typedOf(m: Mutation, view: View): string {
  const args = (m.args ?? {}) as Record<string, unknown>
  // A quote is lines and figures more than words: what the save would have changed in the quote as it stands, a line each.
  if (m.name === 'quote.save') return quoteChanges(args, typeof args.id === 'string' ? view.money.quote(args.id) : undefined).join('\n')
  const typed = typedInto(m.name, args)
  return typed.length === 1 ? typed[0]!.text : typed.map(({ label, text }) => `${label}:\n${text}`).join('\n\n')
}

/** What was typed into a change that wasn't made, folded away, to copy. Where the browser won't copy, the text is selected for the person to. */
function Typed({ m, view }: { m: Mutation; view: View }) {
  const text = typedOf(m, view)
  // A quote's is what was changed, which is more than was typed: lines added and taken off, a price, a count.
  const name = m.name === 'quote.save' ? 'What you changed' : 'What you typed'
  const [copied, setCopied] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  if (!text) return null
  const select = () => box.current?.select()
  const copy = () => {
    if (!navigator.clipboard) return select()
    void navigator.clipboard.writeText(text).then(() => setCopied(true), select)
  }
  return (
    <details className="typed">
      <summary>{name}</summary>
      <textarea ref={box} readOnly value={text} rows={Math.min(8, text.split('\n').length + 1)} aria-label={name} onFocus={select} />
      <button type="button" onClick={copy}>
        {copied ? 'Copied' : `Copy ${name.toLowerCase()}`}
      </button>
    </details>
  )
}

const str = (v: unknown, or: string) => (typeof v === 'string' && v.trim() ? v.trim() : or)
const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('en-IE') : 'some')

/**
 * What a change asked for, in words, from what this device knows: "Offer
 * Audio tech on Electric Picnic to Aoife Byrne". A refused change made
 * nothing, so what it would have made is read from its own arguments, and
 * what it refers to from the view; anything since gone is named in general.
 */
function describer(view: View): (m: Mutation) => string {
  const w = view.warehouse
  const people = new Map(view.crew.people.map((p) => [p.id, p.name]))
  const person = (id: unknown) => (typeof id === 'string' && people.get(id)) || 'someone'
  const calls = new Map(view.crew.calls.map((c) => [c.id, c]))
  const call = (id: unknown) => {
    const c = typeof id === 'string' ? calls.get(id) : undefined
    return c ? `${c.role} on ${c.project}` : 'a crew call'
  }
  const offers = new Map(view.crew.calls.flatMap((c) => c.offers.map((o) => [o.id, { who: o.person?.name ?? 'someone', what: `${c.role} on ${c.project}` }])))
  const offer = (id: unknown) => (typeof id === 'string' && offers.get(id)) || { who: 'someone', what: 'a crew call' }
  const job = (id: unknown) => view.jobs.jobs.find((j) => j.id === id)?.name ?? 'a job'
  const task = (id: unknown) => {
    const t = typeof id === 'string' ? view.tasks.byId(id) : undefined
    return t?.title ? `“${t.title}”` : 'a task on the to-do list'
  }
  const phase = (id: unknown) => {
    for (const j of view.jobs.jobs) {
      const p = j.phases.find((x) => x.id === id)
      if (p) return { name: p.name, job: j.name }
    }
    return { name: 'a phase', job: 'a job' }
  }
  // A product marked as added by mistake since is still named.
  const model = (id: unknown) => (w.models.find((m) => m.id === id) ?? (typeof id === 'string' ? w.mistakes.get(id) : undefined))?.name ?? 'a product'
  const item = (id: unknown) => {
    const a = typeof id === 'string' ? w.assets.get(id) : undefined
    return a ? `${a.number || 'an item'} (${shownName(a.model) ?? 'a product'})` : 'an item'
  }
  const place = (id: unknown) => w.places.find((p) => p.id === id)?.name ?? 'a place'
  const where = (placeId: unknown, caseId: unknown) => (placeId ? ` at ${place(placeId)}` : caseId ? ` in ${item(caseId)}` : '')
  const kitLine = (id: unknown) => {
    const l = view.kit.lines.find((x) => x.id === id)
    return { model: shownName(l?.model) ?? 'a product', job: l?.job?.name ?? 'a job' }
  }
  const faultOn = (id: unknown) => {
    const f = view.faults.all.find((x) => x.id === id)
    if (!f) return 'some kit'
    return f.assetId ? item(f.assetId) : `${f.qty.toLocaleString('en-IE')} × ${model(f.modelId)}`
  }
  const span = (a: Record<string, unknown>) => (typeof a.start === 'string' && typeof a.end === 'string' ? `, ${spanLabel({ start: a.start, end: a.end })}` : '')
  const leave = (id: unknown) => {
    const r = view.leave.requests.find((x) => x.id === id)
    return r ? `${r.person?.name ?? 'someone'}'s ${r.type === 'lieu' ? 'days in lieu' : 'annual leave'}` : "someone's leave"
  }
  const lieu = (id: unknown) => {
    const e = view.leave.entries.find((x) => x.id === id)
    return e ? `${e.person?.name ?? 'someone'}'s day in lieu for ${dayLabel(e.day)}` : "someone's day in lieu"
  }

  // By the record, or else by the booking sent with it, as the server finds it (ADR 0028): one this device noted under an id
  // of its own is under another once the server has it.
  const late = (a: Record<string, unknown>) => view.late.current.find((l) => l.id === a.id)?.person?.name ?? offer(a.offerId).who
  /** "Pádraig Kenny's IPAF card" (ADR 0029). */
  const docOf = (id: unknown) => {
    const d = view.documents.all.find((x) => x.id === id)
    return d ? `${d.person?.name ?? 'someone'}'s ${titleInSentence(d.title)}` : 'a document'
  }

  /** The job a photo is of (ADR 0182). */
  const photoJob = (id: unknown) => {
    const p = view.jobPhotos.all.find((x) => x.id === id)
    return p ? job(p.jobId) : 'a job'
  }
  const vehicle = (id: unknown) => view.vehicles.vehicles.find((v) => v.id === id)?.name ?? 'a vehicle'
  const purchase = (id: unknown) => (typeof id === 'string' ? view.purchases.get(id)?.title : undefined) ?? 'a request'
  const quote = (id: unknown) => {
    const q = typeof id === 'string' ? view.money.quote(id) : undefined
    return q ? `quote ${quoteNumberLabel(q)} for ${job(q.projectId)}` : 'a quote'
  }
  const tracker = (id: unknown) => (typeof id === 'string' ? view.trackers.get(id)?.label : undefined) ?? 'a tracker'
  const client = (id: unknown) => view.jobs.clients.find((c) => c.id === id)?.name ?? 'a client'
  const pkg = (id: unknown) => view.money.packages.find((p) => p.id === id)?.name ?? 'a package'
  const onOff = (on: unknown, what: string) => `${on ? 'Turn on' : 'Turn off'} ${what}`
  const several = (ids: unknown, one: (id: unknown) => string, many: string) =>
    Array.isArray(ids) ? (ids.length === 1 ? one(ids[0]) : `${ids.length.toLocaleString('en-IE')} ${many}`) : many

  return (m: Mutation) => {
    const a = m.args as Record<string, unknown>
    switch (m.name) {
      // Each command a device can send has its own title (audit, 5 November 2026, finding 11), so a change turned down later says
      // which it was, and the default below is kept for changes from an older version of the app.
      case 'person.role':
        return `Make ${person(a.id)} ${typeof a.role === 'string' && a.role in ROLE_LABELS ? ROLE_LABELS[a.role as Role] : 'another role'}`
      case 'person.merge':
        return `Combine ${several(a.from, person, 'people')} into ${person(a.id)}`
      case 'project.merge':
        return `Join ${several(a.from, job, 'jobs')} into ${str(a.name, job(a.id))}`
      case 'call.department':
        return `Give ${several(a.ids, call, 'calls')} the department ${typeof a.department === 'string' && a.department in DEPARTMENT_LABELS ? DEPARTMENT_LABELS[a.department as Department] : str(a.department, 'none')}`
      case 'kit.fromNotes':
        return Array.isArray(a.jobs) && a.jobs.length === 1 ? `Add the kit from ${job((a.jobs[0] as { projectId?: unknown }).projectId)}'s notes` : "Add the kit from jobs' notes"
      case 'vehicle.save':
        return `Save the vehicle ${str(a.name, 'a vehicle')}`
      case 'vehicle.offRoad':
        return a.out ? `Take ${vehicle(a.id)} off the road` : `Put ${vehicle(a.id)} back on the road`
      // A vehicle's papers (ADR 0353): a file goes straight to the server, so only links, details and faults wait here.
      case 'vehicleDocument.save':
        return `Save ${str(a.title, 'a document')} for ${vehicle(a.vehicleId)}`
      case 'vehicleDocument.remove':
        return "Remove a vehicle's document"
      case 'vehicleFault.report':
        return `Log a fault on ${vehicle(a.vehicleId)}: ${str(a.note, 'no words')}`
      case 'vehicleFault.close':
        return a.closed ? 'Mark a fault on a vehicle as fixed' : 'Open a fault on a vehicle again'
      case 'vehicle.archive':
        return a.archived ? `Put ${vehicle(a.id)} away as sold or gone` : `Bring ${vehicle(a.id)} back`
      case 'purchase.ask':
        return `Ask to buy ${str(a.title, 'something')}`
      case 'purchase.update':
        return `Change the request for ${purchase(a.id)}`
      case 'purchase.remove':
        return `Take ${purchase(a.id)} off the purchase list`
      case 'purchase.vote':
        return a.vote ? `Vote for ${purchase(a.requestId)}` : `Take back a vote for ${purchase(a.requestId)}`
      case 'purchase.status':
        return `Say where ${purchase(a.id)} is at`
      case 'purchase.bringIn':
        return `Bring in ${Array.isArray(a.requests) ? a.requests.length.toLocaleString('en-IE') : 'some'} requests to the purchase list`
      case 'quote.save':
        return `Save the quote for ${job(a.projectId)}`
      case 'quote.sent':
        return `Mark ${quote(a.id)} as sent`
      case 'quote.delete':
        return `Delete ${quote(a.id)}`
      case 'quote.drop':
        return `Drop the changes in ${quote(a.id)}`
      case 'quote.shows':
        return `Choose what the client sees on ${quote(a.id)}`
      case 'quote.stands':
        return a.for ? `Say ${quote(a.id)} stands as it was sent` : `Take back that ${quote(a.id)} stands as it was sent`
      case 'quote.answer':
        return a.answer === 'none' ? `Take back the answer on ${quote(a.id)}` : `Record the client's answer on ${quote(a.id)}`
      case 'quote.invoiced':
        return a.on ? `Mark ${quote(a.id)} as invoiced` : `Take back the invoice on ${quote(a.id)}`
      case 'quote.paid':
        return a.on ? `Mark ${quote(a.id)} as paid` : `Take back the payment on ${quote(a.id)}`
      case 'quoting.update':
        return "Change what every quote says: its number, terms and bank details"
      case 'quoting.travel':
        return 'Change how travel and subsistence are charged'
      case 'quoting.email':
        return onOff(a.on, 'sending quotes by email')
      case 'quoting.damageEmail':
        return onOff(a.on, 'sending damage statements by email')
      case 'quoting.quoteCc':
        return 'Change who is copied in on quote emails'
      case 'quoting.online':
        return onOff(a.on, 'accepting quotes online')
      case 'quoting.reducedDays':
        return 'Change what travel and warehouse days are paid'
      case 'quoting.delivery':
        return "Change what a van's delivery and collection costs"
      case 'quoting.ownKit':
        return "Change what own kit costs to run, for the margin"
      case 'quoting.marginTarget':
        return 'Change the margin target'
      case 'price.product':
        return a.dayCents === null ? `Take ${model(a.modelId)} off the price list` : `Price ${model(a.modelId)}`
      case 'price.rulesFromRms':
        return 'Give the price list the rules Current RMS charged by'
      case 'rms.fillMembers':
        return 'Fill in clients and venues from Current RMS'
      case 'price.fromRms':
        return 'Fill in hire prices from Current RMS'
      case 'package.save':
        return `Save the package ${str(a.name, 'a package')}`
      case 'package.remove':
        return `Remove the package ${pkg(a.id)}`
      case 'price.role':
        return `Price ${str(a.role, 'a crew role')}`
      case 'role.defaults':
        return `Set what ${str(a.role, 'a crew role')} starts with`
      case 'price.client':
        return `Set ${client(a.clientId)}'s usual discount`
      case 'cost.paid':
        return a.on ? 'Mark a timesheet as paid' : "Take back a timesheet's payment"
      case 'reading.heads':
        return a.rates ? 'Let heads of department see rates' : "Stop heads of department seeing rates"
      case 'messages.prompt':
        return onOff(a.on, 'messages to crew')
      case 'timesheets.use':
        return onOff(a.on, 'timesheets')
      case 'assistant.use':
        return onOff(a.on, 'Claude in the app')
      case 'links.check':
        return onOff(a.on, "checking new phones on freelancers' links")
      case 'links.signIn':
        return onOff(a.on, 'freelancers signing in with a code')
      case 'applications.use':
        return onOff(a.on, 'applications to join on the Apply page')
      case 'applications.email':
        return onOff(a.on, 'emailing people who apply')
      case 'use.record':
        return onOff(a.on, 'the record of the screens people open')
      case 'push.use':
        return onOff(a.on, 'notifications on phones')
      case 'push.dayCards':
        return onOff(a.on, 'calls on the phones of everyone booked')
      case 'applications.ppsn':
        return onOff(a.on, 'asking for PPS numbers')
      case 'whatsapp.use':
        return a.mode === 'test' ? 'Try offers on WhatsApp on the test numbers' : onOff(a.mode === 'on', 'offers on WhatsApp')
      case 'cables.printer':
        return 'Set the cable-label printer’s address'
      case 'cables.colours':
        return 'Set the colours for cable lengths'
      case 'todo.times':
        return 'Set how long tasks usually take'
      case 'todo.hours':
        return 'Set the working day'
      case 'logo.blackWhite':
        return onOff(a.on, 'the logo in pure black and white on labels')
      case 'trackers.use':
        return onOff(a.on, 'trackers')
      case 'trackers.home':
        return 'Set where the warehouse is'
      case 'tracker.attach':
        return a.assetId ? `Put ${tracker(a.id)} on ${item(a.assetId)}` : `Take ${tracker(a.id)} off its item`
      case 'tracker.name':
        return `Name ${tracker(a.id)} ${str(a.name, '')}`.trim()
      case 'ownCalendar.stop':
        return `Stop reading ${person(a.personId)}'s own calendar`
      case 'vehicleBooking.add':
        return `Book ${vehicle(a.vehicleId)} on ${job(a.projectId)}${span(a)}`
      case 'vehicleBooking.update': {
        const b = view.vehicles.vehicles.flatMap((v) => v.bookings).find((x) => x.id === a.id)
        return `Change ${b ? `${b.vehicle?.name ?? 'a vehicle'}'s booking on ${b.job?.name ?? 'a job'}` : 'a vehicle booking'}`
      }
      case 'vehicleBooking.remove': {
        const b = view.vehicles.vehicles.flatMap((v) => v.bookings).find((x) => x.id === a.id)
        return `Take ${b ? `${b.vehicle?.name ?? 'a vehicle'} off ${b.job?.name ?? 'a job'}` : 'a vehicle off a job'}`
      }
      case 'rackSlot.set':
        return `Put ${model(a.modelId)} in ${model(a.rackId)}`
      case 'rackSlot.remove':
        return 'Take something out of a rack'
      case 'supplier.upsert':
        return `Save the supplier ${a.name}`
      case 'supplier.remove':
        return `Take ${view.suppliers.of(String(a.id))?.name ?? 'a supplier'} off the suppliers list`
      case 'subhireOrder.create':
        return `Make an order to ${a.supplier} for ${job(a.projectId)}`
      case 'subhireOrder.update':
      case 'subhireOrder.remove': {
        const o = view.subhire.of(String(a.id))
        const which = o ? `${orderNumber(o.number)} to ${o.supplier}` : 'an order to a supplier'
        return m.name === 'subhireOrder.remove' ? `Take away ${which}` : `Change ${which}`
      }
      case 'subhireOrder.count': {
        const o = view.subhire.of(String(a.id))
        const which = o ? `${orderNumber(o.number)} from ${o.supplier}` : 'an order to a supplier'
        const stage = a.stage === 'in' ? 'Book in' : a.stage === 'out' ? 'Count out' : a.stage === 'back' ? 'Count back' : 'Send back'
        return `${stage} the kit on ${which}`
      }
      case 'jobRank.set':
        return a.clear ? 'Put a column of the Board back in date order' : 'Change the order on the Board'
      case 'loadOut.check':
        return `Check the van at the load-out of ${job(a.jobId)}`
      case 'flySheet.save':
        return `Save the fly sheet ${a.name}`
      case 'flySheet.issue':
        return 'Issue a fly sheet to the crew'
      case 'flySheet.remove':
        return 'Take a fly sheet off a job'
      case 'flySheet.tick':
        return a.on ? 'Tick a line of a fly sheet' : 'Take a tick off a fly sheet'
      case 'flySheet.open':
        return 'Say a fly sheet has been opened'
      case 'siteTime.set':
        return `Say someone's hours on site on ${typeof a.day === 'string' ? dayLabel(a.day) : 'a day'}`
      case 'consumable.set':
        return a.used ? `Mark ${model(a.modelId)} as used up on jobs` : `Mark ${model(a.modelId)} as kit that comes back`
      case 'consumable.used':
        return `Settle ${a.qty} × ${model(a.modelId)} as used on ${job(a.projectId)}`
      case 'debrief.save':
        return `Say how ${job(a.jobId)} went`
      // The shared to-do list (ADR 0286).
      case 'task.save':
        return `Save the task “${typeof a.title === 'string' && a.title.trim() ? a.title.trim() : 'with no words'}”`
      case 'task.give':
        return a.ownerId ? `Give ${task(a.id)} to ${person(a.ownerId)}` : `Take whoever has ${task(a.id)} off it`
      case 'task.first':
        return a.first ? `Mark ${task(a.id)} to do first` : `Take “do first” off ${task(a.id)}`
      case 'task.done':
        return a.done ? `Tick off ${task(a.id)}` : `Mark ${task(a.id)} not done`
      case 'task.dismiss':
        return a.dismissed ? `Dismiss ${task(a.id)}` : `Bring ${task(a.id)} back to the to-do list`
      case 'task.remove':
        return `Remove ${task(a.id)} from the to-do list`
      case 'task.raise':
        return `Put “${typeof a.title === 'string' && a.title.trim() ? a.title.trim() : 'a task'}” on the to-do list`
      case 'task.answer':
        return `Save the answer to ${task(a.id)}`
      case 'task.plan':
        return a.planOn ? `Plan ${task(a.id)}` : `Take ${task(a.id)} off the plan`
      case 'task.time':
        return `Say how long ${task(a.id)} takes`
      case 'jobPhoto.save':
        return `Change what a photo of ${photoJob(a.id)} says`
      case 'jobPhoto.remove':
        return `Take a photo off ${photoJob(a.id)}`
      case 'jobStep.set':
        return `Change ${typeof a.step === 'string' && a.step in STEP_LABELS ? STEP_LABELS[a.step as JobStep] : 'a step'} on ${job(a.projectId)}`
      case 'tracker.archive':
        return a.archived ? `Put ${tracker(a.id)} away` : `Bring ${tracker(a.id)} back into use`
      case 'person.upsert':
        return `Save ${str(a.name, 'someone')}'s details`
      // Applications to join (ADR 0190): by name while the device still has the application.
      case 'application.take':
        return `Take on ${view.applications.get(str(a.id, ''))?.name ?? 'someone'} from their application`
      case 'application.drop':
        return `Turn down ${view.applications.get(str(a.id, ''))?.name ?? 'an application'}`
      case 'person.level':
        // An erased person's level went with the rest of their details (ADR 0027).
        if (a.level === 0) return `Mark ${person(a.id)} as an applicant, not vetted`
        if (a.level === 1) return `Mark ${person(a.id)} as vetted`
        return `Move ${person(a.id)} to ${typeof a.level === 'number' ? levelLabel(a.level) : 'another level'}`
      case 'person.grade':
        if (typeof a.skill !== 'string') return `Grade ${person(a.id)} at one of their skills`
        return isGrade(a.grade) ? `Grade ${person(a.id)} as ${a.skill}: ${GRADE_LABELS[a.grade]}` : `Clear ${person(a.id)}'s grade as ${a.skill}`
      case 'person.skill':
        return typeof a.skill === 'string' ? `Add ${a.skill} to ${person(a.id)}'s skills` : `Add a skill to ${person(a.id)}`
      case 'person.newLink':
        return `Give ${person(a.id)} a new private link`
      case 'person.archive':
        return a.archived ? `Archive ${person(a.id)}` : `Bring ${person(a.id)} back`
      case 'person.contact':
        return `Change ${person(a.id)}'s contact details`
      case 'person.whatsapp':
        return a.on ? `Turn on offers on WhatsApp for ${person(a.id)}` : `Turn off offers on WhatsApp for ${person(a.id)}`
      case 'person.mainEmail':
        return `Change ${person(a.id)}'s main email`
      case 'person.erase':
        return `Erase ${person(a.id)}'s details`
      case 'unavailability.add':
        return `Mark ${person(a.personId)} away${span(a)}`
      case 'unavailability.remove': {
        const u = view.crew.unavailability.find((x) => x.id === a.id)
        return u ? `Remove ${person(u.personId)}'s days off, ${spanLabel(u)}` : 'Remove some days off'
      }
      case 'call.create':
        return `Ask for ${num(a.needed)} × ${str(a.role, 'crew')} for ${str(a.project, 'a job')}`
      case 'call.update':
        return `Change the call for ${call(a.id)}`
      case 'call.cancel':
        return `Cancel the call for ${call(a.id)}`
      case 'call.reopen':
        return `Bring back the call for ${call(a.id)}`
      case 'offer.send':
        return `Offer ${call(a.callId)} to ${person(a.personId)}`
      case 'offer.respond':
        return `Answer ${offer(a.id).who}'s offer of ${offer(a.id).what}`
      case 'offer.confirm':
        return `Confirm ${offer(a.id).who} for ${offer(a.id).what}`
      case 'offer.refuse':
        return `Say no to ${offer(a.id).who}'s rate for ${offer(a.id).what}`
      case 'offer.cancel':
        return `Withdraw the offer of ${offer(a.id).what} to ${offer(a.id).who}`
      case 'offer.undo':
        return `Undo the offer of ${offer(a.id).what} to ${offer(a.id).who}`
      case 'offer.seen':
        return Array.isArray(a.days) ? `Keep ${offer(a.id).who} booked for ${offer(a.id).what}` : `Note ${offer(a.id).who}'s answer on ${offer(a.id).what}`
      case 'office.update':
        return 'Set the office details'
      case 'company.details':
        return "Set the company's details for quotes"
      case 'client.upsert':
        return `Save the client ${str(a.name, 'a client')}`
      case 'venue.upsert':
        return `Save the venue ${str(a.name, 'a venue')}`
      case 'venue.pin':
        return a.pin ? 'Put a venue on the map' : 'Take a venue off the map'
      case 'project.create':
        return `Add the job ${str(a.name, 'a job')}`
      case 'project.update':
        return `Change the job ${job(a.id)}`
      case 'project.undoStop':
        return `Undo stopping the job ${job(a.id)}`
      case 'phase.add':
        return `Add ${str(a.name, 'a phase')} to ${job(a.projectId)}${span(a)}`
      case 'phase.update':
        return `Change ${phase(a.id).name} on ${phase(a.id).job}`
      case 'phase.remove':
        return `Remove ${phase(a.id).name} from ${phase(a.id).job}`
      case 'model.create':
        return `Add the product ${str(a.name, 'a product')}`
      case 'model.add':
        return `Add the product ${str(a.name, 'a product')}`
      case 'model.fill':
        return `Fill in what ${model(a.id)} was missing`
      case 'model.checked':
        return `Mark ${model(a.id)} as looked over`
      case 'model.finished':
        return `Mark ${model(a.id)} finished`
      case 'model.update':
        return `Change the product ${model(a.id)}`
      case 'model.remove':
        return `Remove the product ${model(a.id)}`
      case 'model.mistake':
        return `Mark the product ${model(a.id)} as added by mistake`
      case 'model.merge':
        return `Combine ${several(a.from, model, 'products')} into ${model(a.id)}`
      case 'category.rename':
        return `Rename the category ${str(a.from, 'a category')} to ${str(a.to, 'another name')}`
      case 'model.notSame':
        return `Say ${model(a.id)} and ${model(a.other)} aren't the same product`
      case 'place.upsert':
        return `Save the place ${str(a.name, 'a place')}`
      case 'place.remove':
        return `Remove the place ${place(a.id)}`
      case 'asset.add':
        return `Add ${(typeof a.number === 'string' && normaliseNumber(a.number)) || 'an item'} (${model(a.modelId)})${where(a.placeId, a.caseId)}`
      case 'asset.update':
        return `Change ${item(a.id)}`
      case 'asset.move':
        return a.placeId ? `Move ${item(a.id)} to ${place(a.placeId)}` : a.caseId ? `Put ${item(a.id)} in ${item(a.caseId)}` : `Clear where ${item(a.id)} is kept`
      case 'asset.relabel':
        return `Put a new label on ${item(a.id)}`
      case 'asset.retire':
        return `Retire ${item(a.id)}`
      case 'asset.reinstate':
        return `Bring back ${item(a.id)}`
      case 'stock.set':
        return `Count ${num(a.qty)} × ${model(a.modelId)}${where(a.placeId, a.caseId)}`
      case 'stock.move':
        return `Move ${num(a.qty)} × ${model(a.modelId)}${where(a.toPlaceId, a.toCaseId).replace(/^ (at|in) /, ' to ')}`
      case 'kit.add':
        return `Add ${num(a.qty)} × ${model(a.modelId)} to the kit for ${job(a.projectId)}`
      case 'kit.update':
        return `Change ${kitLine(a.id).model} on the kit for ${kitLine(a.id).job}`
      case 'kit.remove':
        return `Take ${kitLine(a.id).model} off the kit for ${kitLine(a.id).job}`
      case 'labels.reserve':
        return `Set aside ${num(a.count)} numbers for labels`
      case 'labels.update':
        return 'Change what some labels are for'
      case 'labels.printed':
        return 'Note that some labels were printed'
      case 'labels.cancel':
        return 'Cancel a run of labels set aside'
      case 'move.record': {
        const way = a.direction === 'in' ? 'back in from' : 'out to'
        return a.assetId ? `Scan ${item(a.assetId)} ${way} ${job(a.projectId)}` : `Count ${num(a.qty)} × ${model(a.modelId)} ${way} ${job(a.projectId)}`
      }
      case 'fault.report':
        return `Report ${a.assetId ? item(a.assetId) : `${num(a.qty)} × ${model(a.modelId)}`} ${a.kind === 'missing' ? 'missing' : 'damaged'}`
      case 'damage.charge':
        return `Set the damage charge for ${faultOn(a.id)}`
      case 'damage.vat':
        return a.on ? `Add VAT to the damage statement for ${job(a.projectId)}` : `Take VAT off the damage statement for ${job(a.projectId)}`
      case 'damage.sentOtherwise':
        return a.on ? `Mark the damage statement for ${job(a.projectId)} sent another way` : `Mark the damage statement for ${job(a.projectId)} not sent`
      case 'billing.said':
        return a.how === 'elsewhere' ? `Mark ${job(a.projectId)} billed elsewhere` : a.how === 'nothing' ? `Say there's nothing to charge for ${job(a.projectId)}` : `Take back what was said of the billing for ${job(a.projectId)}`
      case 'fault.update':
        return `Change the fault on ${faultOn(a.id)}`
      case 'fault.close':
        return a.outcome === 'written-off'
          ? `Write off ${faultOn(a.id)}`
          : `Mark ${faultOn(a.id)} as ${a.outcome === 'found' ? 'found' : a.outcome === 'not-faulty' ? 'not faulty' : 'fixed'}`
      case 'inspection.record':
        return `Record ${item(a.assetId)} ${a.passed ? 'passing' : 'failing'} its ${a.kind === 'lifting' ? 'thorough examination' : a.kind === 'function' ? 'function test' : 'PAT'}`
      // Certificates on items (ADR 0094): a file goes straight to the server, so only links and details wait here.
      case 'itemCertificate.save':
        return `Save ${str(a.title, 'a certificate')} for ${Array.isArray(a.assetIds) && a.assetIds.length ? item(a.assetIds[0]) : 'an item'}${Array.isArray(a.assetIds) && a.assetIds.length > 1 ? ` and ${a.assetIds.length - 1} more` : ''}`
      case 'itemCertificate.remove':
        return 'Remove a certificate'
      case 'timesheet.send':
        return `Send ${offer(a.id).who}'s timesheet for ${offer(a.id).what}`
      case 'timesheet.approve':
        return `Approve ${offer(a.id).who}'s timesheet for ${offer(a.id).what}`
      case 'timesheet.reopen':
        return `Reopen ${offer(a.id).who}'s timesheet for ${offer(a.id).what}`
      case 'leave.request':
        return `Ask for ${a.type === 'lieu' ? 'days in lieu' : 'annual leave'} for ${person(a.personId)}${span(a)}`
      case 'leave.cancel':
        return `Cancel ${leave(a.id)}`
      case 'leave.decide':
        return `${a.approved ? 'Approve' : 'Decline'} ${leave(a.id)}`
      case 'lieu.log':
        return `Log ${typeof a.days === 'number' && a.days !== 1 ? `${a.days} days` : 'a day'} in lieu for ${person(a.personId)}${typeof a.day === 'string' ? `, ${dayLabel(a.day)}` : ''}`
      case 'lieu.cancel':
        return `Cancel ${lieu(a.id)}`
      case 'lieu.decide':
        return `${a.approved ? 'Approve' : 'Decline'} ${lieu(a.id)}`
      case 'leave.allowance':
        // A year is written as a year: "2026", never "2,026".
        return `Set ${person(a.personId)}'s ${typeof a.year === 'number' ? `${a.year} ` : ''}allowance`
      case 'leave.open':
        return `Open ${typeof a.year === 'number' ? a.year : 'a year'} for leave`
      // Running late (ADR 0028): said here for someone who rang, marked there, or noted.
      case 'late.say':
        return `Say ${offer(a.offerId).who} is running late for ${offer(a.offerId).what}`
      case 'late.arrived':
        return `Say ${late(a)} is there now`
      case 'late.seen':
        return `Note that ${late(a)} is running late`
      // People's documents (ADR 0029). A file goes straight to the server, so only details wait here.
      case 'document.save':
        return `Save ${person(a.personId)}'s ${titleInSentence(str(a.title, 'document'))}`
      case 'document.check':
        return `Check ${docOf(a.id)}`
      case 'document.remove':
        return `Remove ${docOf(a.id)}`
      // Documents on venues and clients (ADR 0032): a file goes straight to the server, so only links and details wait here.
      case 'attachment.save':
        return `Save ${[...view.jobs.venues, ...view.jobs.clients].find((o) => o.id === a.ownerId)?.name ?? 'a venue or client'}'s ${attachmentTitleInSentence(str(a.title, 'document'))}`
      case 'attachment.remove':
        return 'Remove a document'
      case 'venueMark.save':
        return `Mark ${str(a.name, 'something')} on a venue's 3D plan`
      case 'venueMark.remove':
        return "Take a mark off a venue's 3D plan"
      case 'venueSight.save':
        return `Change ${str(a.name, 'a view')} on a venue's 3D plan`
      case 'venueSight.remove':
        return "Take a view off a venue's 3D plan"
      case 'layoutItem.save':
        return `Put ${str(a.name, 'something')} in a job's layout`
      case 'layoutItem.remove':
        return "Take something out of a job's layout"
      case 'jobRoom.add':
      case 'jobRoom.remove':
        return 'Say which room a job is in'
      // A count (ADR 0030): turned down only when the place or case was never saved.
      case 'count.record':
        return `Record the count of ${a.placeId ? place(a.placeId) : item(a.caseId)}`
      case 'count.begin':
        return `Say you're counting ${a.placeId ? place(a.placeId) : item(a.caseId)}`
      case 'count.end':
        return 'Say a count was discarded'
      // Kept from an older version of the app, such as the old sync test's bookings. The server's reason says it's gone, so this only says where it came from.
      default:
        return 'A change from an older version of the app'
    }
  }
}
