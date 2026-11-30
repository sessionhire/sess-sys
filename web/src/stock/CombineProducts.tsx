import { euroText, keptProductOf, mergeProductsRefusal, nameWithLength, plural, sameProducts, type ModelView, type SameProducts, type View, type WarehouseView } from '@sh/shared'
import { useMemo, useState, type ReactNode } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { Heading } from '../Icon.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { client } from '../sync.ts'
import { keptOf } from './common.tsx'

/**
 * Combining products that are the same thing (ADR 0231): a product typed in
 * twice is two products with half the stock, jobs and prices each. The
 * office picks which is kept and confirms; everything of the others becomes
 * its, and their names become names it also goes by, so a search, a scan of
 * an old code and Kit from the notes still find it. It can't be split again
 * in one go, so it's a press and a question, never a single tap. The Admin ›
 * Data card offers pairs that look alike; a product's page combines it with
 * any other.
 */

const productHref = (id: string) => `#stock/product/${encodeURIComponent(id)}`

/** What a product has that combining moves: how its two are told apart, and which is kept unless someone says otherwise. */
export interface ProductUses {
  items: number
  counted: number
  jobs: number
  quotes: number
  packages: number
  price: number | undefined
  faults: number
}

/** Each product's uses, read once from the view. */
export function useProductUses(view: View): (id: string) => ProductUses {
  return useMemo(() => {
    const items = new Map<string, number>()
    for (const a of view.warehouse.assets.values()) if (a.status === 'active') items.set(a.modelId, (items.get(a.modelId) ?? 0) + 1)
    const jobs = new Map<string, Set<string>>()
    for (const l of view.kit.lines) jobs.set(l.modelId, (jobs.get(l.modelId) ?? new Set()).add(l.projectId))
    const quotes = new Map<string, Set<string>>()
    for (const j of view.money.jobs)
      for (const q of view.money.quotesOf(j.job.id))
        for (const l of q.lines) {
          const id = l.modelId ?? l.screen?.panel
          if (id) quotes.set(id, (quotes.get(id) ?? new Set()).add(q.id))
        }
    const packages = new Map<string, number>()
    for (const p of view.money.packages) for (const i of p.items) packages.set(i.modelId, (packages.get(i.modelId) ?? 0) + 1)
    const faults = new Map<string, number>()
    for (const f of view.faults.all) faults.set(f.modelId, (faults.get(f.modelId) ?? 0) + 1)
    const counted = new Map(view.warehouse.models.map((m) => [m.id, m.countedTotal]))
    return (id: string) => ({
      items: items.get(id) ?? 0,
      counted: counted.get(id) ?? 0,
      jobs: jobs.get(id)?.size ?? 0,
      quotes: quotes.get(id)?.size ?? 0,
      packages: packages.get(id) ?? 0,
      price: view.money.productPrice(id),
      faults: faults.get(id) ?? 0,
    })
  }, [view])
}

/** How much a product is used, to pick which is kept: stock first, then the work it's on. */
export const usesWeight = (u: ProductUses) => u.items * 10 + u.counted + u.jobs * 5 + u.quotes * 5 + u.packages * 3 + (u.price !== undefined ? 2 : 0) + u.faults

/** One line under a product's name: what it has, so two of them can be told apart. */
export function usesLine(m: ModelView, u: ProductUses): string {
  const stock = m.dryHire
    ? 'dry hire'
    : [u.items ? plural(u.items, 'numbered item') : '', u.counted ? `${u.counted.toLocaleString('en-IE')} counted` : ''].filter(Boolean).join(', ') ||
      (m.tracking === 'serialised' ? 'no items yet' : 'none counted')
  return [
    stock,
    u.jobs ? `on ${plural(u.jobs, 'job')}` : '',
    u.quotes ? `on ${plural(u.quotes, 'quote')}` : '',
    u.packages ? `in ${plural(u.packages, 'package')}` : '',
    u.price !== undefined ? `${euroText(u.price)} a day` : '',
    u.faults ? plural(u.faults, 'fault') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Names as a sentence lists them. */
const listed = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** The button, the question before it, and the change: `into` is kept, `from` made part of it. */
export function CombineProductsButton({
  into,
  from,
  onDone,
  children,
}: {
  into: ModelView | undefined
  from: readonly ModelView[]
  onDone: (said: string, keptId: string) => void
  /** More buttons beside it, such as Not the same or Not now. */
  children?: ReactNode
}) {
  const [asking, setAsking] = useState(false)
  const { run, error, refuse } = useAct()
  const names = from.map((m) => nameWithLength(m))
  const ask = () => {
    if (!into || !from.length) return refuse('Pick the product it is the same as first.')
    // The same test as the server's first one, so a question that can't end well isn't asked.
    const why = mergeProductsRefusal(into, from)
    if (why) return refuse(why)
    refuse('')
    setAsking(true)
  }
  const combine = () => {
    setAsking(false)
    if (!into) return
    void run(() => client.mutate('model.merge', { id: into.id, from: from.map((m) => m.id) })).then(
      (ok) => ok && onDone(`${listed(names)} ${from.length === 1 ? 'is' : 'are'} now part of ${nameWithLength(into)}.`, into.id)
    )
  }
  const kept = into ? nameWithLength(into) : ''
  return (
    <>
      <Refusal error={error} />
      {asking && into ? (
        <Confirm question={`Make ${listed(names)} part of ${kept}, as one product?`} yes="Combine them" no="Not now" loss onYes={combine} onNo={() => setAsking(false)}>
          <p>
            {from.length === 1 ? 'Its' : 'Their'} items, counts, kit on jobs, quotes, packages, faults, labels and rack layouts become {kept}'s. What's counted in the same place is
            added together, and numbered items keep their labels. {kept}'s details and price are kept, filled in from {from.length === 1 ? 'the other' : 'the others'} where it has none,
            and {listed(names)} {from.length === 1 ? 'becomes another name' : 'become other names'} it goes by, so searching for {from.length === 1 ? 'it' : 'them'} still finds it.
            Quotes already sent still read as they were sent. It can't be split again in one go.
          </p>
        </Confirm>
      ) : (
        <div className="actions">
          <button type="button" className="primary" onClick={ask} disabled={!into || !from.length}>
            Combine them
          </button>
          {children}
        </div>
      )}
    </>
  )
}

/** Which of two is kept, as a pick of one; the one most used starts picked, by the Default Effect. */
function KeepChoice({ products, keep, setKeep, uses, name }: { products: readonly ModelView[]; keep: string; setKeep: (id: string) => void; uses: (id: string) => ProductUses; name: string }) {
  return (
    <div className="keep-choice" role="radiogroup" aria-label="Keep the name and details of">
      <p>Keep the name and details of</p>
      {products.map((m) => (
        <label key={m.id} className="tick">
          <input type="radio" name={name} checked={keep === m.id} onChange={() => setKeep(m.id)} />
          <span>
            <b>{nameWithLength(m)}</b>
            <small>{usesLine(m, uses(m.id))}</small>
          </span>
        </label>
      ))}
    </div>
  )
}

/** On Admin › Data: products that look like one typed in twice, a pair at a time, each combined or said not to be the same. */
export function SameProductsCard({ view }: { view: View }) {
  const w = view.warehouse
  const pairs = useMemo(() => sameProducts(w.models), [w.models])
  const uses = useProductUses(view)
  const [done, setDone] = useState<readonly { key: string; said: string; id: string }[]>([])
  const [more, setMore] = useState(false)
  const said = done.filter((d) => !pairs.some((p) => p.key === d.key))
  const shown = more ? pairs : pairs.slice(0, 10)
  return (
    <section className="card combine" aria-labelledby="same-products-title">
      <Heading icon="duplicate" id="same-products-title">
        Products that might be the same
      </Heading>
      <p className="hint">
        A product typed in twice has half its stock, jobs and prices on each. These pairs have names with the same model numbers and words, and the same length. Combine the ones
        that are one product, or say they aren't the same and they won't be offered again. To combine any two, open a product and press Combine with….
      </p>
      {!pairs.length && !said.length && <p className="empty">No two products look alike.</p>}
      <ul className="found">
        {said.map((d) => (
          <li key={d.key}>
            <p className="added" role="status">
              {d.said} <a href={productHref(d.id)}>Open it</a>
            </p>
          </li>
        ))}
        {shown.map((p) => (
          <SamePair key={p.key} pair={p} uses={uses} onDone={(d) => setDone((was) => [...was, { key: p.key, ...d }])} />
        ))}
      </ul>
      {pairs.length > shown.length && (
        <div className="actions">
          <button type="button" className="link" onClick={() => setMore(true)}>
            Show all {pairs.length}
          </button>
        </div>
      )}
    </section>
  )
}

function SamePair({ pair, uses, onDone }: { pair: SameProducts<ModelView>; uses: (id: string) => ProductUses; onDone: (d: { said: string; id: string }) => void }) {
  const [keep, setKeep] = useState(() => keptProductOf(pair.products, (m) => usesWeight(uses(m.id))).id)
  const { run, error } = useAct()
  const into = pair.products.find((m) => m.id === keep)
  const from = pair.products.filter((m) => m.id !== keep)
  const notSame = () => void run(() => client.mutate('model.notSame', { id: pair.products[0].id, other: pair.products[1].id }))
  return (
    <li className="pair">
      <p>{pair.sure ? 'The same name, written differently.' : 'One name says all the other does, and more.'}</p>
      <KeepChoice products={pair.products} keep={keep} setKeep={setKeep} uses={uses} name={`keep-${pair.key}`} />
      <Refusal error={error} />
      <CombineProductsButton into={into} from={from} onDone={(said, id) => onDone({ said, id })}>
        <button type="button" className="link" onClick={notSame}>
          Not the same
        </button>
      </CombineProductsButton>
      <p>
        Open <a href={productHref(pair.products[0].id)}>{nameWithLength(pair.products[0])}</a> or <a href={productHref(pair.products[1].id)}>{nameWithLength(pair.products[1])}</a>
      </p>
    </li>
  )
}

/** On a product's page: combine it with any other product, picked by name, keeping whichever is chosen. */
export function CombineWith({ m, view, onClose }: { m: ModelView; view: View; onClose: () => void }) {
  const w = view.warehouse
  const uses = useProductUses(view)
  const [otherId, setOtherId] = useState('')
  const other = w.models.find((x) => x.id === otherId)
  const [keep, setKeep] = useState(m.id)
  const products = other ? [m, other] : [m]
  const into = products.find((x) => x.id === keep) ?? m
  const from = products.filter((x) => x.id !== into.id)
  const offered = useMemo(() => w.models.filter((x) => x.id !== m.id), [w.models, m.id])
  return (
    <div className="combine" aria-label={`Combine ${nameWithLength(m)} with another product`}>
      <ProductPicker
        label="The same product as"
        products={offered}
        value={otherId}
        shownAs={other ? nameWithLength(other) : ''}
        onPick={(id) => {
          setOtherId(id)
          // The one most used is kept unless someone says otherwise.
          const picked = w.models.find((x) => x.id === id)
          if (picked) setKeep(keptProductOf([m, picked], (x) => usesWeight(uses(x.id))).id)
        }}
        hint="Type its name, or another name it goes by."
        autoFocus
      />
      {other && <KeepChoice products={products} keep={keep} setKeep={setKeep} uses={uses} name={`keep-${m.id}`} />}
      <CombineProductsButton
        into={other ? into : undefined}
        from={other ? from : []}
        onDone={(_, id) => {
          onClose()
          if (id !== m.id) location.hash = productHref(id)
        }}
      >
        <button type="button" className="link" onClick={onClose}>
          Not now
        </button>
      </CombineProductsButton>
    </div>
  )
}

/** On the page of a product made part of another: which it is now, and the way there. */
export function MergedNote({ m, w }: { m: ModelView; w: WarehouseView }) {
  const kept = w.models.find((x) => x.id === keptOf(m, w))
  return kept ? (
    <>
      {nameWithLength(m)} is now part of <a href={productHref(kept.id)}>{nameWithLength(kept)}</a>, with everything it had.
    </>
  ) : (
    <>{nameWithLength(m)} was made part of another product, with everything it had.</>
  )
}
