import { damageFileName, damageOf, money, plural, shownName, type DamageFault, type DamageLine, type JobView, type View } from '@sh/shared'
import { GetFile } from '../GetFile.tsx'
import { Heading } from '../Icon.tsx'
import { serverUrl } from '../server.ts'

/**
 * A job's damage and loss (ADR 0252): what came back from it damaged, or didn't come back, with what each costs to replace,
 * and the statement for the client as a PDF. Read from the faults reported against the job on the pick list and the
 * products' values; nothing is stored, so changing a fault or a value changes the statement. Drawn only once something
 * on the job came back wrong, for whoever sees money.
 */
export function DamageCard({ job, view }: { job: JobView; view: View }) {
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
      }),
    ),
  )
  if (!damage) return null
  const pending = faults.some((f) => f.pending)
  const damaged = damage.lines.filter((l) => l.kind === 'damaged').length
  const missing = damage.lines.length - damaged
  const came = [damaged && `${damaged.toLocaleString('en-IE')} damaged`, missing && `${missing.toLocaleString('en-IE')} missing`].filter(Boolean).join(' and ')
  const hrefOf = (l: DamageLine) => {
    const f = faults.find((x) => x.id === l.faultId)
    return f?.assetId ? `#stock/item/${encodeURIComponent(f.assetId)}` : `#stock/product/${encodeURIComponent(f?.modelId ?? '')}`
  }
  return (
    <section className="card damage" aria-label="Damage and loss">
      <Heading icon="repair">Damage and loss</Heading>
      {damage.unvalued === damage.lines.length ? (
        <p className="damage-figure">Came back {came}. None of it has a value on the stock list yet.</p>
      ) : (
        <p className="damage-figure">
          Came back {came}: <b>{money(damage.valuedCents)}</b> to replace
          {damage.unvalued ? `, and ${plural(damage.unvalued, 'line')} with no value on the stock list.` : '.'}
        </p>
      )}
      <ul className="damage-lines">
        {damage.lines.map((l) => (
          <li key={l.faultId}>
            <span>
              <a href={hrefOf(l)}>{l.what}</a>
              {l.qty > 1 && <span className="muted"> × {l.qty.toLocaleString('en-IE')}</span>}
              <br />
              <span className="muted">{[l.state, l.note].filter(Boolean).join(' · ')}</span>
            </span>
            <span className={l.valueCents === null ? 'muted' : 'damage-value'}>{l.valueCents === null ? 'No value' : money(l.valueCents)}</span>
          </li>
        ))}
      </ul>
      <p className="hint">
        For the client: each is what one costs to replace, times how many. Change a value on the product's page. Damage marked not faulty, or kit found after
        all, is taken off.
        {pending && ' Some of this is still on this device: the statement has it once it has synced.'}
      </p>
      <div className="actions">
        <GetFile
          href={serverUrl(`/api/jobs/${encodeURIComponent(job.id)}/damage.pdf?download=1`)}
          name={damageFileName(job.name)}
          label="Download the statement"
          working="Getting the statement…"
        />
      </div>
    </section>
  )
}
