import { colourIn, colourKey, colourTidies, coloursToOffer, nameWithLength, nameWithoutColour, plural, productNameKey, tidyColour, MOST_COLOUR_LETTERS, type ColourTidy, type ModelView, type View } from '@sh/shared'
import { useId, useMemo, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Heading } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { useAccess } from '../role.ts'
import { STOCK, type Step } from '../Up.tsx'
import { client } from '../sync.ts'

/**
 * A product's own colour (Colly, 7 December 2026; ADR 0247): black drape and
 * white drape are a product each, as a 5 m and a 10 m XLR are, and the colour
 * has its own field, shown after the name everywhere, rather than being typed
 * into the name. A colour the name already holds is offered over to the field
 * with one press, as a length is (ADR 0202).
 */

/** The colours the Colour fields offer, in use first: one list on the page, named by this id. */
export const COLOUR_LIST = 'colour-names'

export function ColourList({ models }: { models: readonly ModelView[] }) {
  const offered = useMemo(() => coloursToOffer(models), [models])
  return (
    <datalist id={COLOUR_LIST}>
      {offered.map((c) => (
        <option key={c} value={c} />
      ))}
    </datalist>
  )
}

/**
 * The Colour field for a product's form, with the colour the name holds
 * offered over to it: "Move Black to Colour" takes it out of the name and
 * puts it here.
 */
export function ColourField({ name, colour, models, onChange }: { name: string; colour: string; models: readonly ModelView[]; onChange: (next: { name: string; colour: string }) => void }) {
  const id = useId()
  const named = colourIn(name)
  const left = nameWithoutColour(name)
  const movable = named !== null && left !== name.trim() && (!colour.trim() || colourKey(colour) === colourKey(named.colour))
  return (
    <label className="colour-field">
      Colour <span className="optional">(optional)</span>
      <input list={COLOUR_LIST} value={colour} maxLength={MOST_COLOUR_LETTERS} onChange={(e) => onChange({ name, colour: e.target.value })} placeholder="e.g. Black" autoComplete="off" aria-label="Colour" aria-describedby={`${id}-hint`} />
      <ColourList models={models} />
      {movable ? (
        <small id={`${id}-hint`}>
          The name says {named.colour.toLowerCase()}.{' '}
          <button type="button" className="link" onClick={() => onChange({ name: left, colour: named.colour })}>
            Move {named.colour} to Colour
          </button>
        </small>
      ) : (
        <small id={`${id}-hint`}>Where it comes in more than one. It's shown after the name.</small>
      )}
    </label>
  )
}

/**
 * A product's colour on its page (ADR 0247): what it is, and when the name
 * still holds it, one press to move it out of the name. Nothing is shown for
 * a product with neither: Change details gives it one.
 */
export function ColourFact({ m, models, mayChange }: { m: ModelView; models: readonly ModelView[]; mayChange: boolean }) {
  const { run, error, refuse } = useAct()
  const named = colourIn(m.name)
  const left = nameWithoutColour(m.name)
  const movable = named !== null && left !== m.name.trim() && (!m.colour || colourKey(m.colour) === colourKey(named.colour))
  if (!m.colour && !movable) return null
  const move = () => {
    const next = { name: left, lengthM: m.lengthM, colour: named!.colour }
    const clash = models.find((x) => x.id !== m.id && productNameKey(x) === productNameKey(next))
    if (clash) return refuse(`There's already a product called ${nameWithLength(clash)}.`)
    void run(() => client.mutate('model.update', { id: m.id, name: left, colour: named!.colour }))
  }
  return (
    <div className="colour-fact">
      <dt>Colour</dt>
      <dd>
        {m.colour ? <b>{m.colour}</b> : 'Not given'}
        {mayChange && movable && (
          <>
            {' · '}
            <button type="button" className="link" onClick={move}>
              Move {named!.colour} out of the name
            </button>
          </>
        )}
        <Refusal error={error} />
      </dd>
    </div>
  )
}

/** What the Colour field says, tidied, or why it can't be saved. */
export function colourFrom(typed: string): { colour: string | null; reason?: undefined } | { reason: string } {
  const colour = tidyColour(typed)
  if (colour && colour.length > MOST_COLOUR_LETTERS) return { reason: `A colour can be up to ${MOST_COLOUR_LETTERS} letters.` }
  return { colour }
}

/** Stock › Colours in names (#stock/colours): the one-off tidy. */
export const COLOURS: Step = { href: '#stock/colours', label: 'Colours in names' }

/**
 * Colours in names (ADR 0247): every product whose name holds a colour, with
 * what it would be with the colour moved to its own field, "Pipe & Drape
 * Black" to "Pipe & Drape" in black. It reads the same after; nothing changes
 * until a person picks which and presses Move. A colour in brackets, as in
 * "DI box (blue rubber housing)", is more likely a description, so it isn't
 * picked to start with; one whose Colour already says something else is
 * shown but can't be picked.
 */
export function ColourTidyScreen({ view }: { view: View }) {
  const w = view.warehouse
  const mayChange = useAccess().can('stock')
  const all = useMemo(() => colourTidies(w.models), [w.models])
  const movable = (t: ColourTidy) => !t.differs
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(all.filter((t) => movable(t) && !t.bracketed).map((t) => t.id)))
  const [asking, setAsking] = useState(false)
  const [done, setDone] = useState('')
  const { run, error } = useAct()
  const chosen = all.filter((t) => picked.has(t.id) && movable(t))
  const toggle = (id: string) =>
    setPicked((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const move = (e?: FormEvent) => {
    e?.preventDefault()
    setAsking(false)
    const said = `Moved the colour out of ${plural(chosen.length, 'name')}. Each shows its colour after its name, as before.`
    // One change a product, as Change details would make it, so each is in its history.
    void run(async () => {
      for (const t of chosen) await client.mutate('model.update', { id: t.id, name: t.to, colour: t.colour })
    }).then((ok) => ok && setDone(said))
  }
  return (
    <div className="app warehouse colour-tidy">
      <Top view={view} title="Stock" up={{ steps: [STOCK], here: COLOURS.label }} />
      <section className="card">
        <header className="title">
          <h1>{COLOURS.label}</h1>
        </header>
        <p className="hint">
          A product's colour has its own field, shown after its name everywhere: on lists, pick lists, quotes and labels. These products still have it in their name. Moving it changes how the name is
          stored, not how it reads.
        </p>
        {all.length === 0 && !done && <Empty>No product has a colour in its name.</Empty>}
        {done && (
          <p className="added" role="status">
            {done}
          </p>
        )}
      </section>
      {all.length > 0 && (
        <section className="card" aria-label="Products with a colour in their name">
          <Heading icon="kit">With a colour in their name</Heading>
          <ul className="length-list">
            {all.map((t) => {
              const now = w.models.find((m) => m.id === t.id)
              const why = t.differs ? `Its Colour says ${now?.colour ?? ''}: sort it out on its page.` : ''
              return (
                <li key={t.id}>
                  <label className="tick">
                    <input type="checkbox" checked={picked.has(t.id) && movable(t)} disabled={!mayChange || !movable(t)} onChange={() => toggle(t.id)} />
                    <span>
                      <b>{nameWithLength(now ?? t)}</b>
                      <small>
                        {why ? (
                          <>
                            {why} <a href={`#stock/product/${encodeURIComponent(t.id)}`}>Open it</a>
                          </>
                        ) : (
                          `Becomes ${t.to}, in ${t.colour.toLowerCase()}${t.bracketed ? '. The colour is in brackets, so it may be a description' : ''}`
                        )}
                      </small>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {mayChange && all.length > 0 && (
        <section className="card" aria-label="Move the colours">
          <Refusal error={error} />
          {asking ? (
            <Confirm question={`Move the colour out of ${plural(chosen.length, 'name')}?`} yes="Move them" no="Not now" onYes={move} onNo={() => setAsking(false)}>
              <p>Each can be changed back with Change details on its page.</p>
            </Confirm>
          ) : (
            <div className="actions">
              <button type="button" className="primary" disabled={chosen.length === 0} onClick={() => setAsking(true)}>
                {chosen.length === 0 ? 'Pick some to move' : `Move ${plural(chosen.length, 'colour')}`}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
