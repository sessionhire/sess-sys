import {
  CODE_EXAMPLE,
  inShForm,
  normaliseNumber,
  productCode,
  readCode,
  plural,
  RETIRED_LABELS,
  RETIRED_REASONS,
  type AssetView,
  type CommandInput,
  type RetiredReason,
  type View,
  type WarehouseView,
  nameWithLength,
  shownName,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Empty } from '../Empty.tsx'
import { Page } from '../jobs/common.tsx'
import { TabPanel, Tabs, useTab } from '../Tabs.tsx'
import { when } from '../format.ts'
import { useAccess } from '../role.ts'
import { Pending, StatusPill } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { faultState, FaultsCard, ReportButtons } from './Faults.tsx'
import { dueText, InspectionsCard } from './Inspections.tsx'
import { CertificatesCard } from './Certificates.tsx'
import { ItemLog } from './ItemLog.tsx'
import { CountsOf } from './Counts.tsx'
import { More } from '../MoreMenu.tsx'
import { PrintLabels } from './Labels.tsx'
import { ZebraPrint } from './ZebraPrint.tsx'
import {
  contentsLabel,
  CountHere,
  CountRow,
  itemNumbered,
  loopIn,
  numberLabel,
  productOfCode,
  PutByNumber,
  SavedLine,
  useNewPlace,
  whereLabel,
  WhereChoices,
  whereNamed,
} from './common.tsx'
import { productPhotoOf, Thumb } from '../Picture.tsx'
import { kitIcon } from './kitIcon.ts'
import { STOCK } from '../Up.tsx'
import { BuiltRackCheck } from './Racks.tsx'
import { TrackerCard } from './Trackers.tsx'
import { HelpCard } from './Help.tsx'

/**
 * One numbered item: its label, its product, where it's kept, the labels
 * it had before, and for a case, what's in it. Its label can be printed
 * here (ADR 0015). Retiring keeps it and its number for the record; it can
 * be brought back. Damage, or its going missing, is reported here, and
 * each fault is fixed, found or written off here too (ADR 0018), and its
 * electrical tests and thorough examinations are recorded (ADR 0020). Its
 * log says everything that happened to it (ADR 0026). With trackers on, its
 * tracker says where it is (ADR 0107).
 */
/**
 * An item's page in parts (Move 11 of the sweep of 6 November 2026, ADR 0082): what it is and where stays over the tabs, as a
 * person's way to reach them does; its faults, its tests and certificates, what's in it (a case or a rack), its counts (a
 * case) and its log are tabs, one at a time.
 */
type ItemPart = 'faults' | 'certificates' | 'inside' | 'counts' | 'log'
const ITEM_LABELS: Record<ItemPart, string> = { faults: 'Faults', certificates: 'Tests and certificates', inside: 'In it', counts: 'Counts', log: 'Log' }

export function ItemScreen({ view, id, part: asked, bare }: { view: View; id: string; part?: string; bare?: boolean }) {
  const w = view.warehouse
  const a = w.assets.get(id)
  const active = a?.status === 'active'
  const parts: ItemPart[] = [
    'faults',
    'certificates',
    ...(active && (a?.model?.isCase || a?.model?.isRack) ? (['inside'] as const) : []),
    ...(active && a?.model?.isCase ? (['counts'] as const) : []),
    'log',
  ]
  const [part, pick] = useTab({ parts, asked, remember: 'sh.itemPart', address: (p) => `#stock/item/${encodeURIComponent(id)}/${p}` })
  if (!a)
    return (
      <Page
        view={view}
        title="Stock"
        className="warehouse"
        up={{ steps: [STOCK] }}
        bare={bare}
      >
        <section className="card">
          <p className="empty">This item isn't on this device. It may still be on its way: check again once it says “Up to date”.</p>
        </section>
      </Page>
    )
  return (
    <Page
      view={view}
      title="Stock"
      className="warehouse"
      up={{ steps: a.model && !a.model.mistake ? [STOCK, { href: `#stock/product/${a.model.id}`, label: nameWithLength(a.model) }] : [STOCK], here: numberLabel(a) }}
      bare={bare}
      picture={<Thumb icon={kitIcon(a.model)} src={productPhotoOf(a.model)} size="large" />}
      heading={<span className="number">{numberLabel(a)}</span>}
      badge={a.pending ? <Pending pending /> : a.status === 'retired' ? <StatusPill tone="cancelled">Retired</StatusPill> : undefined}
      sub={<p>{itemLine(a, w)}</p>}
    >
      {/* Help on site (ADR 0248): what a scan on site is for, so it comes first, and only when there's some. */}
      {active && a.model && !a.model.mistake && <HelpCard m={a.model} view={view} itemId={a.id} />}
      <Summary a={a} w={w} view={view} />
      <TrackerCard view={view} a={a} />
      <Tabs
        label={`About ${numberLabel(a)}`}
        id="item"
        parts={parts}
        labels={ITEM_LABELS}
        current={part}
        counts={{ faults: view.faults.ofAsset(a.id).filter((f) => f.open).length || undefined }}
        onPick={pick}
      />
      <TabPanel id="item" current={part}>
        {part === 'faults' && (
          <FaultsCard faults={view.faults.ofAsset(a.id)}>
            {a.status === 'active' && (
              <ReportButtons
                asset={a}
                model={a.model}
                projectId={view.moves.outOf(a.id)?.projectId ?? null}
                kinds={view.faults.ofAsset(a.id).some((f) => f.open && f.kind === 'missing') ? ['damaged'] : undefined}
              />
            )}
          </FaultsCard>
        )}
        {part === 'certificates' && (
          <>
            <InspectionsCard view={view} a={a} />
            <CertificatesCard view={view} a={a} />
          </>
        )}
        {part === 'inside' && (
          <>
            {a.model?.isRack && <BuiltRackCheck view={view} item={a} />}
            {a.model?.isCase && <Inside c={a} w={w} />}
          </>
        )}
        {part === 'counts' && <CountsOf view={view} where={{ placeId: null, caseId: a.id }} />}
        {part === 'log' && <ItemLog view={view} a={a} />}
      </TabPanel>
      <WhereChoices w={w} />
    </Page>
  )
}

/** "Mic case 24 · Bay C2": what it is and where, under its number, as a product's page says its department and kind. */
function itemLine(a: AssetView, w: WarehouseView): string {
  const where = a.status === 'retired' ? undefined : a.inCase ? `in ${a.inCase.number || 'a case'}` : a.at ? a.at.name : whereLabel(a, w)
  return [shownName(a.model) ?? 'Removed', where].filter(Boolean).join(' · ')
}

type Mode = 'move' | 'details' | 'label' | 'print' | 'retire'

function Summary({ a, w, view }: { a: AssetView; w: WarehouseView; view: View }) {
  const out = view.moves.outOf(a.id)
  const outWith = out && view.jobs.jobs.find((j) => j.id === out.projectId)
  const fault = view.faults.stopping(a.id)
  const check = view.inspections.blocks(a.id)
  const [mode, setMode] = useState<Mode | undefined>()
  const retired = a.status === 'retired'
  const toggle = (m: Mode) => setMode(mode === m ? undefined : m)
  const done = () => setMode(undefined)
  const { run, error } = useAct()
  const reinstate = () => void run(() => client.mutate('asset.reinstate', { id: a.id }))
  // Changing an item is stock's (audit finding 9); printing its label is anyone's.
  const mayChange = useAccess().can('stock')
  const modes = mayChange ? (['print', 'move', 'details'] as const) : (['print'] as const)
  return (
    <section className="card" aria-label="Details">
      <dl className="facts">
        <div>
          <dt>Product</dt>
          <dd>{a.model ? a.model.mistake ? nameWithLength(a.model) : <a href={`#stock/product/${a.model.id}`}>{nameWithLength(a.model)}</a> : 'Removed'}</dd>
        </div>
        <div>
          <dt>Serial</dt>
          <dd>{a.serial || 'None'}</dd>
        </div>
        {a.oldNumber && (
          <div>
            <dt>Old number</dt>
            <dd>{a.oldNumber}</dd>
          </div>
        )}
        {retired ? (
          <div className="wide">
            <dt>Retired</dt>
            <dd>
              {a.retiredReason ? RETIRED_LABELS[a.retiredReason] : 'Yes'}
              {a.retiredNote && `: ${a.retiredNote}`}
            </dd>
          </div>
        ) : (
          <div className="wide">
            <dt data-egg-hold="forklift">Where</dt>
            <dd>{a.inCase ? <WhereLink a={a} /> : a.at ? <a href={`#stock/place/${a.at.id}`}>{a.at.name}</a> : whereLabel(a, w)}</dd>
          </div>
        )}
        {a.inRack && a.inRack.id !== a.caseId && (
          <div className="wide">
            <dt>Built into</dt>
            <dd>
              <a href={`#stock/item/${a.inRack.id}`}>{numberLabel(a.inRack)}</a> ({shownName(a.inRack.model)}), and goes out with it
            </dd>
          </div>
        )}
        {a.inRack && a.inRack.id === a.caseId && (
          <div className="wide">
            <dt>Built into</dt>
            <dd>{shownName(a.inRack.model)}, and goes out with it</dd>
          </div>
        )}
        {out && (
          <div className="wide">
            <dt>Out</dt>
            <dd>
              With <a href={`#jobs/${out.projectId}/pick`}>{outWith?.name ?? 'a job'}</a> since {when(out.since)}
              {out.inCase && `, in ${out.inCase.number || 'a case'}`}
            </dd>
          </div>
        )}
        {fault && (
          <div className="wide">
            <dt>Fault</dt>
            <dd className="bad">
              {faultState(fault)}
              {fault.note && `: ${fault.note}`}
            </dd>
          </div>
        )}
        {check && (
          <div className="wide">
            <dt>Testing</dt>
            <dd className="bad">{dueText(check)}: it can't go out until it passes</dd>
          </div>
        )}
        {a.formerNumbers.length > 0 && (
          <div className="wide">
            <dt>Labels before</dt>
            <dd>{a.formerNumbers.join(', ')}</dd>
          </div>
        )}
      </dl>
      {a.notes && <p className="notes">{a.notes}</p>}
      <Refusal error={error} />
      {retired ? (
        a.model?.mistake ? (
          <p className="hint">{nameWithLength(a.model)} was marked as added by mistake, so this is kept for the history only.</p>
        ) : (
          mayChange && (
            <div className="actions">
              <button type="button" onClick={reinstate}>
                Bring back
              </button>
            </div>
          )
        )
      ) : (
        // Print label is the press an item's page is opened for, so it leads and is the filled one until something is open, when
        // that form's own button is. A new label and retiring happen once in an item's life: under More (audit of 3 December 2026, U4).
        <div className="actions">
          {modes.map((m) => (
            <button key={m} type="button" className={m === 'print' && !mode ? 'primary' : undefined} aria-pressed={mode === m} onClick={() => toggle(m)}>
              {{ print: 'Print label', move: 'Move', details: 'Change details' }[m]}
            </button>
          ))}
          {mayChange && (
            <More
              items={[
                { key: 'label', label: 'New label', onChoose: () => setMode('label') },
                { key: 'retire', label: 'Retire', onChoose: () => setMode('retire') },
              ]}
            />
          )}
        </div>
      )}
      {!retired && mayChange && mode === 'move' && <Move a={a} w={w} onDone={done} />}
      {!retired && mayChange && mode === 'details' && <Details a={a} w={w} onDone={done} />}
      {!retired && mayChange && mode === 'label' && <Relabel a={a} w={w} onDone={done} />}
      {!retired &&
        mode === 'print' &&
        (a.number ? (
          <>
            <h2>On the label printer</h2>
            <ZebraPrint labels={[{ number: a.number, caption: shownName(a.model), code: a.model?.code || undefined }]} file={`session-hire-label-${a.number}`} />
            <h2>On another printer</h2>
            <PrintLabels numbers={[a.number]} caption={shownName(a.model)} code={a.model?.code || undefined} />
          </>
        ) : (
          <p className="hint">It gets its number when it syncs, and its label can be printed then.</p>
        ))}
      {!retired && mayChange && mode === 'retire' && <Retire a={a} onDone={done} />}
    </section>
  )
}

/** "In SH-000200 (Amp rack), Bay A3", with links to the case and the place. */
function WhereLink({ a }: { a: AssetView }) {
  const c = a.inCase!
  return (
    <>
      In <a href={`#stock/item/${c.id}`}>{numberLabel(c)}</a> ({shownName(c.model) ?? 'a case'})
      {c.at && (
        <>
          , <a href={`#stock/place/${c.at.id}`}>{c.at.name}</a>
        </>
      )}
    </>
  )
}

function Move({ a, w, onDone }: { a: AssetView; w: WarehouseView; onDone: () => void }) {
  const [to, setTo] = useState('')
  const { run, error, refuse } = useAct()
  const { ask, question, asking } = useNewPlace(w)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const typed = itemNumbered(to, w)
    if (typed?.model?.isCase && typed.status === 'active') {
      const loop = loopIn(a.id, typed.id, w)
      if (loop) return refuse(loop)
    }
    const go = () =>
      void run(async () => {
        const dest = (await whereNamed(to, w)) ?? { placeId: null, caseId: null }
        if (dest.placeId === a.placeId && dest.caseId === a.caseId) return
        await client.mutate('asset.move', { id: a.id, ...dest })
      }).then((ok) => ok && onDone())
    if (!ask(to, go)) go()
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <label className="wide">
        Where to
        <input
          list="where-choices"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="A place, or a case's number; empty if not known"
          autoFocus
          disabled={asking}
        />
      </label>
      {a.model?.isCase && (a.items.length > 0 || a.counted.length > 0) && <p className="hint wide">Everything in it goes too.</p>}
      <Refusal error={error} className="wide" />
      {question ?? (
        <div className="actions wide">
          <button type="submit" className="primary">
            Move {numberLabel(a)}
          </button>
          <button type="button" className="link quiet" onClick={onDone}>
            Cancel
          </button>
        </div>
      )}
    </form>
  )
}

/** Only what changed is sent, as for products and jobs. */
function Details({ a, w, onDone }: { a: AssetView; w: WarehouseView; onDone: () => void }) {
  // Another numbered product, when it was put down as the wrong one.
  const products = w.models.filter((m) => m.tracking === 'serialised')
  const { f, setF, overtaken, seen } = useBoxes(
    'asset.update',
    { modelId: a.modelId, serial: a.serial, oldNumber: a.oldNumber, notes: a.notes },
    { says: { modelId: (id) => products.find((m) => m.id === id)?.name } }
  )
  const { run, error, refuse } = useAct()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const changes: CommandInput<'asset.update'> = { id: a.id }
    if (f.modelId !== a.modelId) {
      const next = products.find((m) => m.id === f.modelId)
      if (next && !next.isCase && (a.items.length > 0 || a.counted.length > 0))
        return refuse(`${numberLabel(a)} has kit in it, and ${next.name} doesn't hold other kit. Empty it first.`)
      changes.modelId = f.modelId
    }
    if (f.serial.trim() !== a.serial) changes.serial = f.serial.trim()
    if (f.oldNumber.trim() !== a.oldNumber) {
      if (inShForm(f.oldNumber)) return refuse(`${f.oldNumber.trim()} is a Session Hire number. Put it on as the item's label, with New label, not as its old number.`)
      changes.oldNumber = f.oldNumber.trim()
    }
    if (f.notes.trim() !== a.notes) changes.notes = f.notes.trim()
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (Object.keys(changes).length === 1) return onDone()
    void run(() => client.mutate('asset.update', changes, seen)).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <label className="wide">
        Product
        <select value={f.modelId} onChange={(e) => setF({ ...f, modelId: e.target.value })}>
          {products.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Serial <input value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} autoComplete="off" />
      </label>
      <label className="wide">
        Old number{' '}
        <input
          value={f.oldNumber}
          onChange={(e) => setF({ ...f, oldNumber: e.target.value })}
          placeholder="A tag it had before Session Hire's label, if any"
          autoComplete="off"
        />
      </label>
      <label className="wide">
        Notes <textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** For a label that's lost or worn out. The old number stays with the item and is never used again. */
function Relabel({ a, w, onDone }: { a: AssetView; w: WarehouseView; onDone: () => void }) {
  const [typed, setTyped] = useState('')
  // Its product's next code (ADR 0195), or an SH- number for a product without one.
  const coded = !!a.model && !!productCode(a.model)
  const next = coded ? 'next code' : 'next free number'
  // Nothing typed gives it the next free number, which no label in hand has yet, and its own is never used again: that's asked first.
  const [asking, setAsking] = useState(false)
  const { run, error, refuse } = useAct()
  const relabel = (number: string | null) => {
    setAsking(false)
    void run(() => client.mutate('asset.relabel', { id: a.id, number })).then((ok) => ok && onDone())
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = typed.trim()
    const number = (t && normaliseNumber(t)) || null
    if (t && !number) return refuse(`“${t}” isn't a Session Hire number: they're a code such as ${CODE_EXAMPLE}, or SH- and six digits.`)
    if (number && number === a.number) return refuse(`${number} is its label now.`)
    // A code names its product (ADR 0195), so it goes on no other.
    const owner = number && readCode(number) ? productOfCode(number, w) : undefined
    if (owner && owner.id !== a.modelId) return refuse(`${number} is a label for ${owner.name}${a.model ? `, not ${nameWithLength(a.model)}` : ''}.`)
    const other = number ? w.byNumber.get(number) : undefined
    if (number && other) {
      return refuse(
        other.id === a.id
          ? `${number} was its label before, and a number is never used twice. Use another label.`
          : other.number === number
            ? `${number} is already in use (${shownName(other.model) ?? 'another item'}).`
            : `${number} was used before (${shownName(other.model) ?? 'another item'}, now ${numberLabel(other)}), and a number is never used twice. Use another label.`
      )
    }
    if (!number && a.number) return setAsking(true)
    relabel(number)
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <p className="hint wide">For a label that's lost or worn out. {a.number ? `${a.number} stays in its history and is never used again.` : ''}</p>
      <label className="wide">
        New number
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={`From the new label; empty for its ${next}`}
          autoComplete="off"
          autoCapitalize="characters"
          autoFocus
          disabled={asking}
        />
      </label>
      <Refusal error={error} className="wide" />
      {asking ? (
        <Confirm
          className="wide"
          question={`Give ${a.number} its ${next}? ${a.number} is never used again, and the new ${coded ? 'code' : 'number'} needs a label printed for it.`}
          yes={`Use ${next}`}
          onYes={() => relabel(null)}
          onNo={() => setAsking(false)}
        />
      ) : (
        <div className="actions wide">
          <button type="submit" className="primary">
            {typed.trim() ? 'Save new label' : `Use ${next}`}
          </button>
          <button type="button" className="link quiet" onClick={onDone}>
            Cancel
          </button>
        </div>
      )}
    </form>
  )
}

function Retire({ a, onDone }: { a: AssetView; onDone: () => void }) {
  // No reason to start with: one left as it was would go in the history as why, whatever happened to it.
  const [reason, setReason] = useState<RetiredReason>()
  const [note, setNote] = useState('')
  const { run, error, refuse } = useAct()
  const holding = [
    a.items.length > 0 && plural(a.items.length, 'item'),
    a.counted.length > 0 && `${a.counted.reduce((n, s) => n + s.qty, 0).toLocaleString('en-IE')} counted`,
  ].filter(Boolean)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (holding.length) return refuse(`${numberLabel(a)} still holds ${holding.join(' and ')}. Empty it first.`)
    if (!reason) return refuse('Why is it being retired?')
    void run(() => client.mutate('asset.retire', { id: a.id, reason, note: note.trim() })).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <p className="hint wide">It stops counting as stock. Its number and history are kept, and it can be brought back.</p>
      <fieldset className="wide reasons">
        <legend>Why</legend>
        {RETIRED_REASONS.map((r) => (
          <label key={r} className="tick">
            <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} />
            <span>{RETIRED_LABELS[r]}</span>
          </label>
        ))}
      </fieldset>
      <label className="wide">
        Note <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Dropped at the Point, cone torn" maxLength={500} />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Retire {numberLabel(a)}
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** A case's contents: items in it, and what's counted in it. Items go in by their number, scanned or typed, with the camera staying on for the next (audit finding 18). */
function Inside({ c, w }: { c: AssetView; w: WarehouseView }) {
  // What a count or a move of what's counted in it just did.
  const [said, setSaid] = useState('')
  const empty = c.items.length === 0 && c.counted.length === 0
  // Putting kit in a case is stock's (audit finding 9): a role without it sees what's in it.
  const mayPut = useAccess().can('stock')
  return (
    <section className="card" aria-label="In it">
      <h2>In it</h2>
      {empty && <Empty />}
      {c.items.length > 0 && (
        <ul className="item-list">
          {c.items.map((i) => (
            <li key={i.id}>
              <a className="item-row" href={`#stock/item/${i.id}`}>
                <div>
                  <b>{numberLabel(i)}</b> {shownName(i.model)}
                  {i.model?.isCase && (i.items.length > 0 || i.counted.length > 0) && <p>{contentsLabel(i)}</p>}
                </div>
                <Pending pending={i.pending} />
              </a>
            </li>
          ))}
        </ul>
      )}
      {c.counted.map((s) => (
        <CountRow key={s.id} s={s} w={w} onSaid={setSaid}>
          × {s.model ? <a href={`#stock/product/${s.model.id}`}>{nameWithLength(s.model)}</a> : 'a product since removed'}
          {s.model?.tracking === 'serialised' && <small>, not labelled yet</small>}
        </CountRow>
      ))}
      <SavedLine text={said} />
      {mayPut && (
        <PutByNumber
          w={w}
          heading="Put an item in"
          label="Put in"
          button={`Put it in ${numberLabel(c)}`}
          why={(item) => (item.caseId === c.id ? `${item.number} is in here already.` : loopIn(item.id, c.id, w))}
          to={{ placeId: null, caseId: c.id }}
          done={(item) => `${item.number} (${shownName(item.model) ?? 'an item'}) is in ${numberLabel(c)} now.`}
        />
      )}
      <CountHere w={w} at={{ placeId: null, caseId: c.id }} title="Count what's in it" onSaid={setSaid} />
    </section>
  )
}
