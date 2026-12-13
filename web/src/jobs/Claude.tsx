import {
  RATE_LABELS,
  RATE_UNIT,
  adviceSuggestions,
  assistantBlocked,
  changeWords,
  euroText,
  matcherFor,
  stockList,
  money,
  plural,
  withModel,
  ENQUIRY_LENGTH,
  type AskedLine,
  type AssistantStatus,
  type EnquiryReading,
  type MailThread,
  type Pricing,
  type QuoteAdvice,
  type Suggestion,
  type View,
} from '@sh/shared'
import { useState } from 'react'
import { useMe } from '../crew/Leave.tsx'
import { when } from '../format.ts'
import { Questions } from '../home/Answer.tsx'
import { wholeIn } from '../required.ts'
import { Heading } from '../Icon.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { useAccess } from '../role.ts'
import { useClaudeMade } from '../claudeMade.ts'
import { useLate } from '../useLate.ts'
import { useToday } from '../view.ts'
import { getJson, postJson, useAsked, type Loaded } from './rms.ts'

/**
 * Claude on the quote screens (ADR 0096). It reads an enquiry into a job
 * and its lines, or suggests changes to a quote when asked in words, and
 * the screen shows what it suggests under "Suggested by Claude", every
 * line ticked to take or not and every product to change: nothing is
 * saved until a person presses to take it, and then it's saved as if they
 * had typed it. Offered only to the office and directors, once the
 * company turns Claude on under Admin.
 */

/** Long enough for Claude to read a long enquiry; anything else the app asks waits 15 seconds. */
const CLAUDE_WAITS_MS = 100_000

/** Whether Claude is offered here, and once asked, whether it can be asked now. */
export function useClaude(view: View): { offered: boolean; status: Loaded<AssistantStatus> } {
  const access = useAccess()
  const offered = view.office.useAssistant && access.can('money')
  const status = useAsked(offered, 'assistant', () => getJson<AssistantStatus>('/api/assistant'))
  return { offered, status }
}

const blocked = (s: Loaded<AssistantStatus>) => (s.state === 'ready' ? assistantBlocked(s.data) : s.state === 'loading' ? null : s.state === 'gone' ? s.error : 'Claude needs signal.')

/** What the device matches and prices Claude's lines with: the stock list and the price list. */
export function pricingOf(view: View): Pricing {
  const models = view.warehouse.models
  return {
    matcher: matcherFor(models),
    model: (id) => models.find((x) => x.id === id),
    productPrice: view.money.productPrice,
    productRate: view.money.productRate,
    rolePrice: view.money.rolePrice,
    roles: view.money.roles.map((r) => r.role),
    byListId: (listId) => models.find((x) => x.listId === listId && !x.mistake)?.id,
    // The product Claude picked from the stock list it was shown (ADR 0246).
    byName: stockList(models).byName,
  }
}

/** One of Claude's lines, and whether it's to be taken. */
export interface Offered {
  s: Suggestion
  take: boolean
}
export const offer = (ss: readonly Suggestion[]): Offered[] => ss.map((s) => ({ s, take: true }))

async function asking<T>(url: string, body: unknown): Promise<{ data?: T; error?: string }> {
  const l = await postJson<T>(url, body, CLAUDE_WAITS_MS)
  if (l.state === 'ready') return { data: l.data }
  if (l.state === 'gone') return { error: l.error }
  return { error: 'Claude didn’t answer in time, or there’s no signal. Try again.' }
}

/**
 * The mark on a job, client or venue Claude made from the operations mailbox that nobody has changed since (ADR 0200):
 * "Drafted by Claude" until someone changes the job or its quote, "Added by Claude" until someone edits the client or
 * venue. Quiet, as a note beside the status, not a colour of its own: it says whose the first draft was, not that
 * anything is wrong. Only where Claude is offered.
 */
export function ClaudeMark({ view, of, id }: { view: View; of: 'jobs' | 'clients' | 'venues'; id: string }) {
  const access = useAccess()
  const made = useClaudeMade(view.office.useAssistant && access.can('money'))
  if (!made[of].has(id)) return null
  return (
    <small className="flag claude-mark" title={of === 'jobs' ? 'Claude made this from the operations mailbox, and nobody has changed the job or its quote since. Check both.' : 'Claude added this from the operations mailbox, and nobody has changed it since. Check it.'}>
      {of === 'jobs' ? 'Drafted by Claude' : 'Added by Claude'}
    </small>
  )
}

/** The label on everything Claude suggests, so it's never taken for what someone typed. */
export function ByClaude({ children }: { children?: string }) {
  return <p className="by-claude">{children ?? 'Suggested by Claude. Check each line before you take it.'}</p>
}

/** Pasting an enquiry in for Claude to read. */
export function FromEnquiry({ status, onRead }: { status: Loaded<AssistantStatus>; onRead: (r: EnquiryReading) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const late = useLate(busy)
  const no = blocked(status)
  const read = async () => {
    setBusy(true)
    setError('')
    const { data, error } = await asking<EnquiryReading>('/api/assistant/enquiry', { text })
    setBusy(false)
    if (data) onRead(data)
    else setError(error ?? '')
  }
  return (
    <section className="from-enquiry wide" aria-label="From an enquiry">
      <label>
        Paste an enquiry
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={ENQUIRY_LENGTH} rows={5} placeholder="Paste the client’s email or message, and Claude fills in the job and suggests its lines." />
      </label>
      <div className="actions">
        <button type="button" onClick={() => void read()} disabled={busy || !!no || text.trim().length < 20}>
          {late ? 'Reading…' : 'Read with Claude'}
        </button>
        <span className="hint" aria-live="polite">
          {busy ? (late ? 'Claude is reading it. This can take up to a minute.' : '') : (no ?? 'What you paste is sent to Anthropic to read. The app doesn’t keep it.')}
        </span>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

/** Claude's lines, each ticked to take, its number to change, and kit's product to choose from those most like it. */
export function Suggestions({ view, items, onChange }: { view: View; items: Offered[]; onChange: (next: Offered[]) => void }) {
  const p = pricingOf(view)
  const models = view.warehouse.models
  const set = (i: number, o: Partial<Offered>) => onChange(items.map((x, j) => (j === i ? { ...x, ...o } : x)))
  return (
    <ul className="plain claude-lines">
      {items.map(({ s, take }, i) => {
        const unsure = s.kind === 'kit' && (s.how === 'close' || s.how === 'none') && !s.modelId
        const likely = s.likely.map((id) => models.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m)
        return (
          <li key={s.key} className={take ? 'claude-line' : 'claude-line left'}>
            <label className="take">
              <input type="checkbox" checked={take} onChange={(e) => set(i, { take: e.target.checked })} />
              <span>
                <b>
                  {s.qty} × {s.what}
                </b>
                {s.note && <small className={s.beyond ? 'line-note beyond' : 'line-note'}>{s.note}</small>}
                <small>
                  {[
                    s.group || 'Other',
                    s.what !== s.said ? `written “${s.said}”` : '',
                    s.per === 'once' ? 'once' : `${s.days} ${s.days === 1 ? 'day' : 'days'}`,
                    s.rate ? RATE_LABELS[s.rate] : '',
                    s.cents === undefined ? 'no price yet' : `${money(s.cents)}${s.per === 'once' ? '' : s.rate && RATE_UNIT[s.rate] === 'week' ? ' a week' : ' a day'}`,
                    s.discountPct ? `${s.discountPct}% off` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
            </label>
            {take && (
              <div className="grid-form">
                {s.kind === 'kit' && (
                  <ProductPicker
                    label={unsure ? 'Which product? Not sure' : 'Product'}
                    products={models}
                    value={s.modelId ?? ''}
                    shownAs={s.modelId ? undefined : 'As written'}
                    first={likely}
                    actions={[{ key: 'none', label: 'As written, not from the stock list' }]}
                    onPick={(id) => set(i, { s: withModel(p, s, id) })}
                    onAction={() => set(i, { s: withModel(p, s, null) })}
                  />
                )}
                <label>
                  How many
                  <HowMany qty={s.qty} onQty={(qty) => set(i, { s: { ...s, qty } })} />
                </label>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * A line's How many, kept as typed so it can be emptied to type another (Colly, 14 November 2026): a whole number from 1 to
 * 10,000 counts as it's typed, and leaving the box with anything else puts back the last that counted.
 */
function HowMany({ qty, onQty }: { qty: number; onQty: (qty: number) => void }) {
  const [typed, setTyped] = useState(String(qty))
  const counts = (text: string) => wholeIn(text, 1, 10_000)
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={10_000}
      value={typed}
      onChange={(e) => {
        setTyped(e.target.value)
        const n = counts(e.target.value)
        if (n !== undefined) onQty(n)
      }}
      onBlur={() => {
        if (counts(typed) === undefined) setTyped(String(qty))
      }}
    />
  )
}

/** "9 lines, 2 with no price yet": what pressing take will put on the quote. */
export function takingWords(items: readonly Offered[]): string {
  const taking = items.filter((x) => x.take)
  const unpriced = taking.filter((x) => x.s.cents === undefined).length
  return `${plural(taking.length, 'line')}${unpriced ? `, ${unpriced} with no price yet` : ''}`
}

/** What Claude suggests for an open quote, to take in one press or to leave. */
export interface Advice {
  advice: QuoteAdvice
  add: Offered[]
  /** Of the lines to take off and the changes, which are ticked. */
  remove: Record<string, boolean>
  change: Record<string, boolean>
  discount: boolean
}

/** What a thread's mail asks to change on a quote, ready for the card: each line ticked to take. */
export function toAdvice(view: View, data: QuoteAdvice, jobDays: number): Advice {
  return {
    advice: data,
    add: offer(adviceSuggestions(data, pricingOf(view), jobDays)),
    remove: Object.fromEntries(data.remove.map((id) => [id, true])),
    change: Object.fromEntries(data.change.map((c) => [c.lineId, true])),
    discount: data.discountPct !== null,
  }
}

/** Claude's suggestions for the quote: each ticked to take, then taken in one press, or left. */
export function AdviceCard({
  view,
  a,
  lines,
  discountPct,
  onChange,
  onTake,
  onLeave,
}: {
  view: View
  a: Advice
  lines: AskedLine[]
  discountPct: number
  onChange: (a: Advice) => void
  onTake: () => void
  onLeave: () => void
}) {
  const by = new Map(lines.map((l) => [l.id, l]))
  const removes = a.advice.remove.filter((id) => by.has(id))
  const changes = a.advice.change.filter((c) => by.has(c.lineId))
  const count = a.add.filter((x) => x.take).length + removes.filter((id) => a.remove[id]).length + changes.filter((c) => a.change[c.lineId]).length + (a.discount ? 1 : 0)
  const nothing = !a.add.length && !removes.length && !changes.length && a.advice.discountPct === null
  const euro = (c: number) => `€${euroText(c)}`
  return (
    <section className="claude-advice" aria-label="Suggested by Claude">
      <ByClaude>Suggested by Claude</ByClaude>
      {a.advice.note && <p>{a.advice.note}</p>}
      {a.add.length > 0 && (
        <>
          <h3 className="group">To add</h3>
          <Suggestions view={view} items={a.add} onChange={(add) => onChange({ ...a, add })} />
        </>
      )}
      {(removes.length > 0 || changes.length > 0 || a.advice.discountPct !== null) && (
        <>
          <h3 className="group">To change</h3>
          <ul className="plain claude-lines">
            {removes.map((id) => (
              <li key={`r-${id}`} className="claude-line">
                <label className="take">
                  <input type="checkbox" checked={!!a.remove[id]} onChange={(e) => onChange({ ...a, remove: { ...a.remove, [id]: e.target.checked } })} />
                  <span>
                    <b>Take off {by.get(id)!.what}</b>
                  </span>
                </label>
              </li>
            ))}
            {changes.map((c) => (
              <li key={`c-${c.lineId}`} className="claude-line">
                <label className="take">
                  <input type="checkbox" checked={!!a.change[c.lineId]} onChange={(e) => onChange({ ...a, change: { ...a.change, [c.lineId]: e.target.checked } })} />
                  <span>
                    <b>{by.get(c.lineId)!.what}</b>
                    <small>{changeWords(c, by.get(c.lineId)!, euro)}</small>
                  </span>
                </label>
              </li>
            ))}
            {a.advice.discountPct !== null && (
              <li className="claude-line">
                <label className="take">
                  <input type="checkbox" checked={a.discount} onChange={(e) => onChange({ ...a, discount: e.target.checked })} />
                  <span>
                    <b>
                      Discount on the whole quote: {discountPct}% to {a.advice.discountPct}%
                    </b>
                  </span>
                </label>
              </li>
            )}
          </ul>
        </>
      )}
      {nothing && !a.advice.note && <p>Claude had nothing to change.</p>}
      <div className="actions">
        {!nothing && (
          <button type="button" className="primary" onClick={onTake} disabled={count === 0}>
            {count === 1 ? 'Make this change' : `Make ${count} changes`}
          </button>
        )}
        <button type="button" className="link quiet" onClick={onLeave}>
          {nothing ? 'Close' : 'Leave as is'}
        </button>
      </div>
    </section>
  )
}

// --- The operations mailbox (ADR 0098) --------------------------------------------

/** The mail Claude read, for the screens that show it; asked again when `again` changes. */
export function useMail(offered: boolean, projectId?: string, again = 0): Loaded<{ threads: MailThread[] }> {
  return useAsked(offered, `mail-${projectId ?? ''}`, () => getJson<{ threads: MailThread[] }>(`/api/assistant/mail${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`), again)
}

/** "Aoife Byrne, 3 mails, the last today at 09:12". */
const threadWords = (t: MailThread) => `${t.from || 'Someone'}, ${plural(t.messages, 'mail')}, the last ${when(t.lastAt)}`

/**
 * On a draft quote: the email threads about its job, what Claude read in them, and what the latest mail asks to change
 * on a quote someone has changed, to take in one press or leave.
 */
export function MailOnQuote({ view, projectId, jobDays, lines, discountPct, onTake }: { view: View; projectId: string; jobDays: number; lines: AskedLine[]; discountPct: number; onTake: (a: Advice) => void }) {
  const [again, setAgain] = useState(0)
  const mail = useMail(true, projectId, again)
  const [shown, setShown] = useState<Record<string, Advice>>({})
  const threads = mail.state === 'ready' ? mail.data.threads : []
  const { me } = useMe(view)
  const today = useToday()
  const asked = (t: MailThread) => view.tasks.ofThread(t.id)
  if (!threads.length) return null
  const done = async (t: MailThread) => {
    await postJson(`/api/assistant/mail/${encodeURIComponent(t.id)}/done`, {})
    setShown(({ [t.id]: _, ...rest }) => rest)
    setAgain((n) => n + 1)
  }
  return (
    <>
      {threads.map((t) => {
        const a = t.advice ? (shown[t.id] ?? toAdvice(view, t.advice, jobDays)) : undefined
        return (
          <section key={t.id} className="claude-advice" aria-label={`From the email “${t.subject}”`}>
            <ByClaude>{t.drafting ? 'Drafted by Claude from the email thread, and kept up to date with it until someone changes the quote.' : 'Read by Claude in the email thread.'}</ByClaude>
            <p>
              <b>{t.subject || 'No subject'}</b>
              <br />
              <small className="hint">{threadWords(t)}</small>
            </p>
            {t.summary && <p>{t.summary}</p>}
            {/* Each is a task on Home › To do (ADR 0287), answered here or there; a thread read before that lists them plainly. */}
            {asked(t).length > 0 ? (
              <>
                <h3 className="group">To ask the client</h3>
                <Questions tasks={asked(t)} view={view} me={me} today={today} />
              </>
            ) : (
              t.questions.length > 0 && (
                <>
                  <h3 className="group">To ask the client</h3>
                  <ul>
                    {t.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </>
              )
            )}
            {a && (
              <AdviceCard
                view={view}
                a={a}
                lines={lines}
                discountPct={discountPct}
                onChange={(next) => setShown({ ...shown, [t.id]: next })}
                onTake={() => {
                  onTake(a)
                  void done(t)
                }}
                onLeave={() => void done(t)}
              />
            )}
          </section>
        )
      })}
    </>
  )
}

/** On Money › To follow up: the threads Claude read in the last month that are enquiries or about a job, each opening its quote. */
export function FromMailbox({ view }: { view: View }) {
  const { offered } = useClaude(view)
  const canSee = useAccess().can('settings')
  const mail = useMail(offered)
  const threads = mail.state === 'ready' ? mail.data.threads : []
  if (!offered || !threads.length) return null
  const job = (id: string | null) => (id ? view.jobs.jobs.find((j) => j.id === id) : undefined)
  return (
    <section className="card from-mailbox" aria-label="From the operations mailbox">
      <Heading icon="mail">From the operations mailbox</Heading>
      <p className="hint">
        Mail cc’d to operations@ in the last month. Claude drafts a quote for each new enquiry and keeps it up to date until someone changes it. Mail not cc’d
        there isn’t seen.
        {/* Everything it read, the mail it took to be nothing to quote included, and why (ADR 0200). */}
        {canSee && (
          <>
            {' '}
            <a href="#admin/claude">Everything Claude read, and why</a>
          </>
        )}
      </p>
      <ul>
        {threads.map((t) => {
          const j = job(t.projectId)
          return (
            <li key={t.id}>
              {j ? <a href={`#jobs/${encodeURIComponent(j.id)}/quote`}>{t.subject || j.name}</a> : <b>{t.subject || 'No subject'}</b>}
              <small>
                {[j ? (t.kind === 'enquiry' ? `New enquiry: ${j.name}` : j.name) : '', threadWords(t), t.drafting ? 'drafted by Claude' : t.advice ? 'changes to look at' : ''].filter(Boolean).join(' · ')}
              </small>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
