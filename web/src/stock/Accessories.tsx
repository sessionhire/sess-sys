import { accessoriesOf, MOST_ACCESSORIES, MOST_OF_AN_ACCESSORY, money, shownName, type Accessory, type ModelView, type View } from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Heading } from '../Icon.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { ProductAccessoryIdeas } from './AccessoryIdeas.tsx'

/**
 * A product's accessories on its page (ADR 0245): what goes out with each one, such as a speaker's stand, cable and
 * cover. Put on a quote, the product brings the ones that always come as lines under its own, and names the ones that
 * are only offered beside it. Each is included in the product's price unless it's marked as charged, when it goes on at
 * its own price from the price list.
 *
 * Read by everyone; changed by whoever runs the stock, the whole list at once, as a package's kit is.
 */

interface Row {
  modelId: string
  qty: string
  offered: boolean
  charged: boolean
}

const howWords = (a: Accessory, price: number | undefined, mayPrice: boolean) =>
  [a.offered ? 'Offered' : 'Always comes', a.charged ? (mayPrice && price ? `charged at ${money(price)} a day` : 'charged at its own price') : 'included in its price'].join(', ')

export function AccessoriesCard({ m, view, mayChange }: { m: ModelView; view: View; mayChange: boolean }) {
  const models = view.warehouse.models
  const [changing, setChanging] = useState(false)
  const { f, setF, overtaken, seen, reset } = useBoxes('model.update', {
    accessories: (m.accessories ?? []).filter((a) => models.some((x) => x.id === a.modelId)).map((a): Row => ({ modelId: a.modelId, qty: String(a.qty), offered: a.offered, charged: a.charged })),
  })
  const rows = changing ? f.accessories : undefined
  const setRows = (next: (rs: Row[]) => Row[]) => setF((f) => ({ accessories: next(f.accessories) }))
  const { run, error, refuse } = useAct()
  const now = accessoriesOf(m, models)
  // Where it is an accessory itself, so nobody wonders why it turns up on quotes.
  const of = models.filter((x) => x.id !== m.id && x.accessories?.some((a) => a.modelId === m.id))
  // Prices are the office's (ADR 0034): a role without money reads that one is charged, not what at.
  const mayPrice = useAccess().can('money')
  const nameOf = (id: string) => shownName(models.find((x) => x.id === id)) ?? 'A product no longer listed'

  const add = (modelId: string) => {
    if (!modelId || !rows) return
    if (modelId === m.id) return refuse(`${m.name} can't be its own accessory.`)
    if (rows.some((r) => r.modelId === modelId)) return refuse(`${nameOf(modelId)} is an accessory already: change how many.`)
    setRows((rs) => [...rs, { modelId, qty: '1', offered: false, charged: false }])
  }
  const change = (n: number, c: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === n ? { ...r, ...c } : r)))
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!rows) return
    const list = rows.map((r) => ({ modelId: r.modelId, qty: Number(r.qty.trim()), offered: r.offered, charged: r.charged }))
    const bad = list.find((a) => !Number.isInteger(a.qty) || a.qty < 1 || a.qty > MOST_OF_AN_ACCESSORY)
    if (bad) return refuse(`${nameOf(bad.modelId)}: how many go with each one is a whole number from 1 to ${MOST_OF_AN_ACCESSORY.toLocaleString('en-IE')}.`)
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('model.update', { id: m.id, accessories: list }, seen)).then((ok) => ok && setChanging(false))
  }

  // Nothing to say and nobody here to say it: a role that only reads is shown a product's accessories when it has some.
  if (!mayChange && !now.length && !of.length) return null
  return (
    <section className="card accessories" aria-label="Accessories">
      <Heading icon="kit">Accessories</Heading>
      <p className="hint">
        What goes out with each {m.name}, such as its stand, cable or cover. Put {m.name} on a quote and the ones that always come are added under it, how many following how many of it there are; the ones that are offered are named
        beside it, to add in a press.
      </p>
      {!rows && now.length === 0 && <p className="empty">No accessories yet.</p>}
      {!rows && now.length > 0 && (
        <ul className="accessory-list">
          {now.map((a) => (
            <li key={a.modelId}>
              <span>
                <b>{a.qty.toLocaleString('en-IE')} ×</b> <a href={`#stock/product/${a.modelId}`}>{shownName(a.model)}</a>
              </span>
              <small>{howWords(a, view.money.productPrice(a.modelId), mayPrice)}</small>
            </li>
          ))}
        </ul>
      )}
      {!rows && of.length > 0 && (
        <p className="hint">
          Goes out with{' '}
          {of.map((x, i) => (
            <span key={x.id}>
              {i > 0 && (i === of.length - 1 ? ' and ' : ', ')}
              <a href={`#stock/product/${x.id}`}>{shownName(x)}</a>
            </span>
          ))}
          , as an accessory.
        </p>
      )}
      {rows && (
        <form className="accessory-editor" onSubmit={save} noValidate aria-label={`The accessories of ${m.name}`}>
          {rows.map((r, n) => {
            const name = nameOf(r.modelId)
            const price = view.money.productPrice(r.modelId)
            return (
              <div key={r.modelId} className="accessory-row" role="group" aria-label={name}>
                <b>{name}</b>
                <label>
                  How many for each one
                  <input inputMode="numeric" autoComplete="off" value={r.qty} onChange={(e) => change(n, { qty: e.target.value })} aria-label={`How many ${name} for each ${m.name}`} />
                </label>
                <label>
                  On a quote
                  <select value={r.offered ? 'offered' : 'always'} onChange={(e) => change(n, { offered: e.target.value === 'offered' })} aria-label={`${name} on a quote`}>
                    <option value="always">Always comes</option>
                    <option value="offered">Offered</option>
                  </select>
                </label>
                <label>
                  Price
                  <select value={r.charged ? 'charged' : 'included'} onChange={(e) => change(n, { charged: e.target.value === 'charged' })} aria-label={`The price of ${name}`}>
                    <option value="included">Included in its price</option>
                    <option value="charged">{mayPrice && price ? `Charged at ${money(price)} a day` : 'Charged at its own price'}</option>
                  </select>
                </label>
                <button type="button" className="link quiet" onClick={() => setRows((rs) => rs.filter((_, k) => k !== n))} aria-label={`Take ${name} off`}>
                  Take off
                </button>
                {r.charged && mayPrice && !price && <small className="accessory-note">It has no price on the price list yet, so its line on a quote will ask for one.</small>}
              </div>
            )
          })}
          {rows.length < MOST_ACCESSORIES && (
            <ProductPicker label="Add an accessory" products={models.filter((x) => x.id !== m.id && !rows.some((r) => r.modelId === x.id))} value="" onPick={add} autoFocus={rows.length === 0} />
          )}
          <Refusal error={error} />
          <div className="actions">
            <button type="submit" className="primary">
              Save accessories
            </button>
            <button type="button" className="link quiet" onClick={() => setChanging(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!rows && <Refusal error={error} />}
      {!rows && mayChange && <ProductAccessoryIdeas view={view} modelId={m.id} />}
      {!rows && mayChange && (
        <div className="actions">
          <button type="button" onClick={() => (reset(), setChanging(true))}>
            {now.length ? 'Change accessories' : 'Add accessories'}
          </button>
          <Pending pending={m.pending} />
        </div>
      )}
    </section>
  )
}
