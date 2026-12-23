import {
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  euroText,
  MOST_PACKAGE_ITEMS,
  money,
  newId,
  packageIncludes,
  packageSaving,
  packageWorth,
  parseEuro,
  RATE_LABELS,
  RATE_RULES,
  RATE_UNIT,
  type Department,
  type Package,
  type PackageWorth,
  type RateRule,
  type View,
} from '@sh/shared'
import { useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Empty } from '../Empty.tsx'
import { Heading } from '../Icon.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'

/**
 * Packages on the price list (ADR 0087, ADR 0116): named sets of kit, as the office's "Mic package" and "Cable package"
 * were in Current RMS. Each has a name, the department it's listed under, what it holds and its rule. Its price starts
 * at what its items come to on the price list; one of its own is a discount from that. On a quote it's a shortcut for its kit: its line, with each product a line under it. One is open
 * to change at a time.
 */
export function PackagesCard({ view, onPage }: { view: View; onPage?: boolean }) {
  const m = view.money
  const [open, setOpen] = useState<string>()
  const nameOf = (id: string) => view.warehouse.models.find((x) => x.id === id)?.name
  const worthOf = (p: Package) => packageWorth(p, (id) => ({ cents: m.productPrice(id), rate: m.productRate(id) }))
  return (
    <section className={onPage ? 'card plain packages' : 'card packages'} aria-label="Packages">
      {!onPage && <Heading icon="kit">Packages</Heading>}
      <p className="hint">
        Named sets of kit, such as a mic package or a small PA: a shortcut for adding the kit. On a quote it's one line with its kit listed under it, each to change for the
        job. It starts at what its kit comes to at the price list's prices; a price of its own is a discount from that, and the quote shows the saving.
      </p>
      {/* First in the list, as every list's add is (UX sweep, 6 November 2026, move 1). */}
      {open === 'new' ? (
        <PackageEditor view={view} onDone={() => setOpen(undefined)} />
      ) : (
        <button type="button" onClick={() => setOpen('new')}>
          Add a package
        </button>
      )}
      {m.packages.length === 0 && open !== 'new' && <Empty>No packages yet.</Empty>}
      {m.packages.map((p) =>
        open === p.id ? (
          <PackageEditor key={p.id} view={view} was={p} onDone={() => setOpen(undefined)} />
        ) : (
          <div key={p.id} className="row package-row">
            <div>
              <b>{p.name}</b>
              <p>{packageIncludes(p, nameOf) || 'Holds nothing yet'}</p>
            </div>
            <div className="actions">
              <PackagePrice dayCents={p.dayCents} rate={p.rate} worth={worthOf(p)} />
              <span className="muted">{DEPARTMENT_LABELS[p.department]}</span>
              <Pending pending={p.pending} />
              <button type="button" onClick={() => setOpen(p.id)} aria-label={`Change ${p.name}`}>
                Change
              </button>
            </div>
          </div>
        )
      )}
    </section>
  )
}

/** A package's price on the list (ADR 0116): its items' total, or its own price with what it takes off that. */
function PackagePrice({ dayCents, rate, worth }: { dayCents: number; rate?: RateRule; worth: PackageWorth }) {
  const unit = RATE_UNIT[rate ?? 'daily']
  if (!dayCents) return <span className="amount">{worth.cents ? `${money(worth.cents)} a ${unit}, its items` : 'Its items’ prices'}</span>
  const off = worth.unpriced ? undefined : packageSaving(worth.cents, dayCents)
  return (
    <span className="amount">
      {money(dayCents)} a {unit}
      {off && <span className="muted package-saving"> · {money(off.cents)} off its items’ {money(worth.cents)}</span>}
    </span>
  )
}

/** What the price field says under it (ADR 0116): what the items come to, and what a price of its own takes off. */
function priceNote(price: string, worth: PackageWorth, unit: string): string {
  const unpriced = worth.unpriced ? ` ${worth.unpriced === 1 ? 'One item has' : `${worth.unpriced} items have`} no price a ${unit} to count.` : ''
  if (worth.cents === 0 && !worth.unpriced) return 'Empty: its items’ total, at the price list’s prices.'
  const own = parseEuro(price)
  if (own.reason || !own.cents) return `Empty: its items’ total, ${money(worth.cents)} a ${unit}.${unpriced}`
  const off = packageSaving(worth.cents, own.cents)
  if (off) return `${money(off.cents)} off its items’ ${money(worth.cents)} (${off.pct}%).${unpriced}`
  return `Its items come to ${money(worth.cents)}, so this is no saving.${unpriced}`
}

interface ItemDraft {
  modelId: string
  qty: string
}
const itemDrafts = (items: readonly { modelId: string; qty: number }[]): ItemDraft[] => items.map((i) => ({ modelId: i.modelId, qty: String(i.qty) }))

/** The products and how many a new package starts with: a quote's kit, saved as a package (ADR 0116). */
export interface PackageStart {
  items: readonly { modelId: string; qty: number }[]
  department: Department
}

export function PackageEditor({ view, was, start, onDone }: { view: View; was?: Package; start?: PackageStart; onDone: (saved?: string) => void }) {
  // Inside a quote's own form when saved from one (ADR 0116), where a form can't sit: a group, saved by its button or Enter.
  const nested = !!start
  const [blank] = useState(() => ({ name: '', department: start?.department ?? ('audio' as Department), price: '', rate: 'daily' as RateRule, items: itemDrafts(start?.items ?? []), notes: '' }))
  const { f, set, setF, overtaken, seen } = useBoxes(
    'package.save',
    was
      ? { name: was.name, department: was.department, price: was.dayCents ? euroText(was.dayCents) : '', rate: was.rate ?? 'daily', items: itemDrafts(was.items), notes: was.notes }
      : blank,
    { as: { price: 'dayCents' }, says: { department: (d) => DEPARTMENT_LABELS[d], rate: (r) => `“${RATE_LABELS[r]}”` } }
  )
  const { name, department, price, rate, items, notes } = f
  const setItems = (next: (is: ItemDraft[]) => ItemDraft[]) => setF((now) => ({ ...now, items: next(now.items) }))
  const { run, error, refuse } = useAct()
  const models = view.warehouse.models
  const nameOf = (id: string) => models.find((x) => x.id === id)?.name ?? 'A product no longer listed'
  // What its items come to as typed, which the price starts at and is a discount from (ADR 0116).
  const worth = packageWorth(
    { rate, items: items.map((i) => ({ modelId: i.modelId, qty: Number(i.qty.trim()) })).filter((i) => Number.isInteger(i.qty) && i.qty > 0) },
    (id) => ({ cents: view.money.productPrice(id), rate: view.money.productRate(id) })
  )

  const add = (modelId: string) => {
    if (!modelId) return
    if (items.some((i) => i.modelId === modelId)) return refuse(`${nameOf(modelId)} is in the package already: change how many.`)
    // The first product says where the package is listed, unless that's been chosen.
    if (!was && !start && items.length === 0) {
      const d = models.find((x) => x.id === modelId)?.department
      if (d) set({ department: d })
    }
    setItems((is) => [...is, { modelId, qty: '1' }])
  }
  const save = (e: FormEvent | KeyboardEvent | MouseEvent) => {
    e.preventDefault()
    const p = parseEuro(price)
    if (p.reason) return refuse(p.reason)
    const read = items.map((i) => ({ modelId: i.modelId, qty: Number(i.qty.trim()) }))
    if (read.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 10_000)) return refuse('How many of each is a whole number from 1 to 10,000.')
    // No price: charged by its kit (ADR 0116), so it needs some.
    if (!p.cents && read.length === 0) return refuse('A package with no price of its own is charged by its kit: add at least one product.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const id = was?.id ?? newId()
    void run(async () => {
      await client.mutate('package.save', { id, name, department, dayCents: p.cents ?? 0, rate, items: read, notes }, seen)
      onDone(id)
    })
  }
  const remove = () =>
    void run(async () => {
      await client.mutate('package.remove', { id: was!.id })
      onDone()
    })

  const Form = nested ? 'div' : 'form'
  return (
    <Form
      className="package-editor"
      role={nested ? 'form' : undefined}
      onSubmit={nested ? undefined : save}
      onKeyDown={nested ? (e: KeyboardEvent) => e.key === 'Enter' && e.target instanceof HTMLInputElement && save(e) : undefined}
      aria-label={was ? `Change ${was.name}` : start ? 'Save as a package' : 'New package'}
    >
      {start && (
        <>
          <h3>Save as a package</h3>
          <p className="hint">Each product on the quote once, with how many. It goes on Stock › Packages, to start the next quote from.</p>
        </>
      )}
      <div className="package-fields">
        <label className="field">
          Name
          <input value={name} onChange={(e) => set({ name: e.target.value })} maxLength={200} placeholder="Mic package" autoFocus />
        </label>
        <label className="field">
          Listed under
          <select value={department} onChange={(e) => set({ department: e.target.value as Department })}>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {DEPARTMENT_LABELS[d]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Price, € a {RATE_UNIT[rate]} <span className="optional">(optional)</span>
          <input inputMode="decimal" value={price} onChange={(e) => set({ price: e.target.value })} placeholder={worth.cents ? euroText(worth.cents) : '100'} />
          <small aria-live="polite">{priceNote(price, worth, RATE_UNIT[rate])}</small>
        </label>
        <label className="field">
          Charged
          <select value={rate} onChange={(e) => set({ rate: e.target.value as RateRule })}>
            {RATE_RULES.map((r) => (
              <option key={r} value={r}>
                {RATE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="package-items">
        <legend>What it holds</legend>
        {items.map((i, n) => (
          <div key={i.modelId} className="package-item">
            <span>{nameOf(i.modelId)}</span>
            <label>
              How many
              <input
                inputMode="numeric"
                value={i.qty}
                onChange={(e) => setItems((is) => is.map((x, k) => (k === n ? { ...x, qty: e.target.value } : x)))}
                aria-label={`How many ${nameOf(i.modelId)}`}
              />
            </label>
            <button type="button" className="link quiet" onClick={() => setItems((is) => is.filter((_, k) => k !== n))} aria-label={`Take ${nameOf(i.modelId)} out`}>
              Take out
            </button>
          </div>
        ))}
        {items.length < MOST_PACKAGE_ITEMS && <ProductPicker label="Add a product to it" products={models} value="" onPick={add} />}
      </fieldset>
      <label className="field">
        Anything else it includes
        <input value={notes} onChange={(e) => set({ notes: e.target.value })} maxLength={300} placeholder="with clips and stands" />
        <small>Printed after what it holds.</small>
      </label>
      <Refusal error={error} />
      <div className="actions">
        <button type={nested ? 'button' : 'submit'} className="primary" onClick={nested ? save : undefined}>
          {was ? 'Save package' : 'Add package'}
        </button>
        <button type="button" className="link quiet" onClick={() => onDone()}>
          Cancel
        </button>
        {was && (
          <button type="button" className="link danger" onClick={remove}>
            Remove package
          </button>
        )}
      </div>
    </Form>
  )
}
