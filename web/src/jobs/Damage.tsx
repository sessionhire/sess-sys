import {
  DAMAGE_ASK_LABELS,
  DAMAGE_ASKS,
  DAMAGE_VAT_PERCENT,
  damageFileName,
  damageOf,
  damageSums,
  euroText,
  money,
  parseEuro,
  plural,
  shownName,
  type DamageAsk,
  type DamageFault,
  type DamageLine,
  type JobView,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { when } from '../format.ts'
import { GetFile } from '../GetFile.tsx'
import { useDamageByEmail } from '../MailboxCard.tsx'
import { FaultPhotos } from '../stock/FaultPhotos.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { serverUrl } from '../server.ts'
import { client } from '../sync.ts'
import { SendDamage } from './DamageEmail.tsx'

/**
 * A job's damage and loss (ADR 0252): what came back from it damaged, or didn't come back, with what each costs to replace
 * and what the client is asked for it, and the statement for the client as a PDF. Read from the faults reported against
 * the job on the pick list, the products' values and the office's choice for each line; changing any of them changes the
 * statement. Drawn only once something on the job came back wrong, for whoever sees money.
 */
export function DamageCard({ job, view }: { job: JobView; view: View }) {
  // Offered once the office has turned it on and the mailbox can send (step 3); until then it's downloaded and sent by hand.
  const byEmail = useDamageByEmail(view.money)
  const [composing, setComposing] = useState(false)
  const { run: sentRun, error: sentError } = useAct()
  const faults = view.faults.ofJob(job.id)
  const damage = damageOf(
    faults.map(
      (f): DamageFault => ({
        id: f.id,
        kind: f.kind,
        assetId: f.assetId,
        number: f.asset?.number || null,
        name: shownName(f.model) ?? 'A product since removed',
        qty: f.qty,
        note: f.note,
        outcome: f.outcome,
        at: f.at,
        valueCents: f.model?.valueCents ?? null,
        charge: view.money.damageCharge(f.id) ?? null,
      }),
    ),
  )
  if (!damage) return null
  const statement = view.money.damageStatement(job.id)
  const vat = !!statement?.vat
  const sums = damageSums(damage.askedCents, vat)
  const pending = faults.some((f) => f.pending) || !!statement?.pending || damage.lines.some((l) => view.money.damageCharge(l.faultId)?.pending)
  const damaged = damage.lines.filter((l) => l.kind === 'damaged').length
  const missing = damage.lines.length - damaged
  const came = [damaged && `${damaged.toLocaleString('en-IE')} damaged`, missing && `${missing.toLocaleString('en-IE')} missing`].filter(Boolean).join(' and ')
  const open = damage.lines.filter((l) => l.askedCents === null).length
  // Sent from the office's own mail or by hand (user flows of 14 December 2026, finding 4): with the email off, the only
  // way the job knows the client has it.
  const markSent = (on: boolean) => sentRun(() => client.mutate('damage.sentOtherwise', { projectId: job.id, on }))
  return (
    <section className="card damage" aria-label="Damage and loss">
      <Heading icon="repair">Damage and loss</Heading>
      <p className="damage-figure">
        Came back {came}. Charges come to <b>{money(sums.gross)}</b>
        {vat && ' including VAT'}
        {open ? `, with ${plural(open, 'line')} still to price.` : '.'}
      </p>
      <ul className="damage-lines">
        {damage.lines.map((l) => (
          <DamageRow key={l.faultId} l={l} jobId={job.id} href={hrefOf(faults, l)} />
        ))}
      </ul>
      <VatSwitch projectId={job.id} on={vat} sums={sums} />
      <p className="hint">
        Lost kit is charged at what it costs to replace, from the product's value. Say what to charge for each line of damage: a repair, what it costs to
        replace, or nothing. Damage marked not faulty, or kit found after all, is taken off.
        {pending && ' Some of this is still on this device: the statement has it once it has synced.'}
      </p>
      {statement?.emailed && (
        <p className="sent-line">
          <Icon name="done" />
          <span>
            <b>Emailed {when(statement.emailed.at)}</b>
            {statement.emailed.by ? ` by ${statement.emailed.by}` : ''} to {statement.emailed.to.join(', ')}
          </span>
        </p>
      )}
      {statement?.sentOtherwise && !statement.emailed && (
        <p className="sent-line">
          <Icon name="done" />
          <span>
            <b>Sent another way {when(statement.sentOtherwise.at)}</b>
            {statement.sentOtherwise.by ? ` by ${statement.sentOtherwise.by}` : ''}
          </span>
          <button type="button" className="link" onClick={() => void markSent(false)}>
            Not sent
          </button>
        </p>
      )}
      <Refusal error={sentError} />
      {composing ? (
        <SendDamage projectId={job.id} onSent={() => setComposing(false)} onCancel={() => setComposing(false)} />
      ) : (
        <div className="actions">
          {byEmail && (
            <button type="button" className="primary" onClick={() => setComposing(true)}>
              <Icon name="send" /> {statement?.emailed ? 'Email it again' : 'Email the statement'}
            </button>
          )}
          <GetFile
            href={serverUrl(`/api/jobs/${encodeURIComponent(job.id)}/damage.pdf?download=1`)}
            name={damageFileName(job.name)}
            label="Download the statement"
            working="Getting the statement…"
          />
          {!statement?.emailed && !statement?.sentOtherwise && (
            <button type="button" onClick={() => void markSent(true)}>
              Sent another way
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/** Whether the statement adds VAT to its charges: off unless the office turns it on, as the accountant says. */
function VatSwitch({ projectId, on, sums }: { projectId: string; on: boolean; sums: ReturnType<typeof damageSums> }) {
  const { run, error } = useAct()
  return (
    <>
      <label className="signal">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => void run(() => client.mutate('damage.vat', { projectId, on: e.target.checked }))} />
        <span>
          <b>Add VAT at {DAMAGE_VAT_PERCENT}%</b>
          <small>
            {on
              ? `On: ${money(sums.net)} before VAT, and ${money(sums.vat)} VAT.`
              : 'Off: the charges are asked as they are, with no VAT added. A charge for loss or damage is often outside VAT; ask the accountant.'}
          </small>
        </span>
      </label>
      <Refusal error={error} />
    </>
  )
}

const hrefOf = (faults: ReturnType<View['faults']['ofJob']>, l: DamageLine) => {
  const f = faults.find((x) => x.id === l.faultId)
  return f?.assetId ? `#stock/item/${encodeURIComponent(f.assetId)}` : `#stock/product/${encodeURIComponent(f?.modelId ?? '')}`
}

/** What a line charges, in words: the amount, "No charge", or why there's none yet. */
function chargeWords(l: DamageLine): string {
  if (l.ask === null) return 'To decide'
  if (l.ask === 'none') return 'No charge'
  if (l.askedCents === null) return 'No value'
  return money(l.askedCents)
}

function DamageRow({ l, jobId, href }: { l: DamageLine; jobId: string; href: string }) {
  const [changing, setChanging] = useState(false)
  return (
    <li aria-label={l.what}>
      <div className="damage-line">
        <span>
          <a href={href}>{l.what}</a>
          {l.qty > 1 && <span className="muted"> × {l.qty.toLocaleString('en-IE')}</span>}
          <br />
          <span className="muted">{[l.state, l.note].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="damage-charge">
          <span className={l.askedCents ? 'damage-value' : 'muted'}>{chargeWords(l)}</span>
          {!changing && (
            <button type="button" className="link" onClick={() => setChanging(true)} aria-label={`Change the charge for ${l.what}`}>
              Change
            </button>
          )}
        </span>
      </div>
      {changing && <ChargeForm l={l} onDone={() => setChanging(false)} />}
      <FaultPhotos faultId={l.faultId} jobId={jobId} what={l.what} />
    </li>
  )
}

/** What to charge for a line: what it costs to replace, an amount typed in, or nothing; or back to the usual. */
function ChargeForm({ l, onDone }: { l: DamageLine; onDone: () => void }) {
  const { f, set, overtaken, seen } = useBoxes(
    'damage.charge',
    { ask: l.ask, amount: l.ask === 'amount' && l.askedCents !== null ? euroText(l.askedCents) : '' },
    { as: { amount: 'cents' }, says: { ask: (a) => (a ? `“${DAMAGE_ASK_LABELS[a]}”` : undefined) } }
  )
  const { ask, amount } = f
  const { run, error, refuse } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!ask) return refuse('Pick what to charge.')
    let cents: number | null = null
    if (ask === 'amount') {
      const typed = parseEuro(amount)
      if (typed.reason) return refuse(typed.reason)
      if (typed.cents === null) return refuse('How much? Type the amount to charge.')
      cents = typed.cents ?? null
    }
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('damage.charge', { id: l.faultId, ask, cents }, seen)).then((ok) => ok && onDone())
  }
  const backToUsual = () => void run(() => client.mutate('damage.charge', { id: l.faultId, ask: null, cents: null })).then((ok) => ok && onDone())
  return (
    <form className="grid-form damage-form" onSubmit={save} aria-label={`Charge for ${l.what}`}>
      <fieldset className="wide">
        <legend>What to charge</legend>
        {DAMAGE_ASKS.map((a) => (
          <label key={a} className="tick">
            <input type="radio" name={`ask-${l.faultId}`} checked={ask === a} onChange={() => set({ ask: a })} />
            <span>
              {DAMAGE_ASK_LABELS[a]}
              {a === 'value' && <span className="muted"> ({l.valueCents === null ? 'no value on the stock list' : money(l.valueCents)})</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {ask === 'amount' && (
        <label>
          Amount for {l.qty > 1 ? `all ${l.qty.toLocaleString('en-IE')}` : 'it'}
          <input inputMode="decimal" autoComplete="off" placeholder="e.g. 180" value={amount} onChange={(e) => set({ amount: e.target.value })} autoFocus />
        </label>
      )}
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save
        </button>
        {l.chosen && (
          <button type="button" onClick={backToUsual}>
            Back to the usual
          </button>
        )}
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
