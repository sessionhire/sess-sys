import {
  CATEGORY_IDEAS,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  euroText,
  INSPECTION_MONTHS,
  aliasesOf,
  MARGIN_TARGET_HINT,
  MAX_MONTHS,
  MOST_ALIASES,
  MAX_QTY,
  newId,
  itemCode,
  normaliseNumber,
  productNameKey,
  productCode,
  readCode,
  parseEuro,
  plural,
  stillOutReason,
  stockId,
  valueLabel,
  hireRates,
  lookupGaps,
  money,
  MONTH_CHARGED_DAYS,
  NO_CHARGE,
  WEEK_CHARGED_DAYS,
  type CommandInput,
  type Department,
  type KitLineView,
  type ModelView,
  type View,
  type WarehouseView,
  nameWithLength,
  shownName,
} from '@sh/shared'
import { useRef, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { LeftTyped } from '../LeftTyped.tsx'
import { hasKept } from '../typed.ts'
import { Empty } from '../Empty.tsx'
import { JobStatusPill, Page } from '../jobs/common.tsx'
import { forLabel, kitState } from '../jobs/Kit.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday } from '../view.ts'
import {
  amountLabel,
  atLabel,
  CountRow,
  findWhere,
  numberLabel,
  productOfCode,
  SavedLine,
  TrackingChoice,
  useNewPlace,
  whereLabel,
  WhereChoices,
  whereNamed,
  whereProblem,
  whereText,
} from './common.tsx'
import { FinishNote } from './ToFinish.tsx'
import { CombineWith, MergedNote } from './CombineProducts.tsx'
import { FaultsCard, ReportButtons } from './Faults.tsx'
import { ItemRow } from './ItemRow.tsx'
import { Heading } from '../Icon.tsx'
import { Thumb } from '../Picture.tsx'
import { TabPanel, Tabs, useTab } from '../Tabs.tsx'
import { kitIcon } from './kitIcon.ts'
import { ProductLookup } from './ProductLookup.tsx'
import { useLook } from './FinishLookup.tsx'
import { ProductPhoto } from './ProductPhoto.tsx'
import { CableLabels } from './CableLabels.tsx'
import { PtouchLabels } from './PtouchLabels.tsx'
import { ProductLabels } from './Labels.tsx'
import { STOCK } from '../Up.tsx'
import { pctText, pctTyped } from '../MarginTargetCard.tsx'
import { asksLength, LengthFact, LengthField } from './CableLength.tsx'
import { HelpCard } from './Help.tsx'
import { AnotherColour, ColourFact, ColourField, colourFrom } from './ProductColour.tsx'
import { PanelFact } from './PanelFact.tsx'
import { AccessoriesCard } from './Accessories.tsx'
import { ProductEarningsCard } from './Earnings.tsx'
import { ConsumableCard } from './Consumables.tsx'
import { caseLabel, RackCard, sizeFrom, SizeFields, sizeLabel, sizeTypedOf, suppliersOf, weightPowerLabel, whoseFrom, WhoseFields, whoseTypedOf } from './Racks.tsx'
import { More } from '../MoreMenu.tsx'

/**
 * One product: what it is, the jobs it's on (ADR 0014), its numbered items,
 * and where it's counted, faults in what's counted (ADR 0018), and how
 * often its items need testing (ADR 0020). Items are added one after another while
 * labelling: the number field is ready for the next label as soon as one is
 * added, and where stays put. One that should never have been added is
 * marked as a mistake, which hides it and its items everywhere but the
 * history (audit finding 19).
 */
/** A product's page in parts (ADR 0082), one at a time under its name: what it is, the jobs it's on, its items and what's counted, its faults, and cable labels for it (ADR 0095). */
type ProductPart = 'details' | 'jobs' | 'items' | 'faults' | 'cables'
const PRODUCT_LABELS: Record<ProductPart, string> = { details: 'Details', jobs: 'On jobs', items: 'Items', faults: 'Faults', cables: 'Cable labels' }

export function ProductScreen({ view, id, part: asked, bare, inSheet }: { view: View; id: string; part?: string; bare?: boolean; inSheet?: boolean }) {
  const w = view.warehouse
  const m = w.models.find((x) => x.id === id)
  const mistake = w.mistakes.get(id)
  const up = { steps: [STOCK], here: shownName(m) }
  const faults = view.faults.ofModel(id)
  const showsFaults = !!m && (m.tracking === 'bulk' || m.countedTotal > 0 || faults.length > 0)
  // Dry hire stock (ADR 0075) has none of its own to list.
  const parts: ProductPart[] = ['details', 'jobs', ...(m && !m.dryHire ? (['items'] as const) : []), ...(showsFaults ? (['faults'] as const) : []), 'cables']
  // In a sheet over a quote (ProductSheet.tsx), its parts change without changing the quote's address.
  bare ||= inSheet
  const [part, pick] = useTab({ parts, asked, remember: 'sh.productPart', address: inSheet ? undefined : (p) => `#stock/product/${id}/${p}` })
  const onJobs = view.kit.byModel.get(id) ?? []
  // Setting codes aside is stock's, as setting numbers aside is (audit finding 9).
  const mayLabel = useAccess().can('stock')
  if (!m)
    return (
      <Page view={view} title="Stock" className="warehouse" up={up} bare={bare}>
        <section className="card">
          <p className="empty">
            {mistake?.mergedInto ? (
              <MergedNote m={mistake} w={w} />
            ) : mistake
              ? `${mistake.name} was marked as added by mistake, so it's kept only in the history.`
              : "This product isn't on this device. It may still be on its way, or it was removed: check again once it says “Up to date”."}
          </p>
        </section>
      </Page>
    )
  return (
    <Page
      view={view}
      title="Stock"
      className="warehouse"
      up={up}
      bare={bare}
      picture={<Thumb icon={kitIcon(m)} size="large" />}
      heading={nameWithLength(m)}
      badge={<Pending pending={m.pending} />}
      sub={<p>{[DEPARTMENT_LABELS[m.department], m.category, amountLabel(m)].filter(Boolean).join(' · ')}</p>}
    >
      <Tabs
        label={`About ${m.name}`}
        id="product"
        parts={parts}
        labels={PRODUCT_LABELS}
        current={part}
        counts={{ jobs: onJobs.length || undefined, items: m.items.length || undefined, faults: faults.length || undefined }}
        onPick={pick}
      />
      <TabPanel id="product" current={part}>
        {part === 'details' && (
          <>
            <Summary m={m} w={w} view={view} />
            {/* Help on site (ADR 0248): its manual, set-up notes and what fixed these before; not for a rack part. */}
            {!m.rackPart && <HelpCard key={`help-${m.id}`} m={m} view={view} mayChange={mayLabel} />}
            {/* What goes out with it (ADR 0245): not for a rack part, which is never hired on its own. */}
            {!m.rackPart && <AccessoriesCard key={m.id} m={m} view={view} mayChange={mayLabel} />}
            {m.isRack && view.racks.of(m.id) && <RackCard view={view} r={view.racks.of(m.id)!} />}
          </>
        )}
        {part === 'jobs' && (
          <>
            <OnJobs m={m} lines={onJobs} />
            {/* What it has earned on the jobs behind it (ADR 0249), for whoever sees money. */}
            <ProductEarningsCard key={`earned-${m.id}`} m={m} />
          </>
        )}
        {part === 'items' && (
          <>
            {m.tracking === 'serialised' && <Items m={m} view={view} />}
            {m.tracking === 'serialised' && mayLabel && <ProductLabels m={m} view={view} />}
            <Counted m={m} w={w} />
            {/* Used up on jobs (ADR 0285): counted kit such as tape and batteries, with the level to order more at. */}
            <ConsumableCard key={`consumable-${m.id}`} view={view} m={m} />
          </>
        )}
        {part === 'cables' && (
          <>
            <CableLabels key={m.id} m={m} />
            {/* The same cable's labels on heat-shrink tube, on a Brother P-touch from the apps (ADR 0277). */}
            <PtouchLabels key={`ptouch-${m.id}`} m={m} />
          </>
        )}
        {part === 'faults' && (
          <FaultsCard faults={faults} title={m.tracking === 'bulk' ? 'Faults' : 'Faults in those not labelled yet'}>
            {m.countedTotal > 0 && <ReportButtons model={m} most={m.countedTotal} />}
          </FaultsCard>
        )}
      </TabPanel>
      <WhereChoices w={w} />
    </Page>
  )
}

function Summary({ m, w, view }: { m: ModelView; w: WarehouseView; view: View }) {
  // Open again when it was left with something typed and not saved (ADR 0380).
  const [editing, setEditing] = useState(() => hasKept(productForm(m.id)))
  const [removing, setRemoving] = useState(false)
  const [mistaking, setMistaking] = useState(false)
  const [combining, setCombining] = useState(false)
  const [colouring, setColouring] = useState(false)
  // Looking it up with Claude (ADR 0309): open once asked for, here or on To finish, until it's saved or put away. Not for a rack, which is built here.
  const [lookingAt, setLookingAt] = useState('')
  const [saved, setSaved] = useState('')
  const look = useLook(m.id)
  const { run, error, refuse } = useAct()
  const access = useAccess()
  const mayChange = access.can('stock')
  const mayLook = !m.isRack && access.can('products') && (mayChange || lookupGaps(m))
  const looking = mayLook && (lookingAt === m.id || (!!look && look.state !== 'taken'))
  const lookButton = mayLook && !looking && (
    <button
      type="button"
      onClick={() => {
        setSaved('')
        setLookingAt(m.id)
      }}
    >
      Look it up with Claude
    </button>
  )
  // Combining products (ADR 0231) changes jobs, quotes and prices too, and can't be undone: the office's and directors'.
  const mayCombine = access.can('settings')
  const money = access.can('money')
  const onKit = view.kit.lines.filter((l) => l.modelId === m.id)
  const unusable = view.faults.unusable(m.id)
  const racksUsing = view.racks.using(m.id)
  // What stops a plain Remove on the server stops it here, so "Added by mistake" is offered instead: any item ever labelled as it,
  // even one retired as added by mistake and so in no list here, and any time it went out with a job.
  const hadItems = [...w.assets.values()].some((a) => a.modelId === m.id)
  const removable =
    !hadItems && m.countedTotal === 0 && onKit.length === 0 && !view.moves.everMoved(m.id) && !view.faults.all.some((f) => f.modelId === m.id)
  const remove = () => {
    setRemoving(false)
    void run(() => client.mutate('model.remove', { id: m.id })).then((ok) => {
      if (ok) location.hash = '#stock'
    })
  }
  // What the server would turn down, said now in its words: kit on a job, out with one, or a case still holding kit.
  const askMistake = () => {
    refuse('')
    const jobs = [...new Set(onKit.map((l) => l.job?.name ?? 'a job'))].sort((a, b) => a.localeCompare(b))
    if (jobs.length) {
      const which = jobs.length === 1 ? jobs[0] : `${jobs.length} jobs (${jobs.slice(0, 3).join(', ')}${jobs.length > 3 ? '…' : ''})`
      return refuse(`${m.name} is on the kit for ${which}. Take it off ${jobs.length === 1 ? 'that job' : 'those'} first.`)
    }
    // Out as the pick lists have it, which is how the server works it out too.
    const out = view.moves.outWith(m.id)
    if (out.length) return refuse(stillOutReason(m.name, out))
    for (const a of m.items) {
      const counted = a.counted.reduce((n, s) => n + s.qty, 0)
      const holding = [a.items.length > 0 && plural(a.items.length, 'item'), counted > 0 && `${counted.toLocaleString('en-IE')} counted`].filter(Boolean)
      if (holding.length) return refuse(`${numberLabel(a)} still holds ${holding.join(' and ')}. Empty it first.`)
    }
    setMistaking(true)
  }
  const mistake = () => {
    setMistaking(false)
    void run(() => client.mutate('model.mistake', { id: m.id })).then((ok) => {
      if (ok) location.hash = '#stock'
    })
  }
  const hidden = [m.items.length > 0 && plural(m.items.length, 'item'), m.countedTotal > 0 && `${m.countedTotal.toLocaleString('en-IE')} counted`].filter(Boolean)
  return (
    <section className="card" aria-label="Details">
      {m.toCheck && <LookOver m={m} />}
      <FinishNote m={m} view={view} />
      <ProductPhoto m={m} />
      <dl className="facts">
        {m.aliases.length > 0 && (
          <div>
            <dt>Also called</dt>
            <dd>{m.aliases.join(', ')}</dd>
          </div>
        )}
        <LengthFact m={m} models={w.models} mayChange={mayChange} />
        <ColourFact m={m} models={w.models} mayChange={mayChange} />
        <div>
          <dt>Department</dt>
          <dd>{DEPARTMENT_LABELS[m.department]}</dd>
        </div>
        <div>
          <dt>Category</dt>
          <dd>{m.category || 'None'}</dd>
        </div>
        {productCode(m) && (
          <div>
            <dt>Product code</dt>
            <dd>{productCode(m)}</dd>
          </div>
        )}
        {m.code && (
          <div>
            <dt>Stock code</dt>
            <dd>{m.code}</dd>
          </div>
        )}
        <div>
          <dt>Kept track of</dt>
          <dd>{m.tracking === 'bulk' ? 'Counted' : m.isRack ? 'Numbered; a rack built up with kit' : m.isCase ? 'Numbered; holds other kit' : 'Numbered'}</dd>
        </div>
        {(sizeLabel(m) || weightPowerLabel(m)) && (
          <div>
            <dt>{m.isRack ? 'Room in it' : 'Size'}</dt>
            <dd data-egg-taps="hilo">{[sizeLabel(m), weightPowerLabel(m)].filter(Boolean).join(', ')}</dd>
          </div>
        )}
        <PanelFact m={m} mayChange={mayChange} />
        {m.isRack && caseLabel(m) && (
          <div>
            <dt>Its case</dt>
            <dd>{caseLabel(m)}</dd>
          </div>
        )}
        {racksUsing.length > 0 && (
          <div className="wide">
            <dt>In the layout of</dt>
            <dd>
              {racksUsing.map((r, i) => (
                <span key={r.model.id}>
                  {i > 0 && ', '}
                  <a href={`#stock/product/${r.model.id}`}>{nameWithLength(r.model)}</a>
                </span>
              ))}
              {m.racked > 0 && ` · ${m.racked.toLocaleString('en-IE')} built into racks, which go out with them`}
            </dd>
          </div>
        )}
        {m.dryHire && (
          <div className="wide">
            <dt>Whose</dt>
            <dd>
              Dry hire{m.supplier ? ` from ${m.supplier}` : ''}
              {m.hireDayCents !== null && `, ${valueLabel(m.hireDayCents)} a day`}
            </dd>
          </div>
        )}
        {money && !m.dryHire && <HireRates dayCents={view.money.productPrice(m.id)} />}
        <div>
          <dt>{m.dryHire ? 'To buy one' : 'Value of one'}</dt>
          <dd>{m.valueCents === null ? 'Not given' : valueLabel(m.valueCents)}</dd>
        </div>
        {money && !m.dryHire && (
          <div>
            <dt>Margin target</dt>
            <dd>{marginTargetWords(m.marginPct, view.money.quoting.marginTargetPct)}</dd>
          </div>
        )}
        <div className="wide">
          <dt>In all</dt>
          <dd>
            {m.total.toLocaleString('en-IE')}
            {m.tracking === 'serialised' &&
              m.countedTotal > 0 &&
              `: ${m.items.length.toLocaleString('en-IE')} labelled, ${m.countedTotal.toLocaleString('en-IE')} not yet`}
            {/* Apart from the total, and opening the ones it counts: "7 2 can't go out" read as 72 (audit, 5 November 2026, finding 37). */}
            {unusable > 0 && (
              <>
                {' · '}
                <a className="flag bad" href={`#stock/product/${encodeURIComponent(m.id)}/${m.tracking === 'serialised' && m.items.length > 0 ? 'items' : 'faults'}`}>
                  {unusable.toLocaleString('en-IE')} can't go out
                </a>
              </>
            )}
          </dd>
        </div>
        {m.tracking === 'serialised' && (
          <div className="wide">
            <dt>Testing</dt>
            <dd>{checksLabel(m)}</dd>
          </div>
        )}
      </dl>
      {m.notes && <p className="notes">{m.notes}</p>}
      <Refusal error={error} />
      {/* Changing the stock list is stock's (audit finding 9): a role without it reads it. */}
      {!mayChange ? (
        lookButton && <div className="actions">{lookButton}</div>
      ) : editing ? (
        <EditProduct m={m} w={w} view={view} onDone={() => setEditing(false)} />
      ) : removing ? (
        <Confirm question={`Remove ${m.name} from the stock list? Nothing is counted or labelled as it, so nothing else changes.`} yes="Remove it" loss onYes={remove} onNo={() => setRemoving(false)} />
      ) : mistaking ? (
        <Confirm
          question={`Mark ${m.name} as added by mistake? It leaves every list and count${hidden.length ? `, with its ${hidden.join(' and ')}` : ''}, and is kept only in the history. This can't be undone.`}
          yes="It was a mistake"
          loss
          onYes={mistake}
          onNo={() => setMistaking(false)}
        />
      ) : combining ? (
        <CombineWith m={m} view={view} onClose={() => setCombining(false)} />
      ) : colouring ? (
        <AnotherColour m={m} view={view} onClose={() => setColouring(false)} />
      ) : (
        <div className="actions">
          <button type="button" onClick={() => setEditing(true)}>
            Change details
          </button>
          {lookButton}
          {/* Done once to a product, if ever, and two of them lose it: one press further than Change details (audit of 3 December 2026, U4). */}
          <More
            items={[
              // The same thing in another colour (ADR 0247): not a rack, whose layout is its own.
              !m.isRack && { key: 'colour', label: 'Another colour…', onChoose: () => setColouring(true) },
              mayCombine && { key: 'combine', label: 'Combine with…', onChoose: () => setCombining(true) },
              removable ? { key: 'remove', label: 'Remove product', loss: true, onChoose: () => setRemoving(true) } : { key: 'mistake', label: 'Added by mistake', loss: true, onChoose: askMistake },
            ]}
          />
        </div>
      )}
      {/* Under the actions, so its details can still be changed by hand while Claude looks. */}
      {looking && !editing && (
        <ProductLookup
          key={m.id}
          m={m}
          view={view}
          mayChange={mayChange}
          onStay={() => setLookingAt(m.id)}
          onClose={(words) => {
            setLookingAt('')
            setSaved(words ?? '')
          }}
        />
      )}
      {saved && (
        <p className="hint" role="status">
          {saved}
        </p>
      )}
    </section>
  )
}

/** The jobs it's on from today on, soonest first, each with whether there's enough; the first few, then the rest on request. */
function OnJobs({ m, lines }: { m: ModelView; lines: readonly KitLineView[] }) {
  const today = useToday()
  const row = (l: KitLineView) => {
    const state = kitState(l, today)
    return (
      <li key={l.id}>
        <a className="job-row" href={`#jobs/${l.projectId}/kit`}>
          <div>
            <b>{l.job?.name ?? 'A job'}</b>
            <p>{forLabel(l)}</p>
            {state && <p className={`kit-note ${state.tone}`}>{state.text}</p>}
          </div>
          <div className="side">
            {l.job && <JobStatusPill status={l.job.status} pending={l.pending} />}
            <small>{l.qty.toLocaleString('en-IE')} needed</small>
          </div>
        </a>
      </li>
    )
  }
  return (
    <section className="card" aria-label="On jobs">
      <Heading icon="calendar">On jobs</Heading>
      <p className="hint">{m.total.toLocaleString('en-IE')} owned. Confirmed jobs hold them, and sent quotes for twice as long as their prices hold; enquiries, drafts and quotes past that are pencilled in.</p>
      {lines.length === 0 && <p className="empty">Not on any job coming up.</p>}
      <ul className="job-list">{lines.slice(0, 5).map(row)}</ul>
      {lines.length > 5 && (
        <details>
          <summary>{lines.length - 5} more</summary>
          <ul className="job-list">{lines.slice(5).map(row)}</ul>
        </details>
      )}
    </section>
  )
}

const every = (n: number) => (n === 1 ? 'every month' : `every ${n} months`)

/** "PAT every 12 months; thorough examination every 6 months", or "None". */
/**
 * What it hires out at, for the office (ADR 0222): its day price, and the week and month worked out from it, as a quote
 * charges them. Only the day price is set, on the price list.
 */
function HireRates({ dayCents }: { dayCents: number | undefined }) {
  const r = dayCents === undefined ? undefined : hireRates(dayCents)
  return (
    <div className="wide">
      <dt>To hire</dt>
      <dd>
        {r === undefined ? (
          <>
            No price yet · <a href="#jobs/money/prices">Price it</a>
          </>
        ) : r.day === 0 ? (
          <>
            {NO_CHARGE} · <a href="#jobs/money/prices">Change</a>
          </>
        ) : (
          <>
            {money(r.day)} a day · {money(r.week)} a week · {money(r.month)} a month
            <p className="hint">
              Out for the whole job: a week is charged as {WEEK_CHARGED_DAYS} days, a month as {MONTH_CHARGED_DAYS}. Set the day price on the{' '}
              <a href="#jobs/money/prices">price list</a>.
            </p>
          </>
        )}
      </dd>
    </div>
  )
}

function checksLabel(m: ModelView): string {
  const parts = [m.patMonths && `PAT ${every(m.patMonths)}`, m.liftingMonths && `thorough examination ${every(m.liftingMonths)}`, m.functionMonths && `function test ${every(m.functionMonths)}`, m.functionAfterJob && 'function test after every job'].filter(Boolean) as string[]
  if (parts.length === 0) return 'None'
  const text = parts.join('; ')
  return text[0]!.toUpperCase() + text.slice(1)
}

/** A number of months typed in: null for blank (never), NaN when it isn't one. */
function monthsTyped(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isInteger(n) && n >= 1 && n <= MAX_MONTHS ? n : NaN
}

/** A product's margin target in words (ADR 0188): its own, or the office's for every product, a day, of its value. */
function marginTargetWords(own: number | null | undefined, office: number | null | undefined) {
  if (own != null && own > (office ?? 0)) return `${own}% of its value a day`
  return office == null ? 'Not set' : `${office}% of its value a day, the office's`
}

/** The product form's boxes that go by another name in what's saved. */
const PRODUCT_BOXES = {
  value: 'valueCents',
  pat: 'patMonths',
  lifting: 'liftingMonths',
  function: 'functionMonths',
  afterJob: 'functionAfterJob',
  margin: 'marginPct',
  width: 'rackWidth',
  depth: 'depthMm',
  weight: 'weightKg',
  power: 'powerW',
  caseWidth: 'caseWidthMm',
  caseHeight: 'caseHeightMm',
  caseDepth: 'caseDepthMm',
  amps: 'powerLimitA',
  part: 'rackPart',
  length: 'lengthM',
  hire: 'hireDayCents',
}

/** The name a product's form keeps its unsaved typing under (typed.ts). */
const productForm = (id: string) => `product:${id}`

function EditProduct({ m, w, view, onDone: leave }: { m: ModelView; w: WarehouseView; view: View; onDone: () => void }) {
  const money = useAccess().can('money')
  const office = view.money.quoting.marginTargetPct ?? null
  const { f, setF, overtaken, seen, back, reset } = useBoxes('model.update', {
    name: m.name,
    aliases: m.aliases.join(', '),
    department: m.department,
    category: m.category,
    tracking: m.tracking,
    isCase: m.isCase,
    value: m.valueCents === null ? '' : euroText(m.valueCents),
    notes: m.notes,
    pat: m.patMonths === null ? '' : String(m.patMonths),
    lifting: m.liftingMonths === null ? '' : String(m.liftingMonths),
    function: m.functionMonths === null ? '' : String(m.functionMonths),
    afterJob: m.functionAfterJob,
    isRack: m.isRack,
    colour: m.colour ?? '',
    margin: pctText(m.marginPct),
    ...sizeTypedOf(m),
    ...whoseTypedOf(m),
    // What's typed is kept on the device until it's saved or cancelled (ADR 0380).
  }, { as: PRODUCT_BOXES, says: { department: (d) => DEPARTMENT_LABELS[d] } }, productForm(m.id))
  // Saved, or cancelled: nothing of it is kept.
  const onDone = () => {
    reset()
    leave()
  }
  const [openedWith] = useState(f.length)
  const cable = !(f.isRack && f.isCase) && asksLength(f.name, f.category, openedWith)
  const { run, error, refuse } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    const name = f.name.trim()
    if (!name) return
    const aliases = aliasesOf(f.aliases, name)
    if (aliases.length > MOST_ALIASES) return refuse(`Up to ${MOST_ALIASES} other names, please.`)
    if (aliases.some((a) => a.length > 100)) return refuse('Another name can be up to 100 letters.')
    const value = parseEuro(f.value)
    if (value.reason !== undefined) return refuse(value.reason)
    const valueCents = value.cents
    // Only ever above the office's target for every product (Colly, 18 November 2026; ADR 0188).
    const marginPct = pctTyped(f.margin)
    if (Number.isNaN(marginPct)) return refuse(MARGIN_TARGET_HINT)
    if (marginPct !== null && office !== null && marginPct <= office) return refuse(`A product's margin target is above the office's ${office}%. Leave it blank to take that.`)
    // What the server would turn down, said now.
    if (f.tracking === 'bulk' && m.tracking === 'serialised' && m.items.length > 0)
      return refuse(`${m.name} has ${plural(m.items.length, 'numbered item')}, so it can't be counted only. Retire them first.`)
    const holding = m.items.filter((a) => a.items.length > 0 || a.counted.length > 0).length
    if (!f.isCase && m.isCase && holding > 0)
      return refuse(`${plural(holding, 'case')} of ${m.name} ${holding === 1 ? 'has' : 'have'} kit in ${holding === 1 ? 'it' : 'them'}. Empty them first.`)
    const numbered = f.tracking === 'serialised'
    const patMonths = numbered ? monthsTyped(f.pat) : m.patMonths
    const liftingMonths = numbered ? monthsTyped(f.lifting) : m.liftingMonths
    const functionMonths = numbered ? monthsTyped(f.function) : m.functionMonths
    if (Number.isNaN(patMonths) || Number.isNaN(liftingMonths) || Number.isNaN(functionMonths)) return refuse(`How often is a whole number of months, from 1 to ${MAX_MONTHS}, or blank for never.`)
    const sized = sizeFrom(f, w.models, m.id, f.isRack && f.isCase && f.tracking === 'serialised')
    if (!sized.size) return refuse(sized.reason)
    const hue = colourFrom(f.colour)
    if (hue.reason !== undefined) return refuse(hue.reason)
    // A name, a length and a colour together make a product (ADR 0202, 0247): "XLR" 5 m long and "XLR" 10 m long are two.
    const taken = w.models.find((x) => x.id !== m.id && productNameKey(x) === productNameKey({ name, lengthM: sized.size.lengthM, colour: hue.colour }))
    if (taken) return refuse(`There's already a product called ${nameWithLength(taken)}.`)
    const owned = whoseFrom(f)
    if (!owned.whose) return refuse(owned.reason)
    if (owned.whose.dryHire && !m.dryHire && (m.items.length > 0 || m.countedTotal > 0))
      return refuse(`${m.name} has ${[m.items.length > 0 && plural(m.items.length, 'item'), m.countedTotal > 0 && `${m.countedTotal} counted`].filter(Boolean).join(' and ')} of our own, so it isn't dry hire only. Retire or count them away first.`)
    const isRack = f.isRack && f.isCase && numbered
    if (!isRack && m.isRack && (view.racks.of(m.id)?.slots.length ?? 0) > 0) return refuse(`${m.name} has a layout. Take everything out of it first.`)
    const inRacks = view.racks.using(m.id)
    if (isRack && !m.isRack && inRacks.length) return refuse(`${m.name} is in the layout of ${inRacks.map((r) => nameWithLength(r.model)).join(', ')}. Take it out of that first.`)
    // Only what changed, so two people changing different things both keep theirs.
    const next = {
      name,
      department: f.department,
      category: f.category.trim(),
      tracking: f.tracking,
      isCase: f.isCase,
      valueCents,
      notes: f.notes.trim(),
      patMonths,
      liftingMonths,
      functionMonths,
      functionAfterJob: numbered ? f.afterJob : m.functionAfterJob,
      isRack,
      colour: hue.colour,
      ...sized.size,
      ...(isRack ? { dryHire: false } : owned.whose),
    }
    const changes: Partial<CommandInput<'model.update'>> = {}
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] !== m[k]) (changes as Record<string, unknown>)[k] = next[k]
    if (aliases.join('\n') !== m.aliases.join('\n')) changes.aliases = aliases
    if (money && marginPct !== (m.marginPct ?? null)) changes.marginPct = marginPct
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (Object.keys(changes).length === 0) return onDone()
    void run(() => client.mutate('model.update', { id: m.id, ...changes }, seen)).then((ok) => ok && onDone())
  }
  const categories = [...new Set([...w.categories, ...CATEGORY_IDEAS])]
  return (
    <form className="grid-form" onSubmit={save}>
      <LeftTyped back={back} onStartAgain={reset} />
      <label className="wide">
        Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      </label>
      {cable && <LengthField name={f.name} length={f.length} onChange={(n) => setF({ ...f, ...n })} />}
      <label className="wide">
        Other names it goes by
        <input
          value={f.aliases}
          onChange={(e) => setF({ ...f, aliases: e.target.value })}
          placeholder="e.g. 58, Beta 58"
          autoComplete="off"
          aria-describedby="aliases-hint"
        />
        <small id="aliases-hint">What crew and job notes call it, with commas between. Adding kit to a job and Kit from the notes find it by these too.</small>
      </label>
      <label>
        Department
        <select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value as Department })}>
          {DEPARTMENTS.map((d) => (
            <option key={d} value={d}>
              {DEPARTMENT_LABELS[d]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Category <input list="edit-category-names" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
      </label>
      <ColourField name={f.name} colour={f.colour} models={w.models} onChange={(n) => setF({ ...f, ...n })} />
      <TrackingChoice tracking={f.tracking} isCase={f.isCase} onChange={(t) => setF({ ...f, ...t, isRack: f.isRack && t.isCase })} />
      {f.isCase && f.tracking === 'serialised' && (
        <label className="choice wide">
          <input type="checkbox" checked={f.isRack} onChange={(e) => setF({ ...f, isRack: e.target.checked })} />
          <span>
            <b>A rack</b>
            <small>Built up with kit that travels together, with a layout of what goes where. What's in one goes out with it, not on its own.</small>
          </span>
        </label>
      )}
      {!(f.isRack && f.isCase) && <WhoseFields f={f} onChange={(whose) => setF({ ...f, ...whose })} suppliers={suppliersOf(view)} />}
      <SizeFields f={f} onChange={(size) => setF({ ...f, ...size })} rack={f.isRack && f.isCase} lengthAbove={cable} />
      {f.tracking === 'serialised' && (
        <>
          <label>
            PAT every, in months
            <input
              inputMode="numeric"
              value={f.pat}
              placeholder={`Never, or e.g. ${INSPECTION_MONTHS.pat}`}
              onChange={(e) => setF({ ...f, pat: e.target.value })}
            />
          </label>
          <label>
            Thorough examination every, in months
            <input
              inputMode="numeric"
              value={f.lifting}
              placeholder={`Never, or e.g. ${INSPECTION_MONTHS.lifting}`}
              onChange={(e) => setF({ ...f, lifting: e.target.value })}
            />
          </label>
          <label>
            Function test every, in months
            <input
              inputMode="numeric"
              value={f.function}
              placeholder={`Never, or e.g. ${INSPECTION_MONTHS.function}`}
              onChange={(e) => setF({ ...f, function: e.target.value })}
            />
          </label>
          <p className="hint wide">
            Blank for never. PAT for anything that plugs in; a thorough examination for lifting gear such as hoists, chain and truss; a function test
            for kit that has to be checked it works, such as amps, desks, moving lights and screens.
          </p>
          <label className="choice wide">
            <input type="checkbox" checked={f.afterJob} onChange={(e) => setF({ ...f, afterJob: e.target.checked })} />
            <span>
              <b>Function test after every job</b>
              <small>
                Each item that comes back from a job, from now on, can't go out again until it passes one. For kit that takes a knock on the road, such as
                moving lights and screens.
              </small>
            </span>
          </label>
        </>
      )}
      <label className="wide">
        {f.dryHire ? 'To buy one, in euro' : 'Value of one, in euro'} <input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
      </label>
      {money && !f.dryHire && (
        <label className="wide">
          Margin target, a day{' '}
          <span className="with-unit">
            <input inputMode="decimal" value={f.margin} onChange={(e) => setF({ ...f, margin: e.target.value })} placeholder={office === null ? 'Not set' : String(office)} aria-describedby="margin-pct-hint" />%
          </span>
          <small id="margin-pct-hint">
            Of its value, for each day it's charged, when it should make more than {office === null ? "the office's target" : `the office's ${office}%`}. Blank takes the office's.
          </small>
        </label>
      )}
      <label className="wide">
        Notes <textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save product
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
      <datalist id="edit-category-names">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </form>
  )
}

/** The product's items, each on the one item row (UX sweep, 6 November 2026, move 3): where it's kept, and whether it's out, missing or can't go out. */
function Items({ m, view }: { m: ModelView; view: View }) {
  const mayAdd = useAccess().can('stock')
  return (
    <section className="card" aria-label="Items">
      <h2>Items</h2>
      {m.items.length === 0 && <Empty />}
      <ul className="item-list">
        {m.items.map((a) => (
          <li key={a.id}>
            <ItemRow view={view} a={a} product={false} />
          </li>
        ))}
      </ul>
      {m.retired.length > 0 && (
        <details>
          <summary>Retired ({m.retired.length})</summary>
          <ul className="item-list">
            {m.retired.map((a) => (
              <li key={a.id}>
                <ItemRow view={view} a={a} product={false} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {mayAdd && <AddItem m={m} w={view.warehouse} />}
    </section>
  )
}

function AddItem({ m, w }: { m: ModelView; w: WarehouseView }) {
  const [f, setF] = useState({ number: '', serial: '', where: m.counted.length === 1 ? whereText(m.counted[0]!, w) : '' })
  const [fromCount, setFromCount] = useState(true)
  const { run, error, refuse } = useAct()
  const { ask, question, asking } = useNewPlace(w)
  const [lastId, setLastId] = useState('')
  const numberField = useRef<HTMLInputElement>(null)
  const known = findWhere(f.where, w)
  const countedThere = known ? (m.counted.find((s) => s.id === stockId(m.id, known))?.qty ?? 0) : 0
  // The number it got, once the server has given it one.
  const last = lastId ? w.assets.get(lastId) : undefined

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const typed = f.number.trim()
    const number = (typed && normaliseNumber(typed)) || null
    if (typed && !number) return refuse(`“${typed}” isn't a Session Hire number: they're a code such as ${itemCode(productCode(m) || '0123', 4)}, or SH- and six digits.`)
    // A code names its product (ADR 0195), so it goes on no other.
    const owner = number && readCode(number) ? productOfCode(number, w) : undefined
    if (owner && owner.id !== m.id) return refuse(`${number} is a label for ${owner.name}, not ${m.name}.`)
    const other = number ? w.byNumber.get(number) : undefined
    if (number && other) {
      return refuse(
        other.number === number
          ? `${number} is already in use (${shownName(other.model) ?? 'another item'}).`
          : `${number} was used before (${shownName(other.model) ?? 'another item'}, now ${numberLabel(other)}), and a number is never used twice. Use another label.`
      )
    }
    const problem = whereProblem(f.where, w)
    if (problem) return refuse(problem)
    const id = newId()
    const one = countedThere > 0 && fromCount
    const go = () => {
      // Ready for the next label, in the same place; a refusal brings what was typed back, unless the next label has been typed since.
      const cleared = { ...f, number: '', serial: '' }
      setF(cleared)
      numberField.current?.focus()
      void run(async () => {
        const where = (await whereNamed(f.where, w)) ?? { placeId: null, caseId: null }
        await client.mutate('asset.add', { id, modelId: m.id, number, serial: f.serial.trim(), ...where, notes: '', fromCount: one })
      }).then((ok) => {
        if (ok) setLastId(id)
        else setF((now) => (now === cleared ? f : now))
      })
    }
    if (!ask(f.where, go)) go()
  }

  return (
    <form className="grid-form add-item" onSubmit={submit}>
      <h3 className="wide">Add an item</h3>
      <label className="wide">
        Number <span className="optional">(optional)</span>
        {/* A hint under the label, read as the field's description, not its name (UX sweep, 6 November 2026, move 5). */}
        <span className="hint" id="item-number-hint" aria-hidden="true">
          {productCode(m) ? `From its label; left empty, it takes its next code, ${productCode(m)}-….` : 'From its label; left empty, it takes the next free one.'}
        </span>
        <input
          ref={numberField}
          aria-describedby="item-number-hint"
          value={f.number}
          onChange={(e) => setF({ ...f, number: e.target.value })}
          autoComplete="off"
          autoCapitalize="characters"
          enterKeyHint="done"
          disabled={asking}
        />
      </label>
      <label>
        Serial <input value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} placeholder="The maker's, if any" autoComplete="off" disabled={asking} />
      </label>
      <label>
        Where it's kept{' '}
        <input list="where-choices" value={f.where} onChange={(e) => setF({ ...f, where: e.target.value })} placeholder="A place, or a case's number" disabled={asking} />
      </label>
      {countedThere > 0 && known && (
        <label className="wide tick">
          <input type="checkbox" checked={fromCount} onChange={(e) => setFromCount(e.target.checked)} />
          <span>
            One of the {countedThere.toLocaleString('en-IE')} counted {atLabel(known, w)}, not labelled until now
          </span>
        </label>
      )}
      <Refusal error={error} className="wide" />
      {last && !error && (
        <p className="added wide" role="status">
          {last.number ? (
            <>
              Added <a href={`#stock/item/${last.id}`}>{last.number}</a>.
            </>
          ) : (
            'Added. It gets its code when it syncs.'
          )}
        </p>
      )}
      {question ?? (
        <button type="submit" className="primary wide">
          Add item
        </button>
      )}
    </form>
  )
}

function Counted({ m, w }: { m: ModelView; w: WarehouseView }) {
  const numbered = m.tracking === 'serialised'
  // What a count or a move just did, said here, as a row counted to none or moved away goes.
  const [said, setSaid] = useState('')
  const mayCount = useAccess().can('stock')
  return (
    <section className="card" aria-label={numbered ? 'Not labelled yet' : 'Counted'}>
      <h2>{numbered ? 'Not labelled yet' : 'Counted'}</h2>
      {numbered && <p className="hint">How many are here but not labelled yet. Adding an item where some are counted takes one off.</p>}
      {m.counted.length === 0 && <Empty />}
      {m.counted.map((s) => (
        <CountRow key={s.id} s={s} w={w} onSaid={setSaid}>
          {whereLabel(s, w)}
        </CountRow>
      ))}
      <SavedLine text={said} />
      {mayCount && <NewCount m={m} w={w} onSaid={setSaid} />}
      <p className="hint">In all: {amountLabel(m)}.</p>
    </section>
  )
}

/** A count somewhere not counted before. */
function NewCount({ m, w, onSaid }: { m: ModelView; w: WarehouseView; onSaid: (text: string) => void }) {
  const [where, setWhere] = useState('')
  const [qty, setQty] = useState('')
  // A count that would replace one already made waits here until the office says so.
  const [asking, setAsking] = useState<{ n: number; already: number; at: string } | undefined>()
  const { run, error, refuse } = useAct()
  const place = useNewPlace(w)
  const save = (n: number) => {
    setAsking(undefined)
    onSaid('')
    // Said as typed: a place made just now isn't in this render's list yet.
    const known = findWhere(where, w)
    const at = known ? atLabel(known, w) : `at ${where.trim()}`
    void run(async () => {
      const dest = await whereNamed(where, w)
      if (!dest) throw new Error('Where are they?')
      await client.mutate('stock.set', { modelId: m.id, ...dest, qty: n })
    }).then((ok) => {
      if (!ok) return
      setWhere('')
      setQty('')
      onSaid(`Counted ${n.toLocaleString('en-IE')} × ${m.name} ${at}.`)
    })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(qty)
    if (!Number.isInteger(n) || n < 1 || n > MAX_QTY) return refuse('How many are there? A whole number, please.')
    const problem = whereProblem(where, w)
    if (problem) return refuse(problem)
    if (place.ask(where, () => save(n))) return
    const known = findWhere(where, w)
    const already = known && m.counted.find((s) => s.id === stockId(m.id, known))
    if (known && already) return setAsking({ n, already: already.qty, at: atLabel(known, w) })
    save(n)
  }
  const held = !!asking || place.asking
  return (
    <form className="grid-form" onSubmit={submit}>
      <h3 className="wide">Add a count</h3>
      <label>
        Counted at <input list="where-choices" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="A place, or a case's number" required disabled={held} />
      </label>
      <label>
        How many <input type="number" inputMode="numeric" min={1} max={MAX_QTY} value={qty} onChange={(e) => setQty(e.target.value)} required disabled={held} />
      </label>
      <Refusal error={error} className="wide" />
      {place.question ? (
        place.question
      ) : asking ? (
        <Confirm
          className="wide"
          question={`${asking.already.toLocaleString('en-IE')} are counted ${asking.at} already. Make it ${asking.n.toLocaleString('en-IE')}?`}
          yes={`Make it ${asking.n.toLocaleString('en-IE')}`}
          no="Leave the count"
          onYes={() => save(asking.n)}
          onNo={() => setAsking(undefined)}
        />
      ) : (
        <button type="submit" className="wide">
          Save count
        </button>
      )}
    </form>
  )
}

/** Added on Add products by someone who doesn't run the stock (ADR 0203): said at the top, with the one thing to do about it. */
function LookOver({ m }: { m: ModelView }) {
  const mayStock = useAccess().can('stock')
  const { run, error } = useAct()
  return (
    <div className="look-over" role="note">
      <p>
        <b>Added on Add products, not looked over yet.</b>{' '}
        {mayStock ? 'Check its details and change anything wrong, then say it looks right.' : 'Someone who runs the stock will look over it.'}
      </p>
      {mayStock && (
        <button type="button" onClick={() => void run(() => client.mutate('model.checked', { id: m.id }))}>
          Looks right
        </button>
      )}
      <Refusal error={error} />
    </div>
  )
}
