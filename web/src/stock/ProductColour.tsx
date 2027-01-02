import {
  colourFromName,
  colourIn,
  colourKey,
  colourTidies,
  coloursToOffer,
  nameWithLength,
  nameWithoutColour,
  newId,
  otherColours,
  plural,
  productNameKey,
  tidyColour,
  MOST_COLOUR_LETTERS,
  type ColourTidy,
  type ModelView,
  type View,
} from '@sh/shared'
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
export function ColourField({
  name,
  colour,
  models,
  onChange,
}: {
  name: string
  colour: string
  models: readonly ModelView[]
  onChange: (next: { name: string; colour: string }) => void
}) {
  const id = useId()
  const named = colourIn(name)
  const left = nameWithoutColour(name)
  const movable = named !== null && left !== name.trim() && (!colour.trim() || colourKey(colour) === colourKey(named.colour))
  return (
    <label className="colour-field">
      Colour <span className="optional">(optional)</span>
      <input
        list={COLOUR_LIST}
        value={colour}
        maxLength={MOST_COLOUR_LETTERS}
        onChange={(e) => onChange({ name, colour: e.target.value })}
        placeholder="e.g. Black"
        autoComplete="off"
        aria-label="Colour"
        aria-describedby={`${id}-hint`}
      />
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
  const others = otherColours(m, models)
  if (!m.colour && !movable && !others.length) return null
  const move = () => {
    const next = { name: left, lengthM: m.lengthM, colour: named!.colour }
    const clash = models.find((x) => x.id !== m.id && productNameKey(x) === productNameKey(next))
    if (clash) return refuse(`There's already a product called ${nameWithLength(clash)}.`)
    void run(() => client.mutate('model.update', { id: m.id, name: left, colour: named!.colour }))
  }
  return (
    <>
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
      {others.length > 0 && (
        <div>
          <dt>Also in</dt>
          <dd className="also-in">
            {others.map((x, i) => (
              <span key={x.id}>
                {i > 0 && ', '}
                <a href={`#stock/product/${encodeURIComponent(x.id)}`}>{x.colour || colourFromName(x.name) || 'no colour given'}</a>{' '}
                <small>({x.total.toLocaleString('en-IE')} in all)</small>
              </span>
            ))}
          </dd>
        </div>
      )}
    </>
  )
}

/**
 * Another colour of this product (ADR 0247, step 2): a new product of the same name, length and everything else, in the
 * colour typed, with nothing counted or labelled yet. Its price a day comes too where the person may price, and its
 * accessories. A product with no colour of its own is asked for one first, so the two read apart.
 */
export function AnotherColour({ m, view, onClose }: { m: ModelView; view: View; onClose: () => void }) {
  const w = view.warehouse
  const id = useId()
  const money = useAccess().can('money')
  const fromName = colourFromName(m.name)
  const [own, setOwn] = useState(m.colour ?? fromName ?? '')
  const [colour, setColour] = useState('')
  const { run, error, refuse } = useAct()
  const make = (e: FormEvent) => {
    e.preventDefault()
    const mine = colourFrom(own)
    const theirs = colourFrom(colour)
    if (mine.reason !== undefined) return refuse(mine.reason)
    if (theirs.reason !== undefined) return refuse(theirs.reason)
    if (!theirs.colour) return refuse('Say which colour the new one is.')
    if (!m.colour && !mine.colour) return refuse(`Say what colour this ${m.name} is too, so the two read apart.`)
    if (colourKey(theirs.colour) === colourKey(mine.colour)) return refuse(`This one is ${theirs.colour.toLowerCase()} already.`)
    // This one's colour: given here when it had none, taken out of its name when the name says it.
    const name = nameWithoutColour(m.name, mine.colour)
    const made = { name, lengthM: m.lengthM, colour: theirs.colour }
    const clash = w.models.find((x) => productNameKey(x) === productNameKey(made))
    if (clash) return refuse(`There's already a product called ${nameWithLength(clash)}.`)
    const newOne = newId()
    const price = money ? view.money.productPrice(m.id) : null
    void run(async () => {
      if (!m.colour && mine.colour) await client.mutate('model.update', { id: m.id, name, colour: mine.colour })
      await client.mutate('model.create', {
        id: newOne,
        name,
        colour: theirs.colour,
        department: m.department,
        category: m.category,
        tracking: m.tracking,
        isCase: m.isCase,
        valueCents: m.valueCents,
        notes: m.notes,
        patMonths: m.patMonths,
        liftingMonths: m.liftingMonths,
        functionMonths: m.functionMonths,
        functionAfterJob: m.functionAfterJob,
        isRack: false,
        code: '',
        units: m.units,
        depthMm: m.depthMm,
        weightKg: m.weightKg,
        powerW: m.powerW,
        dryHire: m.dryHire,
        supplier: m.supplier,
        hireDayCents: m.hireDayCents,
        rackMount: m.rackMount,
        rackWidth: m.rackWidth,
        caseWidthMm: m.caseWidthMm,
        caseHeightMm: m.caseHeightMm,
        caseDepthMm: m.caseDepthMm,
        castors: m.castors,
        powerLimitA: m.powerLimitA,
        rackPart: m.rackPart,
        lengthM: m.lengthM,
        ...(m.panel ? { panel: m.panel } : {}),
      })
      if (m.accessories?.length) await client.mutate('model.update', { id: newOne, accessories: m.accessories })
      if (price !== null && price !== undefined) await client.mutate('price.product', { modelId: newOne, dayCents: price })
    }).then((ok) => {
      if (ok) location.hash = m.dryHire ? `#stock/product/${newOne}` : `#stock/product/${newOne}/items`
    })
  }
  return (
    <form className="grid-form another-colour" onSubmit={make} aria-label="Another colour of it">
      <p className="hint wide">
        A new product of the same name and details in another colour, with its own counts and items. Its stock code, photos and other names stay with this one.
      </p>
      {!m.colour && (
        <label>
          This one's colour
          <input
            list={COLOUR_LIST}
            value={own}
            maxLength={MOST_COLOUR_LETTERS}
            onChange={(e) => setOwn(e.target.value)}
            placeholder="e.g. Black"
            autoComplete="off"
            aria-label="This one's colour"
          />
        </label>
      )}
      <label>
        The new one's colour
        <input
          list={COLOUR_LIST}
          value={colour}
          maxLength={MOST_COLOUR_LETTERS}
          onChange={(e) => setColour(e.target.value)}
          placeholder="e.g. White"
          autoComplete="off"
          aria-label="The new one's colour"
          autoFocus
          id={id}
        />
      </label>
      <ColourList models={w.models} />
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Make it
        </button>
        <button type="button" className="link" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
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
 * Black" to "Pipe & Drape" in black. Each line says how it would read; nothing
 * changes until a person picks which and presses Move. A colour in brackets, as
 * in "DI box (blue rubber housing)", is more likely a description, and one
 * between two capitalised name words may be the thing's name, so neither is
 * picked to start with; one whose Colour already says something else is
 * shown but can't be picked. A colour word inside a maker's or a range's name
 * ("Clear-Com", "ROE Black Pearl") isn't offered at all (colourIn).
 */
export function ColourTidyScreen({ view }: { view: View }) {
  const w = view.warehouse
  const mayChange = useAccess().can('stock')
  const all = useMemo(() => colourTidies(w.models), [w.models])
  const movable = (t: ColourTidy) => !t.differs
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(all.filter((t) => movable(t) && !t.bracketed && !t.named).map((t) => t.id)))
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
    const said = `Moved the colour out of ${plural(chosen.length, 'name')}. Each says its colour after its name now.`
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
          A product's colour has its own field, shown after its name everywhere: on lists, pick lists, quotes and labels. These products still have it in their
          name. Moving it takes the word out of the name and says it after the name instead. Each line shows how it would read: leave any unticked where the
          word is part of what the thing is called.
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
                          `Becomes ${t.to}, in ${t.colour.toLowerCase()}${
                            t.bracketed
                              ? '. The colour is in brackets, so it may be a description'
                              : t.named
                                ? `. ${t.colour} may be part of its name, so it isn't ticked to start with`
                                : ''
                          }`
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
            <Confirm
              question={`Move the colour out of ${plural(chosen.length, 'name')}?`}
              yes="Move them"
              no="Not now"
              onYes={move}
              onNo={() => setAsking(false)}
            >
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
