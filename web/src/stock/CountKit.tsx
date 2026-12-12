import { MAX_QTY, RETIRED_LABELS, type AssetView, type CountDraft, type CountItem, type View, shownName } from '@sh/shared'
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { ShowAll } from '../Fold.tsx'
import { numberLabel, ProductChoices } from './common.tsx'
import { CountLabels } from './Labels.tsx'
import { jobName, keptWords } from './countWords.ts'

/**
 * The kit in a count (ADR 0030): items by product with their numbers, and
 * counted kit, a number per product.
 */

/** Past this many numbers in a list, each product folds to its line, "Robe BMFL Spot · 16 to find", opening to its numbers. */
export const NUMBERS_FOLD_PAST = 40

/**
 * Items by product, each number a link to its page, as on a place's page: how many in each product's name, and its first
 * twenty numbers until Show all, as the catalogue does (audit, 20 October 2026, finding 43). A long list, a full bay of
 * dozens of products, folds each product to its line, so the list is the products to look through rather than every
 * number (audit, 5 November 2026, finding 38).
 */
export function Numbers({ title, items, view, each }: { title?: string; items: readonly CountItem[]; view: View; each: string }) {
  const w = view.warehouse
  const groups = new Map<string, AssetView[]>()
  for (const i of items) {
    const a = w.assets.get(i.assetId)
    if (a) groups.set(a.modelId, [...(groups.get(a.modelId) ?? []), a])
  }
  const fold = items.length > NUMBERS_FOLD_PAST
  return (
    <div className="group">
      {title && <h3 className="group">{title}</h3>}
      {[...groups.values()].map((list) => (
        <NumberGroup key={list[0]!.modelId} items={list} fold={fold} name={shownName(list[0]!.model) ?? 'A product since removed'} said={`· ${list.length.toLocaleString('en-IE')} ${each}`} />
      ))}
    </div>
  )
}

/** One product's numbers: its name and how many, then the numbers, each a link; folded to that line when the list is long. */
export function NumberGroup({ items, fold, name, href, said, className }: { items: readonly AssetView[]; fold: boolean; name: string; href?: string; said: string; className?: string }) {
  const numbers = (
    <ShowAll items={items} limit={20} what="numbers">
      {(shown) => (
        <ul className="numbers">
          {shown.map((a) => (
            <li key={a.id}>
              <a href={`#stock/item/${a.id}`} className={a.pending ? 'is-pending' : undefined}>
                {numberLabel(a)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </ShowAll>
  )
  if (fold)
    return (
      <details className="number-fold">
        <summary>
          {name} <small>{said}</small>
        </summary>
        {href && (
          <p className="group-name">
            <a href={href}>Open {name}</a>
          </p>
        )}
        {numbers}
      </details>
    )
  return (
    <div className={className}>
      <p className="group-name">
        {href ? <a href={href}>{name}</a> : name} <small>{said}</small>
      </p>
      {numbers}
    </div>
  )
}

/** What a count said of an item scanned that wasn't as recorded, in words. */
export function itemWords(view: View, i: CountItem): string {
  const w = view.warehouse
  const a = w.assets.get(i.assetId)
  switch (i.said) {
    case 'elsewhere':
    case 'in-case':
      return `Found here, ${keptWords(i, w)}.`
    case 'out':
      return `Recorded as out with ${jobName(view, i.projectId)}.`
    case 'missing':
      return 'Reported missing.'
    case 'retired':
      return a?.retiredReason === 'mistake' ? 'Added by mistake.' : `Marked as ${a?.retiredReason ? RETIRED_LABELS[a.retiredReason].toLowerCase() : 'retired'}.`
    default:
      return ''
  }
}

/**
 * Counted kit: a number per product, without the record beside it (a blind
 * count, as the research says: a counter shown 120 tends to find 120). One
 * left blank isn't counted; 0 is none there. A product that's there but
 * wasn't expected is added by name.
 */
export function CountedKit({
  view,
  d,
  products,
  onChange,
  onAdd,
}: {
  view: View
  d: CountDraft
  products: string[]
  onChange: (counted: Record<string, number>) => void
  onAdd: (modelId: string) => void
}) {
  const w = view.warehouse
  const [adding, setAdding] = useState('')
  // What's typed here; a number typed in another tab shows from the count itself.
  const [typed, setTyped] = useState<Record<string, string>>({})
  const added = useRef<string>('')
  const { error, refuse } = useAct()
  const model = (id: string) => w.models.find((m) => m.id === id)
  // Labelled items of each product kept here: scanned above, so never counted in its number (ADR 0175).
  const labelledHere = new Map<string, number>()
  for (const a of w.assets.values())
    if (a.status === 'active' && (d.placeId ? a.placeId === d.placeId : a.caseId === d.caseId)) labelledHere.set(a.modelId, (labelledHere.get(a.modelId) ?? 0) + 1)
  useEffect(() => {
    if (!added.current) return
    document.getElementById(`count-${added.current}`)?.focus()
    added.current = ''
  }, [products.length])
  /**
   * What's typed while it still says what the count holds; once the count changes under it (a label put on takes one off
   * those without a label, ADR 0175, or another tab), the count's number.
   */
  const shown = (modelId: string) => {
    const text = typed[modelId]
    const n = text === undefined ? undefined : text.trim() === '' || !Number.isInteger(Number(text)) ? undefined : Number(text)
    return text !== undefined && n === d.counted[modelId] ? text : String(d.counted[modelId] ?? '')
  }
  const blank = products.filter((id) => d.counted[id] === undefined && (typed[id] ?? '').trim() === '')
  const set = (modelId: string, text: string) => {
    setTyped({ ...typed, [modelId]: text })
    const n = Number(text)
    const counted = { ...d.counted }
    if (text.trim() === '' || !Number.isInteger(n) || n < 0 || n > MAX_QTY) delete counted[modelId]
    else counted[modelId] = n
    onChange(counted)
  }
  const add = (e: FormEvent) => {
    e.preventDefault()
    const m = w.models.find((x) => x.name.trim().toLowerCase() === adding.trim().toLowerCase())
    if (!m) return refuse(`No product is called ${adding.trim()}. Add it on the Stock page first.`)
    if (products.includes(m.id)) return refuse(`${m.name} is on the count already.`)
    refuse('')
    added.current = m.id
    onAdd(m.id)
    setAdding('')
  }
  return (
    <section className="card counted-kit" aria-label="Counted kit">
      <h2>Counted kit</h2>
      <p className="hint">
        Type how many you count of each, without looking at the record: they're compared when you finish. Leave one blank if you didn't count it. For
        numbered kit, count only those without a label: the labelled ones are scanned. Their labels print from here, as many as you count.
      </p>
      {products.length === 0 && <Empty>Nothing counted is recorded here. Add a product below if there is some.</Empty>}
      {products.map((id) => {
        const m = model(id)
        const numbered = m?.tracking === 'serialised'
        const labelled = labelledHere.get(id) ?? 0
        return (
          <Fragment key={id}>
          <label className="count-field">
            <span>
              <b>{m?.name ?? 'A product since removed'}</b>
              {/* Only those without a label: a counter typing every one on the shelf would count the labelled ones twice (ADR 0175). */}
              {numbered && <small>{labelled ? `Without a label only: the ${labelled.toLocaleString('en-IE')} labelled here are scanned instead` : 'Without a label only'}</small>}
            </span>
            <input
              id={`count-${id}`}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_QTY}
              value={shown(id)}
              onChange={(e) => set(id, e.target.value)}
              placeholder={numbered ? 'No label' : 'How many'}
            />
          </label>
          {/* Their labels, from the number just typed, without leaving the count (the labelling review, step 8). */}
          {m && numbered && <CountLabels m={m} view={view} need={d.counted[id] ?? 0} />}
          </Fragment>
        )
      })}
      <form className="add-product" onSubmit={add}>
        <label className="field">
          A product that's here but not on the list
          <input list="product-names" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="e.g. XLR 10 m" autoComplete="off" />
        </label>
        <button type="submit">Add</button>
      </form>
      <Refusal error={error} />
      {/* Emptying the place all the kit came in at, once each bay has taken its share (ADR 0176): 0 for every one left blank. */}
      {blank.length > 1 && (
        <button type="button" className="link" onClick={() => onChange({ ...d.counted, ...Object.fromEntries(blank.map((id) => [id, 0])) })}>
          None of the other {blank.length.toLocaleString('en-IE')} here
        </button>
      )}
      <ProductChoices w={w} />
    </section>
  )
}
