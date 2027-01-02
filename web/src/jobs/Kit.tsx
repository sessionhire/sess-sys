import {
  FROM_THE_QUOTE,
  hiresFromQuote,
  kitFromQuote,
  type HireToCarry,
  kitToMatch,
  quoteLinesToFold,
  packageIncludes,
  type KitToAdd,
  type QuoteLine,
  dayLabel,
  orderNumber,
  DEFAULT_PREP_DAYS,
  DEFAULT_RETURN_DAYS,
  DEPARTMENT_LABELS,
  heldAround,
  kitDaysOf,
  MAX_KIT_DAYS,
  DEPARTMENTS,
  MAX_QTY,
  accessoriesOf,
  accessoriesWith,
  newId,
  plural,
  spanLabel,
  STOPPED,
  type CommandInput,
  type JobView,
  type KitLineView,
  type KitOther,
  type View,
  kitLetGo,
  kitBlocks,
  type KitBlock,
  type QuoteHold,
  shownName,
  nameWithLength,
  addedAtPickNote,
} from '@sh/shared'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { ProductChoices } from '../stock/common.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday, useView } from '../view.ts'
import { Heading, Icon } from '../Icon.tsx'
import { productPhotoOf, Thumb } from '../Picture.tsx'
import { departmentIcon, kitIcon } from '../stock/kitIcon.ts'
import { NotesKitLink } from './NotesKit.tsx'

/**
 * Kit on jobs (ADR 0014): what a job needs from the stock list, for the
 * whole job or one phase, by department, each line saying whether there's
 * enough on its days once the other jobs have theirs. Worked out on this
 * device (view.kit), so it works with no signal. Short is never a reason
 * to refuse a line: the count may be unfinished, or it's about to be
 * subhired. Every form here opens on the job's page, under its Next dock,
 * so their submits are plain: the dock holds the page's one filled red
 * (ADR 0104; UX sweep, 6 November 2026, move 1).
 */

/** "Whole job · Mon 6 Oct to Sat 11 Oct", or the phase's name and days. */
export function forLabel(l: KitLineView): string {
  if (l.phaseId) return l.phase ? `${l.phase.name} · ${spanLabel(l.phase)}` : 'A phase since removed'
  return `Whole job · ${l.job?.span ? spanLabel(l.job.span) : 'no dates yet'}`
}

export const productName = (l: KitLineView) => shownName(l.model) ?? 'A product since removed'

/** "Nissan", "Nissan and Fuel", "Nissan, Fuel and Tour". */
const inWords = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

/** "8 on Electric Picnic and 2 more on this job". */
const whoHas = (others: KitOther[]) => inWords(others.map((o) => (o.same ? `${o.qty} more on this job` : `${o.qty} on ${o.name}`)))

export type Tone = 'bad' | 'warn' | 'ok' | 'quiet'

/** Why some aren't counted as owned: "1 damaged, missing or due a test and 2 still out after their jobs". */
function notFree(l: KitLineView): string {
  return inWords(
    [
      l.unusable ? `${l.unusable} damaged, missing or due a test` : '',
      l.late ? `${l.late} still out after ${l.late === 1 ? 'its job' : 'their jobs'}` : '',
    ].filter(Boolean)
  )
}

/** ", getting it ready" on a day before the line's own, ", checking it back in" on one after (ADR 0031). */
function whichDay(l: KitLineView, day: string): string {
  if (!l.span) return ''
  return day < l.span.start ? ', getting it ready' : day > l.span.end ? ', checking it back in' : ''
}

/**
 * Whether a line has enough, in words: "Short 2 on Wed 8 Oct: 10 owned, 4
 * on Fuel". Kit damaged or missing (ADR 0018), failed or overdue a test
 * (ADR 0020), or still out after another job (ADR 0031), isn't counted as
 * owned. A line's kit is held on its days to get it ready and check it
 * back too, so it can be short on those. Short on a confirmed job is bad; on
 * an enquiry or a quote it's a warning, as is enough that the pencilled jobs would use up. Undefined
 * when there's nothing to say: a stopped job, or days gone by.
 */
export function kitState(l: KitLineView, today: string): { tone: Tone; text: string } | undefined {
  // Dry hire stock (ADR 0075) is hired in for every job, so it's never short.
  if (l.model?.dryHire) return { tone: 'quiet', text: `Dry hire${l.model.supplier ? ` from ${l.model.supplier}` : ''}: hired in for the job.` }
  const subhired = l.subhireQty > 0 ? `${l.subhireQty === l.qty ? 'All' : l.subhireQty} subhired${l.supplier ? ` from ${l.supplier}` : ''}.` : ''
  // Kit hired in over several shows (ADR 0258) counts as ours on its days, and the line says whose it is.
  const long = l.own > 0 && l.hiredIn.length ? `${l.hiredIn.map((h) => `${h.qty} hired in from ${h.supplier} on ${orderNumber(h.number)}`).join(', ')} count as ours.` : ''
  const say = (tone: Tone, text: string) => ({ tone, text: [subhired, long, text].filter(Boolean).join(' ') })
  if (l.hold === 'none' || (l.held && l.held.end < today)) return subhired ? say('quiet', '') : undefined
  if (!l.span) return say('quiet', l.phaseId ? "Its phase has been removed, so it isn't checked." : "No dates yet, so it isn't checked yet.")
  if (l.own === 0) return say('ok', '')
  const pencilled = l.hold === 'pencilled'
  if (l.short > 0) {
    const tone = pencilled ? 'warn' : 'bad'
    if (l.owned === 0 && l.unusable + l.late > 0)
      return say(
        tone,
        `None fit to go out: ${notFree(l)}, so ${pencilled ? 'it would be' : "it's"} short ${l.short} until they're ${l.late ? (l.unusable ? 'back, fixed, found or tested' : 'back') : 'fixed, found or tested'}.`
      )
    if (l.owned === 0) return say(tone, `None counted in stock yet, so ${pencilled ? 'it would be' : "it's"} short ${l.short} until they are.`)
    const held = l.others.filter((o) => o.hold === 'held')
    const more = l.shortDays > 1 ? ` Short on ${plural(l.shortDays - 1, 'other day')} too.` : ''
    return say(
      tone,
      `${pencilled ? 'Would be short' : 'Short'} ${l.short} on ${dayLabel(l.shortDay!)}${whichDay(l, l.shortDay!)}${pencilled ? ' if it goes ahead' : ''}: ${l.owned} owned${l.unusable || l.late ? ` and fit to go out (${notFree(l)})` : ''}${held.length ? `, ${whoHas(held)}` : ''}.${more}`
    )
  }
  if (l.ifPencilled > 0) {
    const names = l.others.filter((o) => o.hold === 'pencilled' && !o.same).map((o) => o.name)
    const unless = names.length ? `unless ${inWords(names)} ${names.length === 1 ? 'goes' : 'go'} ahead` : 'unless the enquiries and quotes then go ahead'
    return say('warn', `Enough, ${unless}: then short ${l.ifPencilled} on ${dayLabel(l.pencilledDay!)}${whichDay(l, l.pencilledDay!)}.`)
  }
  return say('ok', l.spare ? `Enough, with ${l.spare} to spare.` : 'Enough, with none to spare.')
}

/**
 * Why a line is short, for the Kit card's summary (audit finding 21): none
 * counted in stock yet, which while the stock list comes in is the first
 * state of most jobs and may only mean the count isn't finished; none fit
 * to go out; or not enough once the other jobs have theirs.
 */
export type ShortWhy = 'uncounted' | 'unfit' | 'notEnough'
const SHORT_WHY: [ShortWhy, string][] = [
  ['uncounted', 'none counted yet'],
  ['unfit', 'none fit to go out'],
  ['notEnough', 'not enough'],
]
export const shortWhy = (l: KitLineView): ShortWhy => (l.owned > 0 ? 'notEnough' : l.unusable + l.late > 0 ? 'unfit' : 'uncounted')
const whyWords = (w: ShortWhy) => SHORT_WHY.find(([x]) => x === w)![1]

/** The short lines in a line, bad news first: "12 lines short: 9 none counted yet, 3 not enough." */
export function shortSummary(short: readonly KitLineView[]): string {
  const held = short.some((l) => l.hold === 'held')
  const head = `${plural(short.length, 'line')} ${held ? 'short' : 'would be short if the job goes ahead'}`
  const by = SHORT_WHY.map(([w, words]) => [short.filter((l) => shortWhy(l) === w).length, words] as const).filter(([n]) => n > 0)
  return by.length === 1 ? `${head}: ${by[0]![1]}.` : `${head}: ${by.map(([n, words]) => `${n} ${words}`).join(', ')}.`
}

/** A short line said in a few words, once the summary has said the rest: "Short 9: none counted yet." */
function shortBrief(l: KitLineView): string {
  const would = l.hold === 'pencilled' ? 'Would be short' : 'Short'
  const why = shortWhy(l)
  return why === 'notEnough' ? `${would} ${l.short} on ${dayLabel(l.shortDay!)}${whichDay(l, l.shortDay!)}.` : `${would} ${l.short}: ${whyWords(why)}.`
}

/** More short lines than this and each says its own in a few words, folded under the summary like any other line. */
const BRIEF_FROM = 3

/** "5 products, 2 short", for the job's summary; undefined with no kit. */
export function kitSummary(job: JobView, lines: readonly KitLineView[]): string | undefined {
  if (lines.length === 0) return undefined
  const products = plural(new Set(lines.map((l) => l.modelId)).size, 'product')
  if (STOPPED.includes(job.status)) return `${products}, not held`
  const short = new Set(lines.filter((l) => l.short > 0).map((l) => l.modelId)).size
  return short ? `${products}, ${short} short` : products
}

/** How a job's kit looks in a list: short on a confirmed job, or on one pencilled in; undefined when not short. */
export function kitShort(lines: readonly KitLineView[] | undefined): Tone | undefined {
  const short = lines?.find((l) => l.short > 0)
  return short ? (short.hold === 'held' ? 'bad' : 'warn') : undefined
}

/** The job page's Kit card. `subhireOpened` opens the short kit's Subhire each time it changes: Next's "Sort 1 short" (ADR 0140, part 5). */
export function KitCard({ job, view, subhireOpened }: { job: JobView; view: View; subhireOpened?: number }) {
  const lines = view.kit.byJob.get(job.id) ?? []
  const today = useToday()
  // A button the role can't use isn't drawn (audit finding 9): the lines are kit's, the days held are the job's own.
  const access = useAccess()
  const mayKit = access.can('kit')
  useFoldQuoteLines(job.id, lines, mayKit && !STOPPED.includes(job.status))
  // A product with its accessories under it, or a package with its kit, is one thing on the list (ADR 0310), shown whole.
  const blocks = kitBlocks(lines)
  const all = (b: KitBlock<KitLineView>) => (b.head ? [b.head, ...b.under] : b.under)
  // In the order they're shown, so "Show all" adds to the end, not in among them; a line short or at risk stays in view.
  const byDepartment = blocks.flatMap(all)
  const toAct = (l: KitLineView) => {
    const tone = kitState(l, today)?.tone
    return tone === 'bad' || tone === 'warn'
  }
  // Short now, as the lines say it: not on a stopped job or days gone by.
  const short = byDepartment.filter((l) => l.short > 0 && toAct(l))
  // A few short lines each say why in full and stay in view; many are said once, by the summary, and fold with the rest (audit finding 21).
  const brief = short.length > BRIEF_FROM
  return (
    <section className="card kit" aria-label="Kit">
      <Heading icon="kit">Kit</Heading>
      <PickLink job={job} view={view} lines={lines} />
      <NotesKitLink job={job} view={view} />
      {lines.length > 0 && !STOPPED.includes(job.status) && <KitDays job={job} mayChange={access.can('jobs')} />}
      {STOPPED.includes(job.status) && lines.length > 0 && <StoppedKit job={job} view={view} />}
      {lines.length === 0 && <Empty>{mayKit && 'Add what the job needs from the stock list, for the whole job or one phase.'}</Empty>}
      {mayKit && !STOPPED.includes(job.status) && <FromQuote job={job} view={view} lines={lines} />}
      {short.length > 0 && <ShortKit job={job} short={short} mayChange={mayKit} opened={subhireOpened} />}
      <ShowAll items={blocks} limit={3} what="lines" total={lines.length} keep={brief ? undefined : (b) => all(b).some(toAct)}>
        {(shown) =>
          DEPARTMENTS.filter((d) => shown.some((b) => b.department === d)).map((d) => (
            <div className="kit-group" key={d}>
              <h3 className="group">
                <Icon name={departmentIcon(d)} />
                {DEPARTMENT_LABELS[d]}
              </h3>
              {shown
                .filter((b) => b.department === d)
                .map((b) => (
                  <KitSet key={b.key} block={b} job={job} today={today} mayChange={mayKit} brief={brief} />
                ))}
            </div>
          ))
        }
      </ShowAll>
      {mayKit && (
        <Fold label="Add kit">
          <AddKit job={job} view={view} lines={lines} />
          {view.money.packages.some((p) => p.items.length) && <AddPackageKit job={job} view={view} lines={lines} />}
        </Fold>
      )}
      <ProductChoices w={view.warehouse} />
      <datalist id="supplier-names">
        {view.suppliers.names.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </section>
  )
}

/**
 * A stopped job's kit is free for other jobs, except what already went out and isn't back (audit of 22 December 2026, small
 * ones): that is still out, and saying it was free sent the next job looking for it on the shelf.
 */
function StoppedKit({ job, view }: { job: JobView; view: View }) {
  const out = view.moves.pickList(job.id)?.stillOut ?? 0
  return (
    <p className="hint">
      {out > 0
        ? `This job is ${job.status}, but ${out} of its kit ${out === 1 ? 'is' : 'are'} still out. Scan ${out === 1 ? 'it' : 'them'} back on the pick list; the rest is free for other jobs.`
        : `This job is ${job.status}, so its kit is free for other jobs.`}
    </p>
  )
}

/** The way to the job's pick list (ADR 0017), with how much is out. */
function PickLink({ job, view, lines }: { job: JobView; view: View; lines: readonly KitLineView[] }) {
  const pick = view.moves.pickList(job.id)
  if (!pick || (lines.length === 0 && pick.stillOut === 0)) return null
  const said =
    pick.stillOut === 0 && pick.back > 0
      ? 'All back'
      : pick.stillOut > 0
        ? pick.need
          ? `Out: ${pick.out} of ${pick.need}`
          : `${pick.stillOut} out`
        : pick.need
          ? `${pick.need} to go out`
          : 'All subhired'
  return (
    <div className="pick-link">
      <a className="button" href={`#jobs/${job.id}/pick`}>
        Pick list
      </a>
      <span>{said}</span>
    </div>
  )
}

/**
 * How long a sent quote holds the kit (ADR 0194): twice as long as its prices, then pencilled in as an enquiry's; and none
 * once the client turned it down or it was taken back.
 */
function QuoteHoldLine({ hold, today }: { hold: QuoteHold; today: string }) {
  const text = !hold.heldUntil
    ? "The quote holds no kit now, as the client turned it down or it was taken back: it's only pencilled in."
    : kitLetGo(hold, today)
      ? `The quote held it until ${dayLabel(hold.heldUntil, today)}, twice as long as its prices: it's only pencilled in now, so another job can take it.`
      : `The quote holds it until ${dayLabel(hold.heldUntil, today)}, twice as long as its prices, then it's only pencilled in.`
  return <p className="hint">{text}</p>
}

const daysWord = (n: number) => (n === 0 ? 'no days' : n === 1 ? 'a day' : `${n} days`)

/**
 * When the job's kit is held (ADR 0031): its days, with the days before to
 * get it ready and after to check it back in, which the job can change.
 */
function KitDays({ job, mayChange }: { job: JobView; mayChange: boolean }) {
  const { prep, back } = kitDaysOf(job)
  const [editing, setEditing] = useState(false)
  const { f, setF, overtaken, seen, reset } = useBoxes('project.update', { prep: String(prep), back: String(back) }, { as: { prep: 'prepDays', back: 'returnDays' } })
  const { run, error, refuse } = useAct()
  const held = job.span && heldAround(job, job.span)
  const today = useToday()
  const save = (e: FormEvent) => {
    e.preventDefault()
    const p = Number(f.prep)
    const b = Number(f.back)
    const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_KIT_DAYS
    if (!f.prep.trim() || !f.back.trim() || !ok(p) || !ok(b)) return refuse(`Whole days, from 0 to ${MAX_KIT_DAYS}, before and after.`)
    const changes: CommandInput<'project.update'> = { id: job.id }
    if (p !== prep) changes.prepDays = p
    if (b !== back) changes.returnDays = b
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (changes.prepDays === undefined && changes.returnDays === undefined) return setEditing(false)
    void run(() => client.mutate('project.update', changes, seen)).then((done) => {
      if (!done) return
      reset()
      setEditing(false)
    })
  }
  return (
    <div className="kit-days">
      <p>
        {held ? (
          <>
            Kit held <b>{spanLabel(held)}</b>:{' '}
          </>
        ) : (
          'Kit held '
        )}
        {daysWord(prep)} before to get it ready, {daysWord(back)} after to check it back in.{' '}
        {!editing && mayChange && (
          <button type="button" className="link quiet" onClick={() => setEditing(true)}>
            Change
          </button>
        )}
      </p>
      {job.status === 'quoted' && job.quoteHold && <QuoteHoldLine hold={job.quoteHold} today={today} />}
      {editing && (
        <form className="grid-form" onSubmit={save} aria-label="Days to get kit ready and back">
          <label>
            Days before, to get it ready
            <input inputMode="numeric" value={f.prep} onChange={(e) => setF({ ...f, prep: e.target.value })} />
          </label>
          <label>
            Days after, to check it back in
            <input inputMode="numeric" value={f.back} onChange={(e) => setF({ ...f, back: e.target.value })} />
          </label>
          <p className="hint wide">
            Usually {daysWord(DEFAULT_PREP_DAYS)} before and {daysWord(DEFAULT_RETURN_DAYS)} after. None before when the job has its own Prep phase.
          </p>
          <Refusal error={error} className="wide" />
          <div className="actions wide">
            <button type="submit">
              Save kit days
            </button>
            <button
              type="button" className="link quiet"
              onClick={() => {
                reset()
                refuse('')
                setEditing(false)
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

/**
 * What's short on the job, said once at the top of the card (audit finding
 * 21), and one way to subhire it: a list of the short lines to tick, each
 * subhiring its shortfall from the one supplier, as a line's own Subhired
 * and From do. Lines with none counted yet start unticked, as the count may
 * just not be finished.
 */
function ShortKit({ job, short, mayChange, opened }: { job: JobView; short: readonly KitLineView[]; mayChange: boolean; opened?: number }) {
  const [open, setOpen] = useState(false)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [supplier, setSupplier] = useState('')
  const [done, setDone] = useState('')
  const { run, error, refuse } = useAct()
  const opener = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const closed = useRef(false)
  useEffect(() => {
    if (open) first.current?.focus()
    else if (closed.current) opener.current?.focus()
  }, [open])
  const held = short.some((l) => l.hold === 'held')
  const chosen = short.filter((l) => ticked.has(l.id))
  const start = () => {
    setTicked(new Set(short.filter((l) => shortWhy(l) !== 'uncounted').map((l) => l.id)))
    setDone('')
    setOpen(true)
  }
  // Next's "Sort 1 short" lands here with the Subhire open, its short lines ticked and the first tick in focus (ADR 0140, part 5).
  useEffect(() => {
    if (opened && mayChange) start()
  }, [opened])
  const close = () => {
    closed.current = true
    setOpen(false)
  }
  const tick = (id: string, on: boolean) => {
    const next = new Set(ticked)
    if (on) next.add(id)
    else next.delete(id)
    setTicked(next)
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    // Never greyed out (UX sweep, 6 November 2026, move 5): a press with nothing ticked says so.
    if (chosen.length === 0) return refuse('Tick what to subhire first.')
    const from = supplier.trim()
    const said = `Subhired what's short on ${plural(chosen.length, 'line')}${from ? ` from ${from}` : ''}.`
    void run(async () => {
      for (const l of chosen) {
        const changes: CommandInput<'kit.update'> = { id: l.id, subhireQty: Math.min(l.qty, l.subhireQty + l.short) }
        if (from && from !== l.supplier) changes.supplier = from
        await client.mutate('kit.update', changes)
      }
    }).then((ok) => {
      if (!ok) return
      setDone(said)
      close()
    })
  }
  return (
    <div className="short-kit" id="short-kit">
      <p className={`kit-state ${held ? 'bad' : 'warn'}`}>{shortSummary(short)}</p>
      {done && !open && (
        <p className="added" role="status">
          {done}
        </p>
      )}
      {mayChange && !open && (
        <button type="button" ref={opener} onClick={start}>
          Subhire what's short…
        </button>
      )}
      {mayChange && open && (
        <form className="grid-form" onSubmit={save} aria-label={`Subhire what's short on ${job.name}`}>
          <fieldset className="wide short-list">
            <legend>Tick what to subhire</legend>
            {short.some((l) => shortWhy(l) === 'uncounted') && <p className="hint">Lines with none counted yet are left unticked: their count may not be finished.</p>}
            {short.map((l, i) => (
              <label className="tick" key={l.id}>
                <input type="checkbox" ref={i === 0 ? first : undefined} checked={ticked.has(l.id)} onChange={(e) => tick(l.id, e.target.checked)} />
                <span>
                  {l.short} × {productName(l)}
                  <small>
                    {forLabel(l)} · {whyWords(shortWhy(l))}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="wide">
            From <input list="supplier-names" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Who they're hired from" />
          </label>
          <Refusal error={error} className="wide" />
          <div className="actions wide">
            <button type="submit">
              {chosen.length === 0 ? 'Subhire' : `Subhire ${plural(chosen.length, 'line')}`}
            </button>
            <button type="button" className="link quiet" onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

/**
 * One thing on the kit list with what came with it indented under it (ADR 0310): a product and its accessories, or a
 * package's name, level with the products, and its kit. Each line under it is checked and changed as any line is.
 */
function KitSet({ block, job, today, mayChange, brief }: { block: KitBlock<KitLineView>; job: JobView; today: string; mayChange: boolean; brief: boolean }) {
  const line = (l: KitLineView) => <KitLine key={l.id} line={l} job={job} today={today} mayChange={mayChange} brief={brief} under={l === block.head ? block.under : undefined} />
  if (!block.under.length) return line(block.head!)
  const name = block.head ? productName(block.head) : block.package
  return (
    <div className="kit-set" role="group" aria-label={name}>
      {block.head ? (
        line(block.head)
      ) : (
        <div className="kit-package">
          <Thumb icon="kit" size="small" />
          <div>
            <b>{block.package}</b>
            <p>Package · {plural(block.under.length, 'line')}</p>
          </div>
        </div>
      )}
      <div className="kit-under">{block.under.map(line)}</div>
    </div>
  )
}

function KitLine({ line, job, today, mayChange, brief, under }: { line: KitLineView; job: JobView; today: string; mayChange: boolean; brief: boolean; under?: readonly KitLineView[] }) {
  const [editing, setEditing] = useState(false)
  const full = kitState(line, today)
  // Many short lines: each says its own in a few words, the summary at the top having said the rest.
  const state = full && brief && line.short > 0 && (full.tone === 'bad' || full.tone === 'warn') ? { tone: full.tone, text: shortBrief(line) } : full
  return (
    <article className="kit-line" aria-label={`${line.qty} × ${productName(line)}`}>
      <header>
        <Thumb icon={kitIcon(line.model)} src={productPhotoOf(line.model)} size="small" />
        <div>
          <b>
            {line.qty} × {productName(line)}
          </b>{' '}
          <Pending pending={line.pending} />
          <p>{forLabel(line)}</p>
          {line.notes && <p>{line.notes}</p>}
        </div>
        {mayChange && (
          <button type="button" className="link quiet" onClick={() => setEditing(!editing)} aria-expanded={editing}>
            Change
          </button>
        )}
      </header>
      {state && <p className={`kit-state ${state.tone}${brief ? ' brief' : ''}`}>{state.text}</p>}
      {line.model?.isRack && <RackHireIn line={line} />}
      {editing && <EditKit line={line} job={job} under={under ?? []} onDone={() => setEditing(false)} />}
    </article>
  )
}

/** A rack booked with dry hire kit in its layout (ADR 0075): what to hire in for it, for each one booked. */
function RackHireIn({ line }: { line: KitLineView }) {
  const rack = useView().racks.of(line.modelId)
  const hired = (rack?.slots ?? []).filter((s) => s.model?.dryHire)
  if (!hired.length) return null
  const by = new Map<string, { name: string; supplier: string; qty: number }>()
  for (const s of hired) {
    const was = by.get(s.modelId)
    if (was) was.qty += s.qty
    else by.set(s.modelId, { name: s.model!.name, supplier: s.model!.supplier, qty: s.qty })
  }
  return (
    <p className="kit-state quiet">
      To hire in for it:{' '}
      {[...by.values()].map((h) => `${(h.qty * line.qty).toLocaleString('en-IE')} × ${h.name}${h.supplier ? ` from ${h.supplier}` : ''}`).join(', ')}.
    </p>
  )
}

/** Whole job or one of its phases, by id; '' for the whole job. */
function ForChoice({ job, value, onChange }: { job: JobView; value: string; onChange: (phaseId: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="For which days">
      <option value="">Whole job</option>
      {job.phases.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}, {spanLabel(p)}
        </option>
      ))}
    </select>
  )
}

/** Only what was changed is sent, so someone else's change to another field stands. */
function EditKit({ line, job, under, onDone }: { line: KitLineView; job: JobView; under: readonly KitLineView[]; onDone: () => void }) {
  const { f, setF, overtaken, seen } = useBoxes(
    'kit.update',
    { qty: String(line.qty), phaseId: line.phaseId ?? '', subhired: String(line.subhireQty), supplier: line.supplier, notes: line.notes },
    { as: { subhired: 'subhireQty' }, says: { phaseId: (id) => job.phases.find((p) => p.id === id)?.name } }
  )
  const [removing, setRemoving] = useState(false)
  const { run, error, refuse } = useAct()
  const name = productName(line)

  const save = (e: FormEvent) => {
    e.preventDefault()
    const qty = Number(f.qty)
    const subhired = Number(f.subhired || 0)
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return refuse('How many does the job need? A whole number, please.')
    if (!Number.isInteger(subhired) || subhired < 0) return refuse('How many are subhired? A whole number, please.')
    if (subhired > qty) return refuse(`The job needs ${qty}, so no more than ${qty} can be subhired.`)
    const changes: CommandInput<'kit.update'> = { id: line.id }
    if (qty !== line.qty) changes.qty = qty
    if ((f.phaseId || null) !== line.phaseId) changes.phaseId = f.phaseId || null
    if (subhired !== line.subhireQty) changes.subhireQty = subhired
    if (f.supplier.trim() !== line.supplier) changes.supplier = f.supplier.trim()
    if (f.notes.trim() !== line.notes) changes.notes = f.notes.trim()
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (Object.keys(changes).length === 1) return onDone()
    void run(() => client.mutate('kit.update', changes, seen)).then((ok) => ok && onDone())
  }
  const remove = () => {
    setRemoving(false)
    // What came with it goes with it, as on a quote (ADR 0116).
    void run(async () => {
      for (const l of [...under, line]) await client.mutate('kit.remove', { id: l.id })
    }).then((ok) => ok && onDone())
  }

  return (
    <form className="grid-form" onSubmit={save} aria-label={`Change ${name}`}>
      <label>
        How many <input type="number" inputMode="numeric" min={1} max={MAX_QTY} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} required />
      </label>
      <label>
        For <ForChoice job={job} value={f.phaseId} onChange={(phaseId) => setF({ ...f, phaseId })} />
      </label>
      <label>
        Subhired <input type="number" inputMode="numeric" min={0} max={MAX_QTY} value={f.subhired} onChange={(e) => setF({ ...f, subhired: e.target.value })} />
      </label>
      <label>
        From{' '}
        <input
          list="supplier-names"
          value={f.supplier}
          onChange={(e) => setF({ ...f, supplier: e.target.value })}
          placeholder="Who they're hired from"
        />
      </label>
      <label className="wide">
        Note <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. spares, side stage" />
      </label>
      <Refusal error={error} className="wide" />
      {removing ? (
        <Confirm
          className="wide"
          question={
            under.length
              ? `Take ${line.qty} × ${name} and the ${plural(under.length, 'line')} under it off the kit for ${job.name}? They're no longer held for the job, so they're free for others.`
              : `Take ${line.qty} × ${name} off the kit for ${job.name}? It's no longer held for the job, so it's free for others.`
          }
          yes="Take it off"
          loss
          onYes={remove}
          onNo={() => setRemoving(false)}
        />
      ) : (
        <div className="actions wide">
          <button type="submit">
            Save line
          </button>
          <button type="button" className="link quiet" onClick={onDone}>
            Cancel
          </button>
          <button type="button" className="link danger" onClick={() => setRemoving(true)}>
            Remove kit
          </button>
        </div>
      )}
    </form>
  )
}

/** What a quote's lines want that a job's kit list hasn't got yet (ADR 0102), by the quote's packages as well as its lines. */
export function kitToAdd(view: View, lines: readonly QuoteLine[], jobId: string): KitToAdd[] {
  return kitFromQuote(lines, (id) => view.money.package(id)?.items, view.kit.byJob.get(jobId) ?? [])
}

/**
 * Puts what the quote wants on the job's kit list, for the whole job, each as a line of its own. `after` is the quote's
 * save this follows, when it does: a save the server turns down then leaves the kit list as it was (ADR 0365).
 */
export async function addKitFromQuote(jobId: string, adds: readonly KitToAdd[], after?: string): Promise<void> {
  // Products before what goes with them, so each accessory finds its product's line to go under.
  for (const a of [...adds.filter((x) => !x.with), ...adds.filter((x) => x.with)])
    await client.mutate('kit.add', { id: newId(), projectId: jobId, phaseId: null, modelId: a.modelId, qty: Math.min(MAX_QTY, a.qty), subhireQty: Math.min(MAX_QTY, a.subhireQty), supplier: a.supplier, notes: FROM_THE_QUOTE, ...placeOf(jobId, a) }, { after })
}

/** Where a line from the quote goes on the list as it is now (ADR 0310): in its package, under its product's line, or on its own. */
function placeOf(jobId: string, to: { package?: string; with?: string }): { under: string | null; package: string } {
  const heads = to.with ? (client.view().kit.byJob.get(jobId) ?? []).filter((l) => l.modelId === to.with && !l.under && !l.package) : []
  const head = heads.find((l) => l.notes === FROM_THE_QUOTE && !l.phaseId) ?? heads[0]
  return { under: head?.id ?? null, package: to.package ?? '' }
}

/**
 * The job's kit list made to follow its draft quote while the job is pencilled in (ADR 0126): what the quote wants goes
 * on, and what the quote put on and no longer wants comes off. Kit added or changed by hand stays as it is.
 */
export async function matchKitToQuote(view: View, jobId: string, lines: readonly QuoteLine[], after?: string): Promise<void> {
  await foldQuoteLines(view.kit.byJob.get(jobId) ?? [], after)
  const m = kitToMatch(lines, (id) => view.money.package(id)?.items, view.kit.byJob.get(jobId) ?? [])
  await addKitFromQuote(jobId, m.add, after)
  const kit = new Map((client.view().kit.byJob.get(jobId) ?? []).map((l) => [l.id, l]))
  for (const { to, ...c } of m.change) {
    const was = kit.get(c.id)
    const place = to && placeOf(jobId, to)
    const moves = place && (place.under !== (was?.under ?? null) || place.package !== (was?.package ?? ''))
    // Nothing to send for a line that's where it can be: its product may be on the list only inside a package.
    if (!moves && was?.qty === c.qty && was.subhireQty === c.subhireQty) continue
    await client.mutate('kit.update', { ...c, ...(moves ? place : {}) }, { after })
  }
  for (const id of m.remove) await client.mutate('kit.remove', { id }, { after })
  // The quote's hires on kit it had already put on (audit of 22 December 2026, finding 11); kit put on by hand is offered them.
  const now = client.view().kit.byJob.get(jobId) ?? []
  const ours = new Set(now.filter((l) => l.notes === FROM_THE_QUOTE && !l.phaseId).map((l) => l.id))
  await carryHires(hiresToCarry(view, lines, jobId).filter((h) => ours.has(h.id)), after)
}

/** The hires on the quote that the job's kit list doesn't say yet (`hiresFromQuote`). */
export function hiresToCarry(view: View, lines: readonly QuoteLine[], jobId: string): HireToCarry[] {
  return hiresFromQuote(lines, (id) => view.money.package(id)?.items, client.view().kit.byJob.get(jobId) ?? view.kit.byJob.get(jobId) ?? [])
}

/** Says on each kit line how many of it the quote hires in, and who from. */
export async function carryHires(hires: readonly HireToCarry[], after?: string): Promise<void> {
  for (const h of hires) await client.mutate('kit.update', { id: h.id, subhireQty: Math.min(MAX_QTY, h.subhireQty), supplier: h.supplier }, { after })
}

/** A product the quote put on more than once, made one line again (`quoteLinesToFold`). */
async function foldQuoteLines(kit: readonly KitLineView[], after?: string): Promise<void> {
  const f = quoteLinesToFold(kit)
  for (const c of f.change) await client.mutate('kit.update', { id: c.id, qty: Math.min(MAX_QTY, c.qty), subhireQty: Math.min(MAX_QTY, c.subhireQty) }, { after })
  for (const id of f.remove) await client.mutate('kit.remove', { id }, { after })
}

/**
 * Jobs whose quote already put a product on twice (before 1.283.1) are tidied the first time someone who changes kit opens
 * them: once a job a device, as it's the same answer on every device and the server keeps the first.
 */
function useFoldQuoteLines(jobId: string, lines: readonly KitLineView[], on: boolean) {
  const twice = on && quoteLinesToFold(lines).remove.length > 0
  useEffect(() => {
    if (!twice || folded.has(jobId)) return
    folded.add(jobId)
    void foldQuoteLines(lines).catch(() => folded.delete(jobId))
  }, [twice, jobId, lines])
}
const folded = new Set<string>()

/**
 * The kit on the job's quote that isn't on its kit list yet (ADR 0102), its newest version, to put on in one press:
 * only ever more, so what the warehouse took off or changed isn't put back without asking. Quotes are only on the
 * devices of those who see money, so nobody else is offered it.
 */
function FromQuote({ job, view, lines }: { job: JobView; view: View; lines: readonly KitLineView[] }) {
  const { run, error } = useAct()
  const quote = view.money.quotesOf(job.id)[0]
  if (!quote) return null
  const adds = kitToAdd(view, quote.lines, job.id)
  // What the quote hires in of kit the list already has (audit of 22 December 2026, finding 11): the list went on reading
  // short, and the hire was typed again. Offered once the kit itself is on, which brings its own hires with it.
  const hires = adds.length ? [] : hiresFromQuote(quote.lines, (id) => view.money.package(id)?.items, lines)
  if (adds.length === 0 && hires.length === 0) return null
  const name = (id: string) => view.warehouse.models.find((m) => m.id === id)?.name ?? 'a product'
  if (adds.length === 0)
    return (
      <div className="kit-from-quote" role="group" aria-label="Subhired on the quote">
        <p>
          Subhired on the quote, and the kit list doesn't say so yet:{' '}
          {hires.map((h) => `${h.more} × ${name(h.modelId)}${h.supplier ? ` from ${h.supplier}` : ''}`).join(', ')}.
        </p>
        <Refusal error={error} />
        <button type="button" className="secondary" onClick={() => void run(() => carryHires(hires))}>
          Mark as subhired
        </button>
        <p className="hint">The job then stops reading short of them, and they're ready to order under Sub-hire.</p>
      </div>
    )
  return (
    <div className="kit-from-quote" role="group" aria-label="Kit on the quote">
      <p>
        {lines.length ? 'On the quote but not the kit list yet: ' : 'The quote has kit to put on the list: '}
        {adds.map((a) => `${a.qty} × ${name(a.modelId)}`).join(', ')}.
      </p>
      <Refusal error={error} />
      <button type="button" className="secondary" onClick={() => void run(() => addKitFromQuote(job.id, adds))}>
        {adds.length === 1 ? 'Add to kit' : `Add ${adds.length} to kit`}
      </button>
      <p className="hint">For the whole job. Change or take off any of them after, as with kit added by hand.</p>
    </div>
  )
}

/**
 * A package's kit on the job's kit list in one press (ADR 0116): each product it holds, for the whole job or one phase,
 * added to a line already there for it. Packages are on the devices of those who see money, so only they are offered it.
 */
function AddPackageKit({ job, view, lines }: { job: JobView; view: View; lines: readonly KitLineView[] }) {
  const packages = view.money.packages.filter((p) => p.items.length)
  const [f, setF] = useState({ packageId: packages[0]?.id ?? '', phaseId: '' })
  const { run, error } = useAct()
  const [added, setAdded] = useState('')
  const p = packages.find((x) => x.id === f.packageId)
  const brings = p ? accessoriesWith(p.items, view.warehouse.models) : []
  const nameOf = (id: string) => shownName(view.warehouse.models.find((m) => m.id === id)) ?? 'a product'
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!p) return
    setAdded('')
    const phaseId = f.phaseId || null
    const name = p.name.trim().slice(0, 200)
    void run(async () => {
      // With what its products go out with (ADR 0245): the accessories that always come, unless the package holds them itself.
      for (const i of [...p.items, ...brings]) {
        if (!view.warehouse.models.some((m) => m.id === i.modelId)) continue
        // Added to what this package already has on the list for those days, never to a line on its own (ADR 0310).
        const already = lines.find((l) => l.modelId === i.modelId && l.phaseId === phaseId && l.package === name)
        if (already) await client.mutate('kit.update', { id: already.id, qty: Math.min(MAX_QTY, already.qty + i.qty) })
        else await client.mutate('kit.add', { id: newId(), projectId: job.id, phaseId, modelId: i.modelId, qty: Math.min(MAX_QTY, i.qty), subhireQty: 0, supplier: '', notes: '', package: name })
      }
    }).then((ok) => ok && setAdded(`Added what ${p.name} holds: ${plural(p.items.length, 'product')}${brings.length ? `, and ${plural(brings.length, 'accessory', 'accessories')} that ${brings.length === 1 ? 'goes' : 'go'} with them` : ''}.`))
  }
  return (
    <form className="grid-form add-kit" onSubmit={submit} aria-label="Add a package">
      <h3 className="wide">Add a package</h3>
      <label className="wide">
        Package
        <select value={f.packageId} onChange={(e) => setF({ ...f, packageId: e.target.value })}>
          {packages.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        For <ForChoice job={job} value={f.phaseId} onChange={(phaseId) => setF({ ...f, phaseId })} />
      </label>
      {p && (
        <p className="hint wide">
          {packageIncludes(p, (id) => view.warehouse.models.find((m) => m.id === id)?.name)}.{brings.length > 0 && ` With their accessories: ${brings.map((b) => `${b.qty} × ${nameOf(b.modelId)}`).join(', ')}.`} Change any of them after, as with
          kit added by hand.
        </p>
      )}
      <Refusal error={error} className="wide" />
      {added && !error && (
        <p className="added wide" role="status">
          {added}
        </p>
      )}
      <button type="submit" className="wide">
        Add its kit
      </button>
    </form>
  )
}

/** A product from the stock list, for the whole job or a phase. One already on the job for the same days is added to. */
/**
 * Kit put on the job by hand, from the stock list. At the pick list (`atPick`, Colly, 3 December 2026) it's what the warehouse
 * noticed the quote missed: always for the whole job, with why in its note after "Added at the pick list", so the office can tell
 * it from their own; the row turns up on the list, ready to scan or count out.
 */
export function AddKit({ job, view, lines, atPick }: { job: JobView; view: View; lines: readonly KitLineView[]; atPick?: boolean }) {
  const w = view.warehouse
  const [f, setF] = useState({ product: '', qty: '1', phaseId: '', why: '' })
  const { run, error, refuse } = useAct()
  const [added, setAdded] = useState('')
  // What goes out with the product chosen (ADR 0245), each ticked to come with it: the ones that always come start ticked,
  // the ones that are only offered don't. A tick changed by hand holds until another product is chosen.
  const goesWith = accessoriesOf(w.models.find((x) => x.id === f.product), w.models)
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const comes = (a: { modelId: string; offered: boolean }) => ticks.get(a.modelId) ?? !a.offered
  const each = Number.isInteger(Number(f.qty)) && Number(f.qty) >= 1 ? Number(f.qty) : 1

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setAdded('')
    const m = w.models.find((x) => x.id === f.product)
    if (!m) return refuse('Which product? Type part of its name, or another name it goes by, and choose it from the list.')
    const n = Number(f.qty)
    if (!Number.isInteger(n) || n < 1 || n > MAX_QTY) return refuse('How many? A whole number, please.')
    const phaseId = f.phaseId || null
    const days = phaseId ? `for ${job.phases.find((p) => p.id === phaseId)?.name ?? 'that phase'}` : 'for the whole job'
    // At the pick list it's a line of its own, so the office can tell it from what they put on and quoted.
    // Nor added to one that came with something else (ADR 0310): that count is its package's or its product's.
    const already = atPick ? undefined : lines.find((l) => l.modelId === m.id && l.phaseId === phaseId && !l.under && !l.package)
    const headId = already?.id ?? newId()
    if (already && already.qty + n > MAX_QTY) return refuse(`That would make ${(already.qty + n).toLocaleString('en-IE')}, more than a line can hold.`)
    // Ready for the next product; a refusal brings what was typed back, unless the next thing has been typed since.
    const cleared = { ...f, product: '', qty: '1', why: '' }
    setF(cleared)
    const notes = atPick ? addedAtPickNote(f.why) : ''
    // Its accessories that are ticked (ADR 0245), so many for each one, go under it (ADR 0310): added to its own line of
    // them where it has one; at the pick list each is a line of its own, saying what it goes with where no reason was typed.
    const withIt = goesWith.filter(comes).map((a) => ({ a, qty: Math.min(MAX_QTY, a.qty * n), on: atPick ? undefined : lines.find((l) => l.modelId === a.modelId && l.phaseId === phaseId && l.under === headId) }))
    setTicks(new Map())
    void run(async () => {
      if (already) await client.mutate('kit.update', { id: already.id, qty: already.qty + n })
      else await client.mutate('kit.add', { id: headId, projectId: job.id, phaseId, modelId: m.id, qty: n, subhireQty: 0, supplier: '', notes })
      for (const x of withIt) {
        if (x.on) await client.mutate('kit.update', { id: x.on.id, qty: Math.min(MAX_QTY, x.on.qty + x.qty) })
        else
          await client.mutate('kit.add', { id: newId(), projectId: job.id, phaseId, modelId: x.a.modelId, qty: x.qty, subhireQty: 0, supplier: '', notes: atPick ? addedAtPickNote(f.why.trim() || `goes with ${nameWithLength(m)}`.slice(0, 400)) : '', under: headId })
      }
    }).then((ok) => {
      const then = atPick ? ' Scan or count them out on the list.' : ''
      const too = withIt.length ? `, with ${withIt.map((x) => `${x.qty} × ${nameWithLength(x.a.model)}`).join(', ')}` : ''
      if (ok) setAdded(already ? `Now ${already.qty + n} × ${nameWithLength(m)} ${days}${too}.${then}` : `Added ${n} × ${nameWithLength(m)} ${days}${too}.${then}`)
      else setF((now) => (now === cleared ? f : now))
    })
  }

  return (
    <form className="grid-form add-kit" onSubmit={submit} aria-label="Add kit">
      <h3 className="wide">{atPick ? 'Add kit the job needs' : 'Add kit'}</h3>
      {atPick && <p className="hint wide">Something the quote missed? Put it on the kit here. The office sees it was added at the pick list.</p>}
      {w.models.length === 0 && <p className="hint wide">Kit comes from the stock list, which is empty so far. Add products on the Stock tab.</p>}
      <ProductPicker
        label="Product"
        className="wide"
        products={w.models}
        value={f.product}
        onPick={(product) => {
          setTicks(new Map())
          setF((now) => ({ ...now, product }))
        }}
      />
      <label>
        How many <input type="number" inputMode="numeric" min={1} max={MAX_QTY} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} required />
      </label>
      {atPick ? (
        <label>
          Why <input value={f.why} maxLength={400} onChange={(e) => setF({ ...f, why: e.target.value })} placeholder="e.g. spares, DI for the keys" />
        </label>
      ) : (
        <label>
          For <ForChoice job={job} value={f.phaseId} onChange={(phaseId) => setF({ ...f, phaseId })} />
        </label>
      )}
      {goesWith.length > 0 && (
        <fieldset className="wide goes-with">
          <legend>Goes with it</legend>
          {goesWith.map((a) => (
            <label key={a.modelId} className="tick">
              <input type="checkbox" checked={comes(a)} onChange={(e) => setTicks((now) => new Map(now).set(a.modelId, e.target.checked))} />
              <span>
                {(a.qty * each).toLocaleString('en-IE')} × {nameWithLength(a.model)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <Refusal error={error} className="wide" />
      {added && !error && (
        <p className="added wide" role="status">
          {added}
        </p>
      )}
      <button type="submit" className="wide">
        Add to kit
      </button>
    </form>
  )
}
