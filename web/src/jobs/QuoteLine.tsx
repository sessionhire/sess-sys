import { UnitBox } from '../UnitBox.tsx'
import {
  NO_CHARGE,
  dayLabel,
  daysWord,
  euroText,
  lineCents,
  money,
  parseEuro,
  pctWord,
  plural,
  STANDARD_VAT,
  VAT_LABELS,
  VAT_RATES,
  type MarginMark,
  type QuoteLine,
  type VatRate,
  PACKAGE_INCLUDES_LENGTH,
  SUPPLIER_LENGTH,
  type QuoteKitCheck,
  type QuoteMargin,
  type RmsCharge,
  type RmsLastCharged,
  RATE_LABELS,
  RATE_UNIT,
  lineSaving,
} from '@sh/shared'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Icon } from '../Icon.tsx'
import { CHARGE_LABELS, chargeOf, num, type Charge, type LineDraft, type LineFault, type LineField } from './lineDraft.ts'

/**
 * One line of a draft quote (ADR 0042, redrawn in ADR 0100): its row, its
 * editor, its cost and margin folded under it, what's short of its kit, what
 * it was last charged in Current RMS, and a discount on every line of a
 * department.
 */

export { UnitBox }

type PriceUnit = 'day' | 'week' | 'once'
/** What a line's price is for: a day's, a week's (ADR 0085), or once. */
const unitOf = (l: Pick<LineDraft, 'per' | 'rate'>): PriceUnit => (l.per === 'once' ? 'once' : l.rate ? RATE_UNIT[l.rate] : 'day')

/** Puts one discount on every line of a department, which each line can still change on its own. */
export function GroupDiscount({ group, onApply, onCancel, refuse }: { group: string; onApply: (off: string) => void; onCancel: () => void; refuse: (why: string) => void }) {
  const [off, setOff] = useState('')
  const apply = () => {
    const n = num(off.replace(/%$/, ''))
    if (!(n >= 0 && n <= 100 && Number.isInteger(n * 10))) return refuse('A discount is a percentage from 0 to 100, such as 30 or 12.5.')
    onApply(n ? String(n) : '')
    setOff('')
  }
  return (
    <div className="group-discount">
      <label>
        Discount every {group} line
        <UnitBox unit="%">
          <input
            inputMode="decimal"
            value={off}
            onChange={(e) => setOff(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                apply()
              }
            }}
            aria-label={`Discount on every ${group} line, %`}
            autoFocus
          />
        </UnitBox>
      </label>
      <button type="button" onClick={apply} disabled={!off.trim()}>
        Apply
      </button>
      <button type="button" className="link quiet" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

/** "4 × €45.00 a day × 3 days", "12 × €55.00 a week × 1 week", "€150.00 once", with a line's discount after. */
export function chargeWords(r: QuoteLine, prices = true) {
  // Given at no charge on purpose (audit of the quote flow, 8 November 2026, finding 1).
  if (r.included) return r.qty === 1 ? NO_CHARGE : `${r.qty}, ${NO_CHARGE.toLowerCase()}`
  // Without its price each (ADR 0295): how many, for how long, and any discount, the amount saying what it comes to.
  if (!prices) {
    const less = r.discountPct ? `, less ${pctWord(r.discountPct)}` : ''
    if (r.per === 'once') return `${r.qty === 1 ? 'Once' : `${r.qty}, once`}${less}`
    if (r.rate === 'weekly') return `${r.qty} × ${r.days} week${r.days === 1 ? '' : 's'}${less}`
    return `${r.qty} × ${daysWord(r.days)}${less}`
  }
  const each = r.unitCents ? money(r.unitCents) : 'no price'
  const off = r.discountPct ? `, less ${pctWord(r.discountPct)}` : ''
  if (r.per === 'once') return `${r.qty === 1 ? '' : `${r.qty} × `}${each} once${off}`
  if (r.rate === 'weekly') return `${r.qty} × ${each} a week × ${r.days} week${r.days === 1 ? '' : 's'}${off}`
  const rule = (r.rate === 'week3' || r.rate === 'month8') && r.out !== undefined && r.out !== r.days ? ` (${daysWord(r.out)} out, ${RATE_LABELS[r.rate]})` : ''
  return `${r.qty} × ${each} a day × ${daysWord(r.days)}${rule}${off}`
}

/** A line's margin (ADR 0089): what it's charged, after its own discount, less what it costs; undefined while its cost isn't known. */
export const lineMargin = (l: QuoteLine, cost: number | undefined) => (cost === undefined ? undefined : lineCents(l) - cost)

/** "Margin €3,400.00, 62%", with the lines whose cost isn't known yet unless told not to: on the screen only, never printed. */
export function MarginWords({ margin, unknown = true, label = 'Margin' }: { margin: QuoteMargin; unknown?: boolean; label?: string }) {
  return (
    <span className={`margin-words${margin.margin < 0 ? ' bad' : ''}`}>
      {label} <b>{money(margin.margin)}</b>
      {margin.pct !== null && `, ${pctWord(margin.pct)}`}
      {unknown && margin.unknown > 0 && <small> ({plural(margin.unknown, 'line')} with no cost yet)</small>}
      {/* Said, so a quote of our own kit doesn't read 100% as if that were the truth (finding 19 of the quote flow audit). */}
      {margin.ownUncosted && (
        <small>
          {' · '}
          <a href="#admin/company/own-kit">own kit not costed</a>
        </small>
      )}
    </span>
  )
}

/** What a line wants that there isn't enough of on the job's days: the product itself, or a package's pieces. */
export function linesShort(l: QuoteLine, checks: ReadonlyMap<string, QuoteKitCheck>, items: readonly { modelId: string }[] | undefined): QuoteKitCheck[] {
  if (l.kind !== 'kit') return []
  const ids = l.modelId ? [l.modelId] : l.packageId ? (items ?? []).map((i) => i.modelId) : []
  return ids.map((id) => checks.get(id)).filter((c): c is QuoteKitCheck => !!c && c.short > 0)
}

/**
 * Whether there's enough of a kit line's product on the job's days (ADR 0089), under the line: said only when it's
 * short, or would be if pencilled jobs went ahead, unless the line is open. Short, it offers to hire in what's short.
 */
export function KitNote(p: {
  l: QuoteLine
  checks: ReadonlyMap<string, QuoteKitCheck>
  items: readonly { modelId: string; qty: number }[] | undefined
  names: (modelId: string) => string | undefined
  onHire?: (n: number) => void
  full: boolean
  /** The job's days, so a day short around them says it's the prep or return day the kit is held for (audit, 5 November 2026, finding 89). */
  span?: { start: string; end: string }
}) {
  const { l, checks } = p
  const on = (d: string) =>
    p.span && d < p.span.start ? `${dayLabel(d)}, before the job, while it's prepped` : p.span && d > p.span.end ? `${dayLabel(d)}, after the job, while it comes back` : dayLabel(d)
  if (l.kind !== 'kit') return null
  if (!l.modelId) {
    const short = linesShort(l, checks, p.items)
    if (!short.length) return null
    return (
      <p className="kit-note warn-line">
        Short: {short.map((c) => `${c.short} × ${p.names(c.modelId) ?? 'a product'} on ${on(c.shortDay!)}`).join('; ')}. Hire them in, or quote fewer.
      </p>
    )
  }
  const c = checks.get(l.modelId)
  if (!c) return null
  const others = (o: QuoteKitCheck['others']) => o.slice(0, 2).map((x) => `${x.name} has ${x.qty}`).join(', ')
  if (c.short > 0) {
    const own = l.qty - (l.subhireQty ?? 0)
    return (
      <p className="kit-note warn-line">
        Short by {c.short} on {on(c.shortDay!)}
        {c.wanted > own ? `, across the quote's ${c.wanted}` : ''}
        {c.others.length ? `: ${others(c.others)} out` : ''}.{' '}
        {p.onHire && own > 0 && (
          <button type="button" className="link" onClick={() => p.onHire!(Math.min(c.short, own))}>
            Hire {Math.min(c.short, own)} in
          </button>
        )}
      </p>
    )
  }
  if (c.ifPencilled > 0) {
    // A maybe, said quietly: amber is kept for a real shortfall.
    const names = c.others.filter((o) => !o.held).map((o) => o.name).slice(0, 2)
    return (
      <p className="kit-note hint">
        Enough, unless {names.join(' and ') || 'the jobs pencilled in'} {names.length === 1 ? 'goes' : 'go'} ahead: then {c.ifPencilled} short on {on(c.pencilledDay!)}.
      </p>
    )
  }
  return p.full ? <p className="kit-note hint">Enough on the job's days: {c.wanted} of the {c.owned} we have.</p> : null
}

/** What a line costs us, in a few words for the cost fold's summary, so it says what's inside before it's opened. */
function costWords(l: LineDraft, r: QuoteLine | undefined, cost: number | undefined, typed: boolean) {
  const hired = r?.subhireQty ?? 0
  if (l.kind === 'kit') {
    if (hired) return `${hired} hired in${r?.supplier ? ` from ${r.supplier}` : ''}, ${cost === undefined ? 'no cost yet' : money(cost)}`
    return typed && cost !== undefined ? `Costs us ${money(cost)}` : 'Our own kit, costs nothing'
  }
  if (l.kind === 'crew') return cost === undefined ? 'No one booked at a rate yet' : typed ? `Costs us ${money(cost)}` : `${money(cost)} at the booked rate`
  return cost === undefined ? 'No cost yet' : `Costs us ${money(cost)}`
}

/**
 * The cost side of a line (ADR 0089), never printed, folded under it: how many are hired in and who from for kit, and
 * what the line costs us, set against its price. The fold's summary says what it holds. It opens on its own where the
 * cost is the point: transport and other typed lines, anything hired in, a cost typed, or a press on "no cost yet".
 */
export function CostFields({
  l,
  n,
  r,
  cost,
  boss,
  suppliers,
  set,
  wantOpen,
  left,
  mark,
  problem,
  agreed,
}: {
  l: LineDraft
  n: number
  r: QuoteLine | undefined
  cost: number | undefined
  boss: boolean
  suppliers: readonly string[]
  set: (c: Partial<LineDraft>) => void
  wantOpen: boolean
  left: (f: LineField) => () => void
  mark: (f: LineField) => Record<string, unknown>
  problem: ReactNode
  /** What the job's order to the supplier agreed for the hired-in part (ADR 0254), to use as the cost. */
  agreed?: { cents: number; from: string } | undefined
}) {
  const listId = useId()
  const typed = l.cost.trim() !== ''
  const worked = r && !typed ? cost : undefined
  const hiring = l.subhire.trim() !== '' && l.subhire.trim() !== '0'
  const [open, setOpen] = useState(() => wantOpen || l.kind === 'other' || hiring || typed)
  useEffect(() => {
    if (hiring || wantOpen) setOpen(true)
  }, [hiring, wantOpen])
  const m = r && boss ? lineMargin(r, cost) : undefined
  return (
    <details className="line-cost" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="next" className="chevron" />
        <b>{boss ? 'Cost and margin' : 'Cost'}</b>
        <small>Not printed</small>
        <span className={`words${m !== undefined && m < 0 ? ' bad' : ''}`}>
          {costWords(l, r, cost, typed)}
          {boss && ` · ${m === undefined ? 'margin not known' : `makes ${money(m)}`}`}
        </span>
      </summary>
      <div className="cost-fields">
        {l.kind === 'kit' && (
          <>
            <label>
              Hired in
              <input inputMode="numeric" value={l.subhire} onChange={(e) => set({ subhire: e.target.value })} placeholder="None" aria-label={`Line ${n}: hired in`} onBlur={left('subhire')} {...mark('subhire')} />
            </label>
            {hiring && (
              <label className="supplier">
                From
                <input list={listId} value={l.supplier} onChange={(e) => set({ supplier: e.target.value })} maxLength={SUPPLIER_LENGTH} placeholder="Who we hire them from" aria-label={`Line ${n}: supplier`} />
                <datalist id={listId}>
                  {suppliers.map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </label>
            )}
          </>
        )}
        <label>
          Costs us
          <UnitBox unit="€" before>
            <input inputMode="decimal" value={l.cost} onChange={(e) => set({ cost: e.target.value })} placeholder={worked !== undefined ? euroText(worked) : ''} aria-label={`Line ${n}: costs us`} onBlur={left('cost')} {...mark('cost')} />
          </UnitBox>
          {typed && <small>As typed. Clear it to work it out again.</small>}
          {/* The box takes the whole cost of what's hired in, which the price of one read as a far better margin (audit of 22 December 2026, small ones). */}
          {l.kind === 'kit' && hiring && Number(l.subhire) > 1 && <small>The total for all {l.subhire.trim()} hired in, for the whole hire: not the price of one.</small>}
        </label>
        {l.kind === 'kit' && hiring && agreed && l.cost.trim() !== euroText(agreed.cents) && (
          <button type="button" className="link agreed" onClick={() => set({ cost: euroText(agreed.cents) })}>
            Use {money(agreed.cents)}, agreed on {agreed.from}
          </button>
        )}
      </div>
      {problem}
    </details>
  )
}

/**
 * A line, shut: what it is, its four everyday numbers to change in place (how many, days, price, discount), what it
 * comes to, and the pencil that opens it for everything else. Words-only lines have no numbers, so the whole row opens.
 */
/** What a discount box's colour says (ADR 0188), for its tooltip and a screen reader. */
const MARGIN_WORDS: Record<MarginMark, string> = {
  good: 'Makes its margin target',
  short: 'Between half and all of its margin target',
  bad: 'Under half its margin target',
}

export function LineSummary({
  l,
  n,
  done,
  onOpen,
  focus,
  total,
  included,
  heads,
  set,
  fault,
  left,
  onLeave,
  margin,
}: {
  l: LineDraft
  n: number
  done: QuoteLine | undefined
  onOpen: () => void
  focus: boolean
  /** A package's line with its kit under it (ADR 0116): what they come to together, and that its price is theirs. */
  total?: number | undefined
  heads?: boolean
  /** Kit in a package priced as a whole: no price of its own wanted. */
  included?: boolean
  /** Changes a number in place, as the open line would. */
  set: (c: Partial<LineDraft>) => void
  fault?: LineFault | undefined
  /** Whether the line has been left, so a fault in one of its numbers may show (design system rule 18). */
  left: boolean
  onLeave: () => void
  /** How its margin stands against its product's target (ADR 0188), shown on the discount box. */
  margin?: MarginMark | undefined
}) {
  const pid = useId()
  const unpriced = done !== undefined && done.unitCents === 0 && !included && !done.included && !done.words && !(heads && l.packageId)
  // Words only (ADR 0128): printed as written, with nothing to count.
  if (l.words)
    return (
      <button type="button" className={`quote-line-shut words${done === undefined ? ' needs' : ''}`} onClick={onOpen} autoFocus={focus} aria-label={`Line ${n}: ${l.what || 'no words yet'}, change it`}>
        <span className="what">{l.what || 'No words yet'}</span>
        <span className="how">Words on the quote</span>
        <span className="amount" />
        <Icon name="edit" className="opener" />
      </button>
    )
  const quick: LineField[] = ['qty', 'days', 'out', 'price', 'discount']
  const shown = fault !== undefined && left && quick.includes(fault.field)
  const mark = (f: LineField) => (shown && fault.field === f ? { 'aria-invalid': true, 'aria-describedby': pid } : {})
  const unit = unitOf(l)
  const dayField: 'days' | 'out' = l.rate ? 'out' : 'days'
  const dayCount = num(l[dayField])
  const priced = !l.included && !included
  return (
    <>
      <div
        className={`quote-line-shut quick${done === undefined || unpriced ? ' needs' : ''}`}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onLeave()
        }}
      >
        {/* The name opens the line too, for a pointer; the pencil is the way for a keyboard or a screen reader. */}
        <span className="what" onClick={onOpen}>
          {l.what || 'Not named yet'}
          {l.includes && <small className="includes">{l.includes}</small>}
        </span>
        <span className="quick-fields">
          <UnitBox unit="×" before>
            <input inputMode="numeric" enterKeyHint="done" value={l.qty} onChange={(e) => set({ qty: e.target.value })} aria-label={`Line ${n}: how many`} {...mark('qty')} />
          </UnitBox>
          {l.per === 'once' ? (
            <span className="quick-gap" />
          ) : (
            <UnitBox unit={dayCount === 1 ? 'day' : 'days'}>
              <input
                inputMode="decimal"
                enterKeyHint="done"
                value={l[dayField]}
                onChange={(e) => set(l.rate ? { out: e.target.value } : { days: e.target.value })}
                aria-label={l.rate ? `Line ${n}: days out` : `Line ${n}: days charged`}
                {...mark(dayField)}
              />
            </UnitBox>
          )}
          {priced ? (
            <UnitBox unit="€" before needs={unpriced}>
              <input
                inputMode="decimal"
                enterKeyHint="done"
                value={l.price}
                onChange={(e) => set({ price: e.target.value })}
                placeholder="0"
                aria-label={`Line ${n}: price, ${unit === 'once' ? 'once' : `a ${unit}`}`}
                title={unit === 'once' ? 'Price, once' : `Price a ${unit}`}
                {...mark('price')}
              />
            </UnitBox>
          ) : (
            <span className="quick-gap" />
          )}
          {priced ? (
            <UnitBox unit="%" tone={margin} title={margin ? MARGIN_WORDS[margin] : undefined}>
              <input inputMode="decimal" enterKeyHint="done" value={l.discount} onChange={(e) => set({ discount: e.target.value })} placeholder="0" aria-label={`Line ${n}: discount, %`} {...mark('discount')} {...(margin ? { 'aria-description': MARGIN_WORDS[margin] } : {})} />
            </UnitBox>
          ) : (
            <span className="quick-gap" />
          )}
        </span>
        <span className="amount">
          {done === undefined ? '–' : included ? 'Included' : done.included ? NO_CHARGE : money(total ?? lineCents(done))}
          {/* A package's own notes stay with what it comes to: priced by its kit, or what its price saves on its items (ADR 0116). */}
          {heads && l.packageId && done !== undefined && !done.unitCents && <small>at its kit’s prices</small>}
          {done && lineSaving(done) > 0 && <small className="package-saving">{money(lineSaving(done))} off its items</small>}
        </span>
        <button type="button" className="icon-button opener" onClick={onOpen} autoFocus={focus} aria-label={`Line ${n}: ${l.what || 'not named yet'}, change it`}>
          <Icon name="edit" />
        </button>
      </div>
      {shown && (
        <p className="line-problem" id={pid}>
          {fault.why}
        </p>
      )}
    </>
  )
}

/**
 * An LED screen's own line (ADR 0207): its size and how it stands, the panels it's made of, and what its kit comes to.
 * The whole row opens the builder, which is where a screen is changed: its counts are worked out from its size, so
 * there is nothing on this line to type, and How many of it is the builder's too, since two screens take twice the kit.
 */
export function ScreenRow({ l, n, total, onOpen }: { l: LineDraft; n: number; total: number | undefined; onOpen: () => void }) {
  const name = `${num(l.qty) > 1 ? `${l.qty} × ` : ''}${l.what}`
  return (
    <button type="button" className="quote-line-shut screen-head" data-screen-head={l.id} onClick={onOpen} aria-haspopup="dialog" aria-label={`Line ${n}: ${name}, change the screen`}>
      <span className="what">{name}</span>
      <span className="how">{l.includes}</span>
      <span className="amount">
        {total === undefined ? '–' : money(total)}
        <small>at its kit’s prices</small>
      </span>
      <Icon name="edit" className="opener" />
    </button>
  )
}

/**
 * A line open to change: what it is across the top, its numbers in one row (two on a phone), what it comes to, then
 * what's short, what it was last charged, and the cost fold. A field's fault shows once that field, or the line, has
 * been left (design system rule 18), beside its cause, and goes the moment it's put right.
 */
export function LineEditor(p: {
  l: LineDraft
  n: number
  done: QuoteLine | undefined
  fault: LineFault | undefined
  /** Whether the line has been left since it was opened or added, so its fault may show wherever it is. */
  left: boolean
  focus: 'what' | 'price'
  set: (c: Partial<LineDraft>) => void
  onRemove: () => void
  onDone: () => void
  onLeave: () => void
  kit: ReactNode
  last: ReactNode
  cost: number | undefined
  boss: boolean
  suppliers: readonly string[]
  /** What the job's order to the supplier agreed for the hired-in part (ADR 0254). */
  agreed?: { cents: number; from: string } | undefined
  wantCost: boolean
  /** No price of its own wanted: a package's line priced by its kit, or kit in a package priced as a whole (ADR 0116). */
  included?: boolean
  /** The quote's groups, to pick one or type a new (ADR 0128); none for a line in a package, which goes with its line. */
  groups?: readonly string[]
  /** Moving it up or down its group (ADR 0128), where it can go. */
  onMove?: { up?: (() => void) | undefined; down?: (() => void) | undefined }
  /** Opens its product's page in a sheet over the quote, for a line that's a product in the catalogue. */
  onProduct?: (() => void) | undefined
  /** Asks for another product to put in its place (ADR 0245, step 4), for a product's own line. */
  onSwap?: (() => void) | undefined
}) {
  const { l, n, done, fault, set, onRemove, onDone } = p
  const groupId = useId()
  const [vatOpen, setVatOpen] = useState(false)
  const [leftFields, setLeftFields] = useState<ReadonlySet<LineField>>(() => new Set())
  const leave = (f: LineField) => () => setLeftFields((s) => (s.has(f) ? s : new Set(s).add(f)))
  const pid = useId()
  // Said once the line has been left, or once the field has, if something was typed in it: a field skipped over isn't
  // faulted for being empty until the line is done with (Baymard, inline validation).
  const typedIn: Record<LineField, string> = { what: l.what, price: l.price, qty: l.qty, out: l.out, days: l.days, discount: l.discount, subhire: l.subhire, cost: l.cost }
  const shown = fault !== undefined && (p.left || (leftFields.has(fault.field) && typedIn[fault.field].trim() !== ''))
  const mark = (f: LineField) => (shown && fault.field === f ? { 'aria-invalid': true, 'aria-describedby': pid } : {})
  const problem = (fields: LineField[]) =>
    shown && fields.includes(fault.field) ? (
      <p className="line-problem" id={pid}>
        {fault.why}
      </p>
    ) : null
  const unpriced = done !== undefined && done.unitCents === 0 && !p.included && !l.included
  // What the price is for, in the field (audit, 5 November 2026, finding 23): a day's, a week's, or once. Moved between a day's and
  // a week's, the same number means seven times more or less, so it's said under the line until the price is changed.
  const unit = unitOf(l)
  const [wasUnit, setWasUnit] = useState<{ price: string; unit: PriceUnit }>()
  const unitMoved = wasUnit && wasUnit.unit !== unit && wasUnit.price === l.price && l.price.trim() !== '' ? wasUnit : undefined
  return (
    <div
      className={`quote-line${unpriced ? ' unpriced' : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) p.onLeave()
      }}
    >
      <label className="what">
        {l.words ? 'Words' : 'What'}
        <input
          value={l.what}
          onChange={(e) => set({ what: e.target.value })}
          maxLength={200}
          aria-label={l.words ? `Line ${n}: words` : `Line ${n}: what`}
          placeholder={l.words ? 'e.g. All cabling and power included' : undefined}
          autoFocus={p.focus === 'what'}
          onBlur={leave('what')}
          {...mark('what')}
        />
      </label>
      {problem(['what'])}
      {(p.onProduct || p.onSwap) && (
        <p className="line-product">
          {p.onProduct && (
            <button type="button" className="link" onClick={p.onProduct} aria-haspopup="dialog" aria-label={`Line ${n}: open its product page`}>
              Product page
            </button>
          )}
          {p.onSwap && (
            <button type="button" className="link" onClick={p.onSwap} aria-label={`Line ${n}: swap it for another product`}>
              Swap product
            </button>
          )}
        </p>
      )}
      {p.groups && (
        <label className="what group-field">
          Under
          <input value={l.group} onChange={(e) => set({ group: e.target.value.slice(0, 60) })} list={groupId} maxLength={60} placeholder={l.kind === 'crew' ? 'Crew' : l.kind === 'other' ? 'Other' : 'Kit'} aria-label={`Line ${n}: the group it's under`} />
          <datalist id={groupId}>
            {p.groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
      )}
      {l.packageId !== null && !l.words && (
        <label className="what">
          It includes
          <input value={l.includes} onChange={(e) => set({ includes: e.target.value })} maxLength={PACKAGE_INCLUDES_LENGTH} aria-label={`Line ${n}: includes`} />
        </label>
      )}
      {!l.words && (
      <div className="numbers">
        <label className="qty">
          How many
          <input inputMode="numeric" value={l.qty} onChange={(e) => set({ qty: e.target.value })} aria-label={`Line ${n}: how many`} onBlur={leave('qty')} {...mark('qty')} />
        </label>
        {l.per === 'once' ? null : l.rate ? (
          <label className="days">
            Days out
            <input inputMode="decimal" value={l.out} onChange={(e) => set({ out: e.target.value })} aria-label={`Line ${n}: days out`} onBlur={leave('out')} {...mark('out')} />
          </label>
        ) : (
          <label className="days">
            Days
            <input inputMode="decimal" value={l.days} onChange={(e) => set({ days: e.target.value })} aria-label={`Line ${n}: days charged`} onBlur={leave('days')} {...mark('days')} />
          </label>
        )}
        {l.included ? (
          <span className={`price included-cell${l.per === 'once' ? ' wide' : ''}`}>
            Price
            <span className="included-word">
              {NO_CHARGE}{' '}
              <button type="button" className="link" onClick={() => set({ included: false, price: '' })} aria-label={`Line ${n}: charge for it`} autoFocus={p.focus === 'price'}>
                Charge for it
              </button>
            </span>
          </span>
        ) : (
          <label className={`price${l.per === 'once' ? ' wide' : ''}`}>
            {unit === 'once' ? 'Price, € once' : `Price, € a ${unit}`}
            <UnitBox unit="€" before needs={unpriced}>
              <input inputMode="decimal" value={l.price} onChange={(e) => set({ price: e.target.value })} aria-label={`Line ${n}: price, ${unit === 'once' ? 'once' : `a ${unit}`}`} placeholder="0" autoFocus={p.focus === 'price'} onBlur={leave('price')} {...mark('price')} />
            </UnitBox>
          </label>
        )}
        <label className="charged">
          Charged
          <select
            value={chargeOf(l)}
            onChange={(e) => {
              const c = e.target.value as Charge
              if (!wasUnit || wasUnit.price !== l.price) setWasUnit({ price: l.price, unit })
              // Moving to a rule starts its days out from the days charged so far.
              set(c === 'once' ? { per: 'once' } : c === 'daily' ? { per: 'day', rate: null } : { per: 'day', rate: c, out: l.rate ? l.out : l.days })
            }}
            aria-label={`Line ${n}: charged`}
          >
            {(['month8', 'daily', 'week3', 'weekly', 'once'] as const).map((c) => (
              <option key={c} value={c}>
                {CHARGE_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="discount">
          Discount
          <UnitBox unit="%">
            <input inputMode="decimal" value={l.discount} onChange={(e) => set({ discount: e.target.value })} placeholder="None" aria-label={`Line ${n}: discount, %`} onBlur={leave('discount')} {...mark('discount')} />
          </UnitBox>
        </label>
        {vatOpen || l.vat !== STANDARD_VAT ? (
          <label className="vat">
            VAT
            <select value={l.vat} onChange={(e) => set({ vat: e.target.value as VatRate })} aria-label={`Line ${n}: VAT`}>
              {VAT_RATES.map((v) => (
                <option key={v} value={v}>
                  {VAT_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="vat vat-cell">
            VAT
            <button type="button" className="link" onClick={() => setVatOpen(true)} aria-label={`Line ${n}: VAT is 23%, change it`}>
              23%
            </button>
          </span>
        )}
        <span className="amount">
          {done === undefined ? '–' : l.included ? NO_CHARGE : money(lineCents(done))}
          {unpriced && (
            <small className="warn">
              Needs a price, or{' '}
              <button type="button" className="link" onClick={() => set({ included: true, price: '' })} aria-label={`Line ${n}: no charge`}>
                no charge
              </button>
            </small>
          )}
          {/* What the rule makes of the days out (ADR 0085), by what it comes to. */}
          {l.rate && l.per === 'day' && done !== undefined && <small>Charged {l.rate === 'weekly' ? `${done.days} week${done.days === 1 ? '' : 's'}` : daysWord(done.days)}</small>}
        </span>
      </div>
      )}
      {problem(['qty', 'out', 'days', 'price', 'discount'])}
      {unitMoved && (
        <p className="line-problem asks" role="status">
          Was €{unitMoved.price} {unitMoved.unit === 'once' ? 'once' : `a ${unitMoved.unit}`}, now €{l.price} {unit === 'once' ? 'once' : `a ${unit}`}: change the price?
        </p>
      )}
      {p.kit}
      {p.last}
      {!l.words && <CostFields l={l} n={n} r={done} cost={p.cost} boss={p.boss} suppliers={p.suppliers} set={set} wantOpen={p.wantCost} left={leave} mark={mark} problem={problem(['subhire', 'cost'])} agreed={p.agreed} />}
      <div className="line-actions">
        <button type="button" className="link quiet" onClick={onRemove} aria-label={`Remove line ${n}`}>
          Remove
        </button>
        {/* Put in the office's order (ADR 0128; finding 11): up or down its group, a press each, on a phone as on a desk. */}
        {p.onMove && (p.onMove.up || p.onMove.down) && (
          <span className="line-move">
            <button type="button" className="link quiet" onClick={p.onMove.up} disabled={!p.onMove.up} aria-label={`Move line ${n} up`}>
              Move up
            </button>
            <button type="button" className="link quiet" onClick={p.onMove.down} disabled={!p.onMove.down} aria-label={`Move line ${n} down`}>
              Move down
            </button>
          </span>
        )}
        <button type="button" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  )
}

/** The names a line goes by in Current RMS (ADR 0092): a product's own and its other names, a crew role without the phase, or what it says. */
export function rmsNames(l: Pick<LineDraft, 'kind' | 'what' | 'modelId'>, model: (id: string) => { name: string; aliases: readonly string[] } | undefined): string[] {
  const found = l.modelId ? model(l.modelId) : undefined
  if (found) return [found.name, ...found.aliases]
  const what = l.kind === 'crew' ? l.what.replace(/\s*\([^)]*\)\s*$/, '') : l.what
  return what.trim() ? [what] : []
}

export const lastOf = (last: RmsLastCharged, names: readonly string[]) => {
  for (const n of names) {
    const hit = last[n.trim().toLowerCase()]
    if (hit) return hit
  }
  return undefined
}

/** A day in Current RMS's past, with its year, since it may be years back. */
export const pastDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Dublin' })

const chargeLine = (c: RmsCharge) =>
  [
    `${money(c.priceCents)}${c.rate ? ` on the ${c.rate.toLowerCase()}` : ''}`,
    c.discountPct ? `${c.discountPct.toLocaleString('en-IE')}% off` : '',
    c.on ? pastDay(c.on) : '',
    `quote ${c.number}`,
  ]
    .filter(Boolean)
    .join(', ')

/** What a line was last charged in Current RMS (ADR 0092), to this client and to anyone, with a press to use the price. A hint only: nothing without signal. */
export function LastCharged({ found, n, price, onUse }: { found: RmsLastCharged[string] | undefined; n: number; price: string; onUse: (cents: number) => void }) {
  if (!found || (!found.client && !found.any)) return null
  const use = found.client ?? found.any!
  const already = parseEuro(price).cents === use.priceCents
  return (
    <div className="last-charged" aria-label={`Line ${n}: last charged in Current RMS`}>
      {found.client && (
        <p>
          Last charged to {found.client.client}: {chargeLine(found.client)}.
        </p>
      )}
      {found.any && found.any.opportunityId !== found.client?.opportunityId && (
        <p className="hint">
          {found.client ? 'Last to anyone' : 'Last charged'}: {chargeLine(found.any)}, {found.any.client}.
        </p>
      )}
      {!already && (
        <button type="button" className="link" onClick={() => onUse(use.priceCents)}>
          Use {money(use.priceCents)}
        </button>
      )}
    </div>
  )
}
