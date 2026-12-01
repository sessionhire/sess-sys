import { finishGaps, finishGapWords, nameFromEmail, personForEmail, toFinish, type ModelView, type View } from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Top } from '../jobs/common.tsx'
import { productPhotoOf, Thumb } from '../Picture.tsx'
import { refuseField, settleRefusals, wholeIn } from '../required.ts'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { StockViews } from '../Views.tsx'
import { departmentIcon } from './kitIcon.ts'
import { useCelebrateWhen } from '../celebrate.ts'
import { FinishLookupCard, FinishSuggestion, useFinishStatus } from './FinishLookup.tsx'

/**
 * Products the office added, for the warehouse to finish (ADR 0224): Stock ›
 * To finish lists each with what it still lacks, and the product's page says
 * the same at the top. A product leaves the list by itself once nothing is
 * missing; whoever runs the stock can say Finished sooner, for kit that
 * really has no photo or weight to give.
 */

/** Who added it, by their name on the Crew tab where their email is there: "Colly Hewson", or "the office" while sign-in is off. */
function addedBy(view: View, m: ModelView): string {
  const email = m.toFinish?.by ?? ''
  if (!email) return 'the office'
  return personForEmail(view.crew.people, email)?.name ?? nameFromEmail(email)
}

const inWords = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)
const missingWords = (m: ModelView) => inWords(finishGaps(m).map((g) => finishGapWords(g, m)))

export function ToFinishScreen({ view }: { view: View }) {
  const list = toFinish(view.warehouse.models)
  const access = useAccess()
  const mayStock = access.can('stock')
  // Claude fills in what it can find on the web (ADR 0230), for anyone who adds products.
  const mayLook = access.can('products') && list.length > 0
  const status = useFinishStatus(mayLook)
  const canAsk = status.state === 'ready' && status.data.ok
  const { run, error } = useAct()
  // The last one finished while the list is open: To finish is empty, and that's worth a moment (ADR 0229).
  useCelebrateWhen(list.length === 0, '.to-finish .empty', 'to-finish', 'big')
  return (
    <div className="app warehouse to-finish">
      <Top view={view} title="Stock" views={<StockViews view={view} current="finish" />} heading="To finish" />
      {mayLook && <FinishLookupCard list={list} status={status} />}
      <section className="card">
        <h2>{list.length ? `Added by the office (${list.length})` : 'Added by the office'}</h2>
        <p className="hint">
          Products added while quoting or planning, with little more than a name. Fill in what each is missing with it in hand; it leaves this list once nothing
          is.
        </p>
        {list.length === 0 ? (
          <Empty>Nothing to finish. A product the office adds comes here until it has a photo, its weight and power, and labels or a count.</Empty>
        ) : (
          <ul className="job-list">
            {list.map((m) => (
              <li key={m.id} className="to-finish-row">
                <a className="job-row" href={`#stock/product/${encodeURIComponent(m.id)}`}>
                  <Thumb icon={departmentIcon(m.department)} src={productPhotoOf(m)} />
                  <div>
                    <b>
                      {m.name}
                      {m.lengthM ? ` (${m.lengthM} m)` : ''}
                    </b>
                    <p>Missing {missingWords(m)}</p>
                    <small>Added by {addedBy(view, m)}</small>
                  </div>
                </a>
                {mayLook && <FinishSuggestion m={m} on="list" canAsk={canAsk} />}
                {mayStock && (
                  <button type="button" onClick={() => void run(() => client.mutate('model.finished', { id: m.id }))}>
                    Finished
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Refusal error={error} />
      </section>
    </div>
  )
}

/**
 * At the top of a product's page while it's on To finish: who added it and what it lacks. Whoever runs the stock changes its
 * details as ever, or says Finished; anyone else who adds products fills in the weight, power and rack size it has none of, and
 * what they fill in stands (ADR 0224).
 */
export function FinishNote({ m, view }: { m: ModelView; view: View }) {
  const access = useAccess()
  const mayStock = access.can('stock')
  const mayFill = !mayStock && access.can('products')
  const { run, error, refuse } = useAct()
  const gaps = finishGaps(m)
  const onList = !!m.toFinish && !m.mistake && gaps.length > 0
  const status = useFinishStatus(onList && access.can('products'))
  const canAsk = status.state === 'ready' && status.data.ok
  const [weight, setWeight] = useState('')
  const [power, setPower] = useState('')
  const [units, setUnits] = useState('')
  const [depth, setDepth] = useState('')
  if (!onList) return null
  const fills = gaps.includes('weight') || gaps.includes('power') || gaps.includes('size')

  const fill = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    settleRefusals(form)
    refuse('')
    const kilos = weight.trim() ? Number(weight.replace(',', '.')) : undefined
    if (kilos !== undefined && !(kilos > 0 && kilos <= 10_000)) return refuseField(form, '[name=weight]', 'A weight in kg, such as 2.5.')
    const watts = power.trim() ? wholeIn(power, 0, 100_000) : undefined
    if (power.trim() && watts === undefined) return refuseField(form, '[name=power]', 'The power in whole watts, or 0 if it draws none.')
    const u = units.trim() ? wholeIn(units, 1, 60) : undefined
    if (units.trim() && u === undefined) return refuseField(form, '[name=units]', 'How many rack units high, such as 2.')
    const mm = depth.trim() ? wholeIn(depth, 1, 3000) : undefined
    if (depth.trim() && mm === undefined) return refuseField(form, '[name=depth]', 'The depth in whole mm.')
    const told = {
      ...(kilos !== undefined ? { weightKg: Math.round(kilos * 10) / 10 } : {}),
      ...(watts !== undefined ? { powerW: watts } : {}),
      ...(u !== undefined ? { units: u } : {}),
      ...(mm !== undefined ? { depthMm: mm } : {}),
    }
    if (!Object.keys(told).length) return refuse('Type at least one of them first.')
    void run(() => client.mutate('model.fill', { id: m.id, ...told })).then((ok) => {
      if (!ok) return
      setWeight('')
      setPower('')
      setUnits('')
      setDepth('')
    })
  }

  return (
    <div className="look-over finish-note" role="note">
      <p>
        <b>Added by {addedBy(view, m)}, for the warehouse to finish.</b> Still missing {missingWords(m)}.
        {mayStock ? ' Change its details with it in hand, or say it’s finished if there’s nothing more to give.' : ''}
      </p>
      {access.can('products') && <FinishSuggestion m={m} on="page" canAsk={canAsk} />}
      {mayFill && fills && (
        <form className="grid-form" onSubmit={fill} noValidate>
          {gaps.includes('weight') && (
            <label>
              Weight, in kg
              <input name="weight" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
            </label>
          )}
          {gaps.includes('power') && (
            <label>
              Power, in watts <span className="optional">(0 if none)</span>
              <input name="power" inputMode="numeric" value={power} onChange={(e) => setPower(e.target.value)} />
            </label>
          )}
          {gaps.includes('size') && m.units === null && (
            <label>
              Rack units high
              <input name="units" inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} />
            </label>
          )}
          {gaps.includes('size') && m.depthMm === null && (
            <label>
              Depth, in mm
              <input name="depth" inputMode="numeric" value={depth} onChange={(e) => setDepth(e.target.value)} />
            </label>
          )}
          <button type="submit" className="wide">
            Save
          </button>
        </form>
      )}
      {mayStock && (
        <button type="button" onClick={() => void run(() => client.mutate('model.finished', { id: m.id }))}>
          Finished
        </button>
      )}
      <Refusal error={error} />
    </div>
  )
}
