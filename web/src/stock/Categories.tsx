import { CATEGORY_SORTS, categoryFilters, categoryKey, categoryRows, departmentWords, listed, plural, renamed, type CategoryRow, type View } from '@sh/shared'
import { useMemo, useState, type FormEvent } from 'react'
import { act, Refusal, useAct } from '../act.tsx'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { Top } from '../jobs/common.tsx'
import { chooseFilter, ListTools, useListChoices } from '../ListTools.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { StockViews } from '../Views.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * Stock › Categories (#stock/categories, ADR 0265): every category the
 * products are in, with how many products each holds and in which
 * departments, and, for whoever runs the stock, Rename, which puts every
 * product in it in the new name at once: a typo put right everywhere, or,
 * named as another category, the two made one. A category written more
 * than one way ("Microphones" and "microphones") is one row that says so.
 * Undo, on the pop-up that follows, puts each product back as it was.
 * Combine picks several categories and makes them one, under the name
 * chosen, with the same Undo.
 */
export function CategoriesScreen({ view }: { view: View }) {
  const models = view.warehouse.models
  const mayRename = useAccess().can('stock')
  const all = useMemo(() => categoryRows(models), [models])
  const none = models.filter((m) => !m.mistake && !categoryKey(m.category)).length
  const filters = useMemo(() => categoryFilters(all), [all])
  const [choices, setChoices] = useListChoices('categories')
  const [find, setFind] = useState('')
  const [open, setOpen] = useState('')
  // Combining: on once Combine is pressed, with the categories ticked, in the order they were ticked.
  const [combining, setCombining] = useState(false)
  const [picked, setPicked] = useState<readonly string[]>([])
  const pick = (key: string, on: boolean) => setPicked((now) => (on ? [...now.filter((k) => k !== key), key] : now.filter((k) => k !== key)))
  const stopCombining = () => {
    setCombining(false)
    setPicked([])
  }
  const words = wordsOf(find)
  const searched = words.length ? all.filter((r) => words.every((w) => plain(r.spellings.map((s) => s.name).join(' ')).includes(w))) : all
  const shown = listed(searched, filters, CATEGORY_SORTS, choices)
  return (
    <div className="app warehouse categories">
      <Top
        view={view}
        title="Stock"
        heading="Categories"
        views={<StockViews view={view} current="categories" />}
        lead={
          all.length > 0 && (
            <SearchField
              className="search"
              type="search"
              placeholder="Find a category"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Find a category"
            />
          )
        }
      />
      <section className="card plain" aria-label="Every category">
        {all.length === 0 ? (
          <Empty>No product has a category yet. Give one a category on its page, and it's listed here.</Empty>
        ) : (
          <>
            <ListTools
              name="categories"
              items={searched}
              filters={filters}
              sorts={CATEGORY_SORTS}
              choices={choices}
              onChange={setChoices}
              shown={shown.length}
              what="categories"
            />
            {mayRename && all.length > 1 && !combining && (
              <p className="combine-start">
                <button
                  type="button"
                  onClick={() => {
                    setOpen('')
                    setCombining(true)
                  }}
                >
                  Combine categories
                </button>
              </p>
            )}
            {combining && <Combine view={view} all={all} picked={picked} onPick={pick} onDone={stopCombining} />}
            {shown.length === 0 && <p className="empty">No category matches.</p>}
            <ul className="job-list">
              {shown.map((r) => (
                <li key={r.key}>
                  <CategoryLine
                    row={r}
                    mayRename={mayRename && !combining}
                    open={open === r.key}
                    onOpen={(on) => setOpen(on ? r.key : '')}
                    picking={combining ? { on: picked.includes(r.key), set: (on) => pick(r.key, on) } : undefined}
                  />
                  {open === r.key && <Rename view={view} row={r} all={all} onDone={() => setOpen('')} />}
                </li>
              ))}
            </ul>
            {none > 0 && <p className="hint">{plural(none, 'product has', 'products have')} no category yet. Give each one on its page.</p>}
          </>
        )}
      </section>
    </div>
  )
}

/** "Pipe & Drape" · 9 products · Staging, and Rename at its side. Its name opens the catalogue on its products. */
function CategoryLine({
  row,
  mayRename,
  open,
  onOpen,
  picking,
}: {
  row: CategoryRow
  mayRename: boolean
  open: boolean
  onOpen: (on: boolean) => void
  /** While categories are being combined: whether this one is ticked. Its name is then the tick's label, not a link. */
  picking?: { on: boolean; set: (on: boolean) => void }
}) {
  const ways = row.spellings.length > 1 ? `Written ${row.spellings.length} ways: ${row.spellings.map((s) => s.name).join(', ')}` : undefined
  if (picking)
    return (
      <label className={`job-row category-row picking${picking.on ? ' picked' : ''}`}>
        <input type="checkbox" checked={picking.on} onChange={(e) => picking.set(e.target.checked)} />
        <span>
          <b>{row.name}</b>
          <p>{[plural(row.count, 'product'), departmentWords(row.departments)].join(' · ')}</p>
          {ways && <p className="ways">{ways}</p>}
        </span>
      </label>
    )
  return (
    <div className="job-row category-row">
      <a href="#stock" onClick={() => chooseFilter('products', 'category', row.key)}>
        <b>{row.name}</b>
        <p>{[plural(row.count, 'product'), departmentWords(row.departments)].join(' · ')}</p>
        {ways && <p className="ways">{ways}</p>}
      </a>
      {mayRename && !open && (
        <div className="side">
          <button type="button" className="link" onClick={() => onOpen(true)} aria-label={`Rename ${row.name}`}>
            Rename
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The new name, and what it will do before it's done: a new name renames, the name of another category makes the two one,
 * and the same words written another way puts every product in it the same way.
 */
function Rename({ view, row, all, onDone }: { view: View; row: CategoryRow; all: readonly CategoryRow[]; onDone: () => void }) {
  const [to, setTo] = useState(row.name)
  const { run, error, refuse } = useAct()
  const name = to.trim()
  const into = all.find((r) => r.key === categoryKey(name) && r.key !== row.key)
  const same = name === row.name && row.spellings.length === 1
  const said = !name
    ? undefined
    : into
      ? `Puts its ${plural(row.count, 'product')} in ${into.name}, with the ${into.count} there: they become one category.`
      : same
        ? undefined
        : categoryKey(name) === row.key
          ? `Writes it as ${name} on all ${plural(row.count, 'product')}.`
          : `Renames it on ${row.count === 1 ? 'its product' : `all ${plural(row.count, 'product')}`}.`
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!name) return refuse('Type a new name, or Cancel to leave it as it is.')
    if (same) return onDone()
    // Each product as it was, so Undo puts each back, however it was written, even after two were made one.
    const before = renamed(view.warehouse.models, row.key, name).map((m) => ({ id: m.id, category: m.category, mistake: !!m.mistake }))
    const target = into?.name ?? name
    void run(() => client.mutate('category.rename', { from: row.name, to: target })).then((ok) => {
      if (!ok) return
      onDone()
      // Loaded when it's needed, as the other pages do: notices.ts reads the whole app, and a static import here makes a loop the app can't start from.
      void import('../notices.ts').then(({ showToast }) =>
        showToast({
          id: `category-${row.key}-${Date.now()}`,
          title: into ? `${row.name} is part of ${into.name}` : `Renamed ${row.name} to ${target}`,
          body: `On ${plural(before.filter((m) => !m.mistake).length, 'product')}.`,
          // Through act, as every change is, so it's sent at once rather than with the next round.
          undo: () =>
            act(async () => {
              for (const m of before) await client.mutate('model.update', { id: m.id, category: m.category })
            }),
          undone: `${row.name} is back as it was`,
        }),
      )
    })
  }
  return (
    <form className="grid-form rename-category" onSubmit={save} aria-label={`Rename ${row.name}`}>
      <label className="wide">
        New name
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          maxLength={100}
          autoFocus
          onFocus={(e) => e.target.select()}
          aria-describedby={`rename-${row.key}-said`}
          list="category-rename-names"
        />
      </label>
      <p className="hint wide" id={`rename-${row.key}-said`} aria-live="polite">
        {said ?? (same ? "That's its name now." : '')}
      </p>
      <datalist id="category-rename-names">
        {all
          .filter((r) => r.key !== row.key)
          .map((r) => (
            <option key={r.key} value={r.name} />
          ))}
      </datalist>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary" disabled={!name || same}>
          {into ? `Make it part of ${into.name}` : 'Rename'}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/**
 * Combining categories: the ones ticked in the list below, the name they'll all have (the fullest one's to start with, or any
 * other typed), what that will do, and Make them one. Each is renamed as Rename would, so the history says each, and Undo
 * puts every product back as it was.
 */
function Combine({
  view,
  all,
  picked,
  onPick,
  onDone,
}: {
  view: View
  all: readonly CategoryRow[]
  picked: readonly string[]
  onPick: (key: string, on: boolean) => void
  onDone: () => void
}) {
  const rows = picked.map((k) => all.find((r) => r.key === k)).filter((r): r is CategoryRow => !!r)
  const fullest = [...rows].sort((a, b) => b.count - a.count)[0]
  const [typed, setTyped] = useState<string | undefined>(undefined)
  const to = typed ?? fullest?.name ?? ''
  const name = to.trim()
  const { run, error, refuse } = useAct()
  const products = rows.reduce((n, r) => n + r.count, 0)
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (rows.length < 2) return refuse('Tick two or more categories in the list to make them one.')
    if (!name) return refuse('Type the name they should all have.')
    // A category that isn't ticked but has this name takes them too, as Rename does.
    const target = all.find((r) => r.key === categoryKey(name) && !picked.includes(r.key))?.name ?? name
    const before = rows.flatMap((r) => renamed(view.warehouse.models, r.key, target)).map((m) => ({ id: m.id, category: m.category, mistake: !!m.mistake }))
    void run(async () => {
      for (const r of rows) await client.mutate('category.rename', { from: r.name, to: target })
    }).then((ok) => {
      if (!ok) return
      onDone()
      void import('../notices.ts').then(({ showToast }) =>
        showToast({
          id: `categories-${Date.now()}`,
          title: `${plural(rows.length, 'category', 'categories')} made one: ${target}`,
          body: `${plural(before.filter((m) => !m.mistake).length, 'product')} moved.`,
          // Through act, as every change is, so it's sent at once rather than with the next round.
          undo: () =>
            act(async () => {
              for (const m of before) await client.mutate('model.update', { id: m.id, category: m.category })
            }),
          undone: 'The categories are back as they were',
        }),
      )
    })
  }
  const joins = all.find((r) => r.key === categoryKey(name) && !picked.includes(r.key))
  return (
    <form className="grid-form combine-categories" onSubmit={save} aria-label="Combine categories">
      <h2 className="wide">Combine categories</h2>
      {rows.length === 0 ? (
        <p className="hint wide">Tick the categories below that are the same thing.</p>
      ) : (
        <ul className="picked wide" aria-label="Ticked">
          {rows.map((r) => (
            <li key={r.key}>
              {r.name} <small>({r.count})</small>{' '}
              <button type="button" className="link quiet" onClick={() => onPick(r.key, false)} aria-label={`Untick ${r.name}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length >= 2 && (
        <>
          <label className="wide">
            Call them all
            <input value={to} onChange={(e) => setTyped(e.target.value)} maxLength={100} list="combine-names" aria-describedby="combine-said" />
          </label>
          <datalist id="combine-names">
            {rows.map((r) => (
              <option key={r.key} value={r.name} />
            ))}
          </datalist>
          <p className="hint wide" id="combine-said" aria-live="polite">
            {name
              ? `Puts all ${plural(products, 'product')} in ${joins ? `${joins.name}, with the ${joins.count} there` : name}: one category.`
              : 'Type the name they should all have.'}
          </p>
        </>
      )}
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary" disabled={rows.length < 2 || !name}>
          {rows.length >= 2 ? `Make ${rows.length} into one` : 'Make them one'}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
