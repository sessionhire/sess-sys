import { accessoriesOf, plural, shownName, type AccessoryIdea, type View } from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Heading } from '../Icon.tsx'
import { getJson, postJson, useAsked } from '../jobs/rms.ts'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'

/**
 * Accessories the past quotes in Current RMS suggest (ADR 0245, step 3): which product went out under which, on how
 * many quotes. Each is the office's to add to the product's list or to say isn't one; nothing is added on its own.
 * Asked of the server, whose copy of the quotes it is, so with no signal or nothing to suggest this says nothing.
 *
 * On a product's page it is that product's; on Stock › Packages it is every product's, a group each.
 */

const pairKey = (i: { of: string; modelId: string }) => `${i.of}\n${i.modelId}`

function useIdeas(view: View) {
  const may = useAccess().can('stock')
  const asked = useAsked<{ ideas: AccessoryIdea[] }>(may, 'accessory-ideas', () => getJson('/api/rms/accessories'))
  // Dropped here since it was asked, and the last one, to bring back.
  const [dropped, setDropped] = useState<readonly string[]>([])
  const [last, setLast] = useState<{ idea: AccessoryIdea; did: 'added' | 'dropped' }>()
  const { run, error } = useAct()
  const models = view.warehouse.models
  const model = (id: string) => models.find((m) => m.id === id)
  // What was asked, less what has changed here since: one added is on its product's list now, on every device.
  const ideas =
    may && asked.state === 'ready'
      ? asked.data.ideas.filter((i) => !dropped.includes(pairKey(i)) && model(i.of) && model(i.modelId) && !model(i.of)?.accessories?.some((a) => a.modelId === i.modelId))
      : []
  const name = (id: string) => shownName(model(id)) ?? 'a product'
  const add = (idea: AccessoryIdea) => {
    const m = model(idea.of)
    if (!m) return
    const list = [...accessoriesOf(m, models).map((a) => ({ modelId: a.modelId, qty: a.qty, offered: a.offered, charged: a.charged })), { modelId: idea.modelId, qty: idea.qty, offered: idea.offered, charged: idea.charged }]
    void run(() => client.mutate('model.update', { id: m.id, accessories: list })).then((ok) => ok && setLast({ idea, did: 'added' }))
  }
  const drop = (idea: AccessoryIdea, to = true) =>
    void run(async () => {
      const l = await postJson<{ dropped: boolean }>('/api/rms/accessories/dropped', { of: idea.of, modelId: idea.modelId, dropped: to })
      if (l.state === 'offline') throw new Error('That needs signal: nothing was changed.')
      if (l.state === 'gone') throw new Error(l.error)
    }).then((ok) => {
      if (!ok) return
      setDropped((d) => (to ? [...d, pairKey(idea)] : d.filter((k) => k !== pairKey(idea))))
      setLast(to ? { idea, did: 'dropped' } : undefined)
    })
  return { ideas, name, add, drop, last, error }
}

type Ideas = ReturnType<typeof useIdeas>

function IdeaRows({ ideas, of, on }: { ideas: readonly AccessoryIdea[]; of: string; on: Ideas }) {
  return (
    <ul className="accessory-list accessory-ideas">
      {ideas.map((i) => {
        const name = on.name(i.modelId)
        return (
          <li key={i.modelId}>
            <span>
              <b>{i.qty.toLocaleString('en-IE')} ×</b> <a href={`#stock/product/${i.modelId}`}>{name}</a>
            </span>
            <small>
              With it on {i.quotes.toLocaleString('en-IE')} of its {plural(i.outOf, 'past quote')}. Would be {i.offered ? 'offered' : 'always coming'}, {i.charged ? 'charged at its own price' : 'included in its price'}.
            </small>
            <span className="actions">
              <button type="button" onClick={() => on.add(i)} aria-label={`Add ${name} as an accessory of ${of}`}>
                Add
              </button>
              <button type="button" className="link quiet" onClick={() => on.drop(i)} aria-label={`${name} is not an accessory of ${of}`}>
                Not an accessory
              </button>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** What was just done, said once it's done, and a dropped one brought back in a press. */
function Last({ on }: { on: Ideas }) {
  const l = on.last
  if (!l) return null
  return (
    <p className="added" role="status">
      {l.did === 'added' ? `Added: ${l.idea.qty.toLocaleString('en-IE')} × ${on.name(l.idea.modelId)} goes with ${on.name(l.idea.of)}.` : `${on.name(l.idea.modelId)} won't be suggested for ${on.name(l.idea.of)} again.`}{' '}
      {l.did === 'dropped' && (
        <button type="button" className="link" onClick={() => on.drop(l.idea, false)}>
          Undo
        </button>
      )}
    </p>
  )
}

/** On a product's Accessories card: what the past quotes suggest for it. */
export function ProductAccessoryIdeas({ view, modelId }: { view: View; modelId: string }) {
  const on = useIdeas(view)
  const mine = on.ideas.filter((i) => i.of === modelId)
  if (!mine.length && !on.last) return null
  return (
    <div className="accessory-ideas-block" role="group" aria-label="From past quotes">
      {mine.length > 0 && (
        <>
          <h3>From past quotes</h3>
          <p className="hint">What went out with it on quotes in Current RMS. Add the ones that are its accessories; change how many, or how each is charged, afterwards.</p>
          <IdeaRows ideas={mine} of={on.name(modelId)} on={on} />
        </>
      )}
      <Refusal error={on.error} />
      <Last on={on} />
    </div>
  )
}

/** On Stock › Packages: every product the past quotes suggest accessories for, a group each. */
export function AccessoryIdeasCard({ view }: { view: View }) {
  const on = useIdeas(view)
  const products = [...new Set(on.ideas.map((i) => i.of))]
  if (!products.length && !on.last) return null
  return (
    <section className="card accessory-ideas-card" aria-label="Accessories from past quotes">
      <Heading icon="kit">Accessories from past quotes</Heading>
      <p className="hint">
        {products.length > 0
          ? `What went out with ${plural(products.length, 'product')} on quotes in Current RMS, as a starter list. Add the ones that are accessories and they follow the product onto quotes and kit lists; say which aren't and they aren't suggested again. Each can be changed on its product's page afterwards.`
          : 'Nothing more to suggest from the quotes in Current RMS.'}
      </p>
      <Refusal error={on.error} />
      <Last on={on} />
      {products.map((id) => (
        <div key={id} className="accessory-ideas-of" role="group" aria-label={on.name(id)}>
          <h3>
            <a href={`#stock/product/${id}/details`}>{on.name(id)}</a>
          </h3>
          <IdeaRows ideas={on.ideas.filter((i) => i.of === id)} of={on.name(id)} on={on} />
        </div>
      ))}
    </section>
  )
}
