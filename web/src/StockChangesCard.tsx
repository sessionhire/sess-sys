import {
  namesInWords,
  plural,
  readStockChanges,
  stillOutReason,
  STOCK_CHANGE_COLUMNS,
  STOCK_CHANGE_WORDS,
  STOCK_CHANGES_EMPTY,
  stockChangesPlan,
  type StockChange,
  type StockChangeKind,
  type View,
} from '@sh/shared'
import { useMemo, useState, type ChangeEvent } from 'react'
import { Confirm, Refusal, useAct } from './act.tsx'
import { keepText } from './files.ts'
import { client } from './sync.ts'
import { Part } from './ValuesFromListCard.tsx'

/**
 * Stock changes from a list, on Admin › Data (ADR 0340): the decisions made
 * about many products at once, before a stock take say. The card shows every
 * change the sheet would make and every row it can't, with why, and one
 * press, after a question, makes them. Each is the same change a product's
 * own page makes, so each is in the history. The sheet stays read while
 * they're saved: a row moves to "already as the list says" once it's so,
 * and one the server turned down comes back to be made.
 */

const GROUPS: { kind: StockChangeKind; one: string; many: string; open?: boolean }[] = [
  { kind: 'combine', one: 'product combined into another', many: 'products combined into others', open: true },
  { kind: 'remove', one: 'product taken out of the list', many: 'products taken out of the list', open: true },
  { kind: 'department', one: 'moves department', many: 'move department', open: true },
  { kind: 'own', one: 'gets a label on each', many: 'get a label on each' },
  { kind: 'counted', one: 'is counted', many: 'are counted' },
]

const make = (c: StockChange) => {
  switch (c.kind) {
    case 'combine':
      return client.mutate('model.merge', { id: c.intoId!, from: [c.modelId] })
    case 'remove':
      return client.mutate('model.mistake', { id: c.modelId })
    case 'department':
      return client.mutate('model.update', { id: c.modelId, department: c.department! })
    case 'own':
      return client.mutate('model.update', { id: c.modelId, tracking: 'serialised' })
    case 'counted':
      return client.mutate('model.update', { id: c.modelId, tracking: 'bulk', ...(c.notACase ? { isCase: false } : {}) })
  }
}

export function StockChangesCard({ view }: { view: View }) {
  const [sheet, setSheet] = useState<{ name: string; text: string }>()
  // Rows pasted in place of a file, as the card beside this one takes them (audit of 1 January 2027).
  const [pasted, setPasted] = useState('')
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set())
  const { run, error } = useAct()

  const read = useMemo(() => (sheet ? readStockChanges(sheet.text) : undefined), [sheet])
  const plan = useMemo(() => {
    if (!read?.rows) return undefined
    const w = view.warehouse
    // What the server would turn down, said before anything is sent, as a product's own page says it.
    const held = (id: string) => {
      const name = w.models.find((m) => m.id === id)?.name ?? 'It'
      const jobs = [...new Set(view.kit.lines.filter((l) => l.modelId === id).map((l) => l.job?.name ?? 'a job'))]
      if (jobs.length) return `It is on the kit for ${jobs.length === 1 ? jobs[0] : `${jobs.length} jobs`}. Take it off first.`
      const out = view.moves.outWith(id)
      if (out.length) return stillOutReason(name, out)
      const racks = view.racks.using(id)
      return racks.length ? `It is in ${plural(racks.length, 'rack layout')}. Take it out of there first.` : undefined
    }
    const models = [...w.models, ...w.mistakes.values()].map((m) => ({ ...m, items: m.items.length, counted: m.countedTotal }))
    return stockChangesPlan(read.rows, models, held)
  }, [read, view])

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setProblem('')
    setAsking(false)
    setSent(new Set())
    setPasted('')
    try {
      setSheet({ name: file.name, text: await file.text() })
    } catch {
      setSheet(undefined)
      setProblem("Couldn't read that file.")
    }
  }

  const changes = plan?.changes ?? []
  const n = changes.length
  const lasting = changes.filter((c) => c.kind === 'combine' || c.kind === 'remove').length
  // Still being saved: on this device, and not yet answered.
  const saving = busy || (sent.size > 0 && view.pendingCount > 0)
  const left = changes.filter((c) => sent.has(c.key)).length

  const apply = () => {
    setAsking(false)
    void run(async () => {
      setBusy(true)
      try {
        setSent(new Set(changes.map((c) => c.key)))
        for (const c of changes) await make(c)
      } finally {
        setBusy(false)
      }
    })
  }

  return (
    <section className="card stock-changes" aria-labelledby="stock-changes-title">
      <h2 id="stock-changes-title">Stock changes from a list</h2>
      <p>
        Make many changes to the stock list at once from a sheet saved as CSV: products combined, taken out, moved to another department, given a label each or
        counted. Every change shows below before anything is made. A product is matched by its number and its name together, so a row that no longer fits is
        left alone.
      </p>
      {/* What the sheet has to look like, said before one is chosen: it was only said once a sheet was refused. */}
      <p className="hint">
        Its columns are called {namesInWords(STOCK_CHANGE_COLUMNS.slice(0, 3))}, then {namesInWords(STOCK_CHANGE_COLUMNS.slice(3))}. Change says one of{' '}
        {STOCK_CHANGE_WORDS.slice(0, -1).join(', ')} or {STOCK_CHANGE_WORDS.at(-1)}. For Combine into, Into number and Into are the product it becomes part of;
        for Department, Into is the department.
      </p>
      <div className="actions">
        <button type="button" className="link" onClick={() => void run(() => keepText('stock-changes.csv', STOCK_CHANGES_EMPTY))}>
          Download an empty sheet
        </button>
      </div>
      <label className="field">
        Sheet of changes <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => void choose(e)} disabled={saving} />
      </label>
      <label className="field">
        Or paste its rows, with the column names first
        <textarea
          rows={4}
          value={pasted}
          onChange={(e) => {
            const text = e.target.value
            setPasted(text)
            setProblem('')
            setAsking(false)
            setSent(new Set())
            setSheet(text.trim() ? { name: '', text } : undefined)
          }}
          placeholder={`${STOCK_CHANGE_COLUMNS.join(', ')}\n0012, Par can 64, Take out`}
          disabled={saving}
        />
      </label>
      {sheet?.name && <p className="hint">Read from {sheet.name}.</p>}
      {(problem || read?.problem) && (
        <p className="alert" role="alert">
          {problem || read?.problem}
        </p>
      )}

      {plan && (
        <ul className="rms-price-plan">
          {GROUPS.map((g) => {
            const some = changes.filter((c) => c.kind === g.kind)
            return (
              <Part key={g.kind} n={some.length} title={some.length === 1 ? g.one : g.many} open={g.open}>
                <ul className="hint">
                  {some.map((c) => (
                    <li key={c.key}>
                      <b>{c.name}</b>
                      {(g.kind === 'own' || g.kind === 'counted') && !c.notACase ? '' : `: ${c.says}`}
                    </li>
                  ))}
                </ul>
              </Part>
            )
          })}
          <Part n={plan.same} title="already as the list says" />
          <Part n={plan.refused.length} title="that can't be done" hint="These are left as they are." open>
            <ul className="hint">
              {plan.refused.map((r) => (
                <li key={r.row}>
                  Row {r.row}, <b>{r.name}</b>: {r.reason}
                </li>
              ))}
            </ul>
          </Part>
        </ul>
      )}

      <Refusal error={error} />
      {sent.size > 0 && (
        <p className="hint" role="status">
          {saving
            ? `Saving ${plural(sent.size, 'change')}. Keep the app open until it's done.`
            : left
              ? `Made ${plural(sent.size - left, 'change')}. ${left} couldn't be made and ${left === 1 ? 'is' : 'are'} still listed above; the reason is in the notice at the top of the app.`
              : `Made ${plural(sent.size, 'change')}. Each is in the history.`}
        </p>
      )}
      {plan &&
        (asking ? (
          <Confirm
            question={`Make ${plural(n, 'change')} to the stock list?`}
            yes={n === 1 ? 'Make it' : 'Make them'}
            no="Not now"
            loss={lasting > 0}
            onYes={apply}
            onNo={() => setAsking(false)}
          >
            <p>
              {lasting > 0 &&
                `${lasting === n ? 'Combining and taking out' : `${lasting} of them, the products combined or taken out,`} can't be undone here. A combined product's counts, jobs, quotes and labels go to the one it becomes part of. `}
              {lasting < n && "Departments, and what's labelled or counted, can be changed back on a product's page."}
            </p>
          </Confirm>
        ) : (
          <div className="actions">
            <button type="button" className="primary" onClick={() => setAsking(true)} disabled={!n || saving} aria-busy={saving}>
              {n ? `Make ${plural(n, 'change')}` : 'Nothing to change'}
            </button>
            <button
              type="button"

              onClick={() => {
                setSheet(undefined)
                setPasted('')
                setSent(new Set())
              }}
              disabled={saving}
            >
              Clear
            </button>
          </div>
        ))}
    </section>
  )
}
