import {
  NO_CHARGE,
  clientTurns,
  pictureStands,
  agreedCost,
  behindRows,
  orderNumber,
  changesFromJob,
  linesBehind,
  reducedCharge,
  dayLabel,
  DEPARTMENT_LABELS,
  packageSaving,
  packageWorth,
  holdOf,
  kitPencilled,
  workDays,
  euroText,
  irishToday,
  linesByGroup,
  linesUnder,
  headsKit,
  accessoriesOf,
  accessoriesWith,
  usuallyWith,
  type Accessory,
  type ModelView,
  groupBands,
  orderGroups,
  moveLine,
  inRacks,
  lineCents,
  farAway,
  needsPrice,
  MAX_LINES,
  MOST_PACKAGE_ITEMS,
  type Department,
  money,
  clientShowsOf,
  type ClientShows,
  newId,
  parseEuro,
  pctWord,
  plural,
  DELIVERY_GROUP,
  quoteTotals,
  STANDARD_VAT,
  type JobView,
  type QuoteLine,
  type QuoteView,
  type View,
  DEFAULT_VALID_DAYS,
  depositCents,
  validUntil,
  quoteContact,
  venueLabel,
  spanLabel,
  paymentTermsLine,
  packageIncludes,
  extrasFor,
  deliveryFor,
  type DeliveryBy,
  type DeliveryTrips,
  travelSettingsOf,
  kindOf,
  type Pin,
  lineCostOf,
  quoteKit,
  kitFree,
  RATE_LABELS,
  ownKitUncosted,
  marginMark,
  marginTargetOf,
  quoteMargin,
  quoteWants,
  suggestionLine,
  type AskedLine,
  MOST_LAST_CHARGED_NAMES,
  draftBase,
  nameWithLength,
  shownName,
} from '@sh/shared'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Icon } from '../Icon.tsx'
import { ProductPicker } from '../ProductPicker.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { useLate } from '../useLate.ts'
import { GetFile } from '../GetFile.tsx'
import { useToday } from '../view.ts'
import { CrewNote } from './CrewNote.tsx'
import { glideTo } from '../glide.ts'
import { useUnderTop } from '../useUnderTop.ts'
import { usePhone } from '../foot.tsx'
import { MailOnQuote, useClaude, type Advice, type Offered } from './Claude.tsx'
import { FromPastGig } from './PastJobs.tsx'
import { useLastCharged } from './rms.ts'
import { QuotePill } from './QuoteStatus.tsx'
import { changeLine, checkLine, num, sameLine, toDraft, type LineDraft } from './lineDraft.ts'
import { matchKitToQuote } from './Kit.tsx'
import { GroupDiscount, KitNote, LastCharged, lastOf, LineEditor, linesShort, LineSummary, rmsNames, ScreenRow, UnitBox } from './QuoteLine.tsx'
import { OrderedList } from './BoardOrder.tsx'
import { Lines, Totals } from './QuoteSheet.tsx'
import { Amending } from './QuoteRecords.tsx'
import { ProductSheet } from '../stock/ProductSheet.tsx'
import { NewProductSheet } from '../stock/NewProductSheet.tsx'
import type { ScreenDraft } from './ScreenBuilder.tsx'
import { PixelMapButton } from './PixelMapButton.tsx'
import { ScreenSheet } from './ScreenSheet.tsx'
import { ScreenRoomSheet } from './ScreenRoomSheet.tsx'
import { DraftPicture } from './QuotePicture.tsx'
import { PICTURE_NOT_SHOWN, TURNS_SAID } from './quotePicture.ts'
import type { ScreenSet } from './screenLines.ts'
import { quoteEmailForm, SendQuote } from './QuoteEmail.tsx'
import { hasKept, keepTyped as keepOnDevice, keptOf } from '../typed.ts'
import { useHeldStrip } from './useHeldStrip.ts'
import { setDraftSend, takeAskToSend, useQuoteMode, type QuoteAdd, type QuoteMode } from './quoteSend.ts'
import { serverUrl } from '../server.ts'
import { useQuotesByEmailKnown } from '../MailboxCard.tsx'
import { PackageEditor, type PackageStart } from './Packages.tsx'
import { AddCrew, AddPackage, AddTransport, ACCOMMODATION_ROW, DELIVERY_ROW, DeliveryRow, JobChangesCard, transportWords, TRAVEL_GROUP, TRAVEL_ROW, TravelAndSubsistence, useJobChanged } from './QuoteAdd.tsx'

/**
 * A quote while it's a draft (ADR 0042, redrawn in ADR 0100): the lines as
 * rows that open one at a time to change, a readout of what it comes to that
 * stays in view with what needs a look, the terms and the sending beside
 * them, saving itself as it's typed, and marked sent when it goes to the
 * client.
 */

/** More lines than this on a phone, and the draft opens with its groups folded (finding 15 of the quote flow audit). */
const FOLD_FROM = 12

/**
 * Sent to the client, and so the job is quoted (ADR 0081): an enquiry moves on by itself, since that's all "quoted"
 * means. A job already confirmed, or stopped, stays as it is.
 */
async function markSent(id: string, job: JobView, on: string) {
  await client.mutate('quote.sent', { id, on })
  if (job.status === 'enquiry') await client.mutate('project.update', { id: job.id, status: 'quoted' })
}

/** How long the draft waits after the last key before it saves itself. */
const SAVE_AFTER_MS = 1_200

/**
 * What's typed on a draft that can't save yet (a line with nothing to say what it's for, a price that isn't one) is kept on
 * this device for the tab's life, as places.ts keeps scroll places, so going to another screen and coming back doesn't
 * lose it (audit, 20 October 2026, finding 27). Kept against the draft as it's saved: once that changes, from here or
 * another device, what was typed over the older one is let go. What can save saves itself, so nothing is kept for it.
 */
const TYPED_STORE = 'session-hire-quote-typed'
interface Typed {
  base: string
  lines: LineDraft[]
  meals: boolean
  /** Left out by a device from before accommodation (ADR 0156). */
  rooms?: boolean
  kmTyped: string
  /** Left out by a device from before delivery and collection (ADR 0201). */
  by?: DeliveryBy | null
  truck?: string
  trips?: DeliveryTrips | null
  /** Left out by a device from before delivery each day. */
  eachDay?: boolean
  discount: string
  agreed: string
  notes: string
  validFor: string
  deposit: string
  forName?: string
}
const baseOf = (q: QuoteView) =>
  JSON.stringify([q.lines, q.discountPct, q.agreedCents ?? null, q.notes, q.validDays ?? null, q.depositPct ?? null, q.mealsProvided ?? false, q.travelKm ?? null, q.forName ?? '', q.accommodationProvided ?? false, q.deliveryBy ?? null, q.deliveryCents ?? null, q.deliveryTrips ?? null, q.deliveryEachDay ?? false])
function readTyped(): Record<string, Typed> {
  try {
    return JSON.parse(sessionStorage.getItem(TYPED_STORE) ?? '{}') as Record<string, Typed>
  } catch {
    return {}
  }
}
function typedOf(q: QuoteView): Typed | undefined {
  const t = readTyped()[q.id]
  return t && t.base === baseOf(q) && Array.isArray(t.lines) ? t : undefined
}
function keepTyped(id: string, t: Typed | undefined) {
  const all = readTyped()
  if (!t && !(id in all)) return
  if (t) all[id] = t
  else delete all[id]
  try {
    sessionStorage.setItem(TYPED_STORE, JSON.stringify(all))
  } catch {
    // Storage that's off or full keeps it for as long as the quote stays open.
  }
}

/** A draft's terms as they're typed, to tell one changed here from one left as it was (ADR 0113). */
const termsText = (q: QuoteView) => ({
  meals: q.mealsProvided ?? false,
  rooms: q.accommodationProvided ?? false,
  kmTyped: q.travelKm == null ? '' : String(q.travelKm),
  by: q.deliveryBy ?? null,
  truck: q.deliveryCents == null ? '' : euroText(q.deliveryCents),
  trips: q.deliveryTrips ?? null,
  eachDay: q.deliveryEachDay ?? false,
  discount: q.discountPct ? String(q.discountPct) : '',
  agreed: q.agreedCents == null ? '' : euroText(q.agreedCents),
  notes: q.notes,
  validFor: String(q.validDays ?? DEFAULT_VALID_DAYS),
  deposit: q.depositPct ? String(q.depositPct) : '',
  forName: q.forName ?? '',
})

/**
 * The days the job works, which a line added on the quote is charged for until changed: each day of its phases, not the
 * gap between a build and a show (ADR 0126; audit of the quote flow, 8 November 2026, finding 9).
 */
const jobDays = (job: JobView) => workDays(job)

/** A package offered in Add kit (ADR 0129), told from a product by the start of its id. */
const PACKAGE_PICK = 'package:'
/** The LED screen builder, found in Add kit too (ADR 0207): no product's id. */
const SCREEN_PICK = 'screen:builder'

/** The fields of the terms that can be wrong, in the order their faults are said; `km` is the distance on the travel row. */
type TermKey = 'agreed' | 'km' | 'truck' | 'discount' | 'validFor' | 'deposit'
const TERM_KEYS: readonly TermKey[] = ['agreed', 'km', 'truck', 'discount', 'validFor', 'deposit']

/**
 * Two people on one draft (ADR 0113): the lines on this screen with the draft as it now stands taken in. `was` is the
 * draft as this device's typing began from: a line not touched here since takes the change, or goes if it was taken off;
 * one typed here is kept, and named in `clash` when it was changed elsewhere too; one added elsewhere goes in after the
 * line it followed there.
 */
function takeIn(lines: LineDraft[], was: QuoteView, q: QuoteView): { lines: LineDraft[]; clash: string[] } {
  // As saving reads it: a line typed here reads as the saved one when it would save as it.
  const same = (d: LineDraft, l: QuoteLine) => {
    const c = checkLine(d, 1)
    return !!c.line && sameLine(c.line, l)
  }
  const before = new Map(was.lines.filter((l) => !l.extra).map((l) => [l.id, l]))
  const now = q.lines.filter((l) => !l.extra)
  const theirs = new Map(now.map((l) => [l.id, l]))
  const here = new Set(lines.map((d) => d.id))
  const clash: string[] = []
  const next: LineDraft[] = []
  for (const d of lines) {
    const b = before.get(d.id)
    const t = theirs.get(d.id)
    if (!b) next.push(d) // added here, not saved yet
    else if (same(d, b)) {
      if (t) next.push(toDraft(t)) // untouched here: theirs, or gone if they took it off
    } else {
      next.push(d)
      if (t && !same(d, t) && !sameLine(t, b)) clash.push(d.what.trim() || 'A line')
    }
  }
  now.forEach((t, i) => {
    if (here.has(t.id) || before.has(t.id)) return
    const after = now.slice(0, i).reverse().find((x) => next.some((d) => d.id === x.id))
    next.splice(after ? next.findIndex((d) => d.id === after.id) + 1 : 0, 0, toDraft(t))
  })
  return { lines: next, clash }
}

export function Draft({ q, view, job, onPrint }: { q: QuoteView; view: View; job: JobView; onPrint: () => void }) {
  const today = useToday()
  const m = view.money
  const under = useUnderTop<HTMLFormElement>(true)
  // What was typed and couldn't save yet, when the quote was left (finding 27).
  const [kept] = useState(() => typedOf(q))
  // Travel and subsistence (ADR 0086) aren't typed: they're worked out below from the rest, so they're kept apart.
  const [lines, setLines] = useState<LineDraft[]>(() => kept?.lines ?? q.lines.filter((l) => !l.extra).map(toDraft))
  const [meals, setMeals] = useState(kept?.meals ?? q.mealsProvided ?? false)
  // The job puts the crew up (ADR 0156), so no accommodation is charged.
  const [rooms, setRooms] = useState(kept?.rooms ?? q.accommodationProvided ?? false)
  // Delivery and collection (ADR 0201): null until picked here, when the quote takes what the job starts on.
  const [deliveryBy, setDeliveryBy] = useState<DeliveryBy | null>(kept ? (kept.by ?? null) : (q.deliveryBy ?? null))
  const [trips, setTrips] = useState<DeliveryTrips | null>(kept ? (kept.trips ?? null) : (q.deliveryTrips ?? null))
  const [eachDay, setEachDay] = useState(kept?.eachDay ?? q.deliveryEachDay ?? false)
  const [truckTyped, setTruckTyped] = useState(kept?.truck ?? (q.deliveryCents == null ? '' : euroText(q.deliveryCents)))
  const [kmTyped, setKmTyped] = useState(kept?.kmTyped ?? (q.travelKm == null ? '' : String(q.travelKm)))
  const [discount, setDiscount] = useState(kept?.discount ?? (q.discountPct ? String(q.discountPct) : ''))
  // A price agreed for the whole (ADR 0085) stands in for the discount percentage while it's there.
  const [agreed, setAgreed] = useState(kept?.agreed ?? (q.agreedCents == null ? '' : euroText(q.agreedCents)))
  const [notes, setNotes] = useState(kept?.notes ?? q.notes)
  const [validFor, setValidFor] = useState(kept?.validFor ?? String(q.validDays ?? DEFAULT_VALID_DAYS))
  const [deposit, setDeposit] = useState(kept?.deposit ?? (q.depositPct ? String(q.depositPct) : ''))
  // Who at the client it's for (ADR 0128): one of their contacts, printed under the client's name.
  const [forName, setForName] = useState(kept?.forName ?? q.forName ?? '')
  const [kitDays, setKitDays] = useState('')
  const [kitDaysOpen, setKitDaysOpen] = useState(false)
  // The terms read as one line, Change opening them (ADR 0140, part 4): most quotes keep the client's usual discount and the
  // company's validity and deposit, so the fields wait folded rather than take the side of the quote every time.
  const [termsOpen, setTermsOpen] = useState(false)
  // The rarer ways to add (transport, words, a package, a line of something else) under More (ADR 0140, part 4).
  const [moreOpen, setMoreOpen] = useState(false)
  const [discounting, setDiscounting] = useState<string>()
  const [sentOn, setSentOn] = useState(today)
  // What already happened outside the app, opened to record its day: sent another way (email on), or accepted by phone.
  const [recording, setRecording] = useState<'sent' | 'accepted'>()
  const [acceptedOn, setAcceptedOn] = useState(today)
  // A line with no price goes to the client as €0.00: sending with one is asked first (audit, 5 November 2026, finding 26),
  // and so is anything else on the list of what to look at before it goes (research/quoting.md, feature 3).
  const [free, setFree] = useState<'mark' | 'email' | 'accept'>()
  // Sending by email (ADR 0101), once the office has turned it on: the compose box, or the quiet way to say it went another way.
  const emailKnown = useQuotesByEmailKnown(m)
  const canEmail = emailKnown ?? false
  // Open again when the email was left part written (ADR 0380).
  const [sending, setSending] = useState<'email' | undefined>(() => (hasKept(quoteEmailForm(q.id)) ? 'email' : undefined))
  // One row is open to change at a time, a line's or a worked-out one's; the rest read as a list, as they'll print.
  const [open, setOpen] = useState<string>()
  // Which field the open line starts on, and whether its cost fold is wanted open: set by whatever opened it.
  const [focusField, setFocusField] = useState<'what' | 'price'>('what')
  const [wantCost, setWantCost] = useState(false)
  // A line's product open in a sheet over the quote, beside the form rather than in it, so the product page's own forms aren't the quote's.
  const [looking, setLooking] = useState<string>()
  // A new product being made from Add kit, in a sheet as a product's page is (30 November 2026): named from what found nothing,
  // and how many were typed before it. Once made, it waits here until the view has it, then goes on the quote.
  const [making, setMaking] = useState<{ name: string; count?: number }>()
  const [made, setMade] = useState<{ id: string; count?: number }>()
  // The LED screen builder open in its sheet (ADR 0207): for a new screen, or the one whose line this is.
  const [screening, setScreening] = useState<{ was?: string; count?: number }>()
  // The quote's LED screens in the venue's 3D plan (ADR 0326), and the line they were asked for from.
  const [placing, setPlacing] = useState<{ line?: string }>()
  // What was typed of a new screen when the sheet was last shut without adding it, opened on again: kept on the device as any
  // form's unsaved typing is (ADR 0380), so leaving the quote or the page loading again doesn't lose it either.
  const screenForm = `screen:${q.id}`
  const [screenLeft] = useState(() => keptOf<ScreenDraft>(screenForm)?.typed)
  const keptScreen = useRef<ScreenDraft | undefined>(screenLeft)
  const keepScreen = (draft: ScreenDraft | undefined) => {
    keptScreen.current = draft
    keepOnDevice(screenForm, draft)
  }
  // The screen just put on the quote, or changed there: the page goes to its line and says what was done.
  const [landed, setLanded] = useState<{ id: string; title: string; body: string }>()
  // The line just shut, which keeps the focus so the keyboard carries on from it.
  const [shut, setShut] = useState<string>()
  const [removed, setRemoved] = useState<{ line: LineDraft; at: number; under: LineDraft[] }>()
  // A product's line being swapped for another (ADR 0245, step 4), and the last swap, to put back.
  const [swapping, setSwapping] = useState<string>()
  const [swapped, setSwapped] = useState<{ was: LineDraft; under: LineDraft[]; now: string }>()
  // The packages whose kit is shown under their line (ADR 0116); folded otherwise.
  const [shownSets, setShownSets] = useState<ReadonlySet<string>>(() => new Set())
  // A long draft on a phone opens with each group folded to its title and total, a tap to open (audit of the quote flow,
  // 8 November 2026, finding 15): checking a festival's quote is then a screen of groups, not eight of lines.
  // A group a line has been added to since opens, unless it's folded again by hand.
  const phone = usePhone()
  const [firstLines] = useState(() => q.lines.filter((l) => !l.extra))
  const [autoFolded] = useState<ReadonlySet<string>>(() => (phone && firstLines.length > FOLD_FROM ? new Set(linesByGroup(firstLines).map((g) => g.group)) : new Set()))
  const [foldedByHand, setFoldedByHand] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const fold = (group: string, shut: boolean) => setFoldedByHand((f) => new Map(f).set(group, shut))
  const isFolded = (group: string, groupLines: readonly LineDraft[]) =>
    foldedByHand.get(group) ?? (autoFolded.has(group) && groupLines.every((l) => firstLines.some((f) => f.id === l.id)))
  // Travel and subsistence, and delivery and collection, fold as the other groups do (Colly, 8 December 2026): shut when a
  // long draft opens folded, or by hand, and never while one of their rows is open.
  const isExtraFolded = (group: string, rows: readonly string[]) => (foldedByHand.get(group) ?? autoFolded.size > 0) && !rows.includes(open ?? '')
  const toggleSet = (id: string) =>
    setShownSets((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const [adding, setAddingTo] = useState<'kit' | 'crew' | 'package' | 'transport' | 'save-package' | 'past'>()
  // Kit lines added since Add kit was pressed, while its picker stays open for the next.
  const [kitPicks, setKitPicks] = useState(0)
  const setAdding = (to: typeof adding) => {
    setKitPicks(0)
    setAddingTo(to)
  }
  // A fault shows only once what holds it has been left (design system rule 18): a line left, or a terms field left. What
  // came back from the device's keeping was left when the screen was, so it shows at once.
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set(kept ? [...kept.lines.map((l) => l.id), ...TERM_KEYS] : []))
  const touch = (k: string) => setTouched((s) => (s.has(k) ? s : new Set(s).add(k)))
  const { run, error, refuse } = useAct()
  // How many of a product changing takes its accessories with it (ADR 0245).
  const set = (id: string, changes: Partial<LineDraft>) => setLines((ls) => changeLine(ls, id, changes))

  // Two people on one draft (ADR 0113). `opened` is the draft as this device's typing began from: when the draft changes
  // elsewhere, what wasn't touched here takes the change, and what was is kept, so neither person's work is lost. A line
  // changed on both keeps what's typed here, and says so. Saves carry `opened` so the server does the same.
  const opened = useRef(q)
  const [bothChanged, setBothChanged] = useState<string[]>([])
  // Told apart as the server tells them (ADR 0113), so the same draft read back with its fields in another order, as the
  // database gives them, isn't taken for a change.
  const drawn = JSON.stringify(draftBase(q))
  useEffect(() => {
    const was = opened.current
    if (JSON.stringify(draftBase(was)) === drawn) return
    opened.current = q
    // Taken in over what's on the screen now, not as it was when this was drawn: a key pressed between the two would
    // otherwise be put back as it was before it, and a line's Charged or discount lost as the server's answer came in.
    setLines((now) => takeIn(now, was, q).lines)
    const a = termsText(was)
    const z = termsText(q)
    const unless =
      <T,>(was: T, then: T) =>
      (now: T) =>
        now === was ? then : now
    setMeals(unless(a.meals, z.meals))
    setRooms(unless(a.rooms, !!z.rooms))
    setKmTyped(unless(a.kmTyped, z.kmTyped))
    setDeliveryBy(unless(a.by, z.by))
    setTruckTyped(unless(a.truck, z.truck))
    setTrips(unless(a.trips, z.trips))
    setEachDay(unless(!!a.eachDay, !!z.eachDay))
    setDiscount(unless(a.discount, z.discount))
    setAgreed(unless(a.agreed, z.agreed))
    setNotes((now) => (now.trim() === a.notes.trim() ? z.notes : now))
    setValidFor(unless(a.validFor, z.validFor))
    setDeposit(unless(a.deposit, z.deposit))
    setForName(unless(a.forName, z.forName))
    const clash = takeIn(lines, was, q).clash
    if (clash.length) setBothChanged(clash)
  }, [drawn])
  const openLine = (id: string | undefined, focus: 'what' | 'price' = 'what', cost = false) => {
    // An LED screen's own line is changed in its builder (ADR 0207): its counts are worked out, not typed.
    if (id && lines.some((l) => l.id === id && l.screen)) return setScreening({ was: id })
    if (id) bring('edit')
    if (open && open !== id) touch(open)
    setFocusField(focus)
    setWantCost(cost)
    setOpen(id)
  }
  const termIds = useId()
  const termRefs = useRef<Partial<Record<TermKey, HTMLInputElement | null>>>({})

  // What it comes to as typed, with anything not yet a number left out.
  const parsed = lines.map((l, i) => checkLine(l, i + 1))
  const faultAt = parsed.findIndex((c) => c.fault)
  const pct = num(discount)
  const pctOk = pct >= 0 && pct <= 100 && Number.isInteger(pct * 10)
  const good = parsed.flatMap((c) => (c.line ? [c.line] : []))
  const agreedRead = agreed.trim() ? parseEuro(agreed) : undefined
  const agreedCents = agreedRead?.cents ?? null
  const kmRead = kmTyped.trim() ? num(kmTyped) : null
  const truckRead = truckTyped.trim() ? parseEuro(truckTyped) : undefined
  const truckCents = truckRead?.reason ? (q.deliveryCents ?? null) : (truckRead?.cents ?? null)
  const kmOk = kmRead === null || (Number.isInteger(kmRead) && kmRead >= 0 && kmRead <= 2000)
  const extras = extrasFor({
    lines: good,
    settings: travelSettingsOf(m.quoting),
    pin: pinOf(job),
    typedKm: kmOk ? kmRead : null,
    mealsProvided: meals,
    accommodationProvided: rooms,
    ids: Object.fromEntries(q.lines.filter((l) => l.extra).map((l) => [l.extra!, l.id])),
    newId: useStableIds(),
  })
  // A dry hire's delivery (ADR 0183): a line priced by the km from the warehouse to the delivery address.
  const delivery = deliveryFor({
    job,
    venue: pinOf(job),
    warehouse: view.trackers.settings.home,
    price: { baseCents: m.quoting.deliveryBaseCents, baseKm: m.quoting.deliveryBaseKm, centsPerKm: m.quoting.deliveryCentsPerKm },
    by: deliveryBy,
    truckCents,
    trips,
    eachDay,
    days: jobDays(job),
    id: q.lines.find((l) => l.extra === 'delivery')?.id,
    newId: useStableIds(),
  })
  const worked = [...extras.lines, ...(delivery.line ? [delivery.line] : [])]
  const all = [...good, ...worked]
  const totals = quoteTotals({ lines: all, discountPct: pctOk ? pct : 0, agreedCents })
  const valid = num(validFor)
  const validOk = Number.isInteger(valid) && valid >= 1 && valid <= 365
  const dep = deposit.trim() ? num(deposit) : null
  const depOk = dep === null || (Number.isInteger(dep) && dep >= 1 && dep <= 100)
  const termProblems: Partial<Record<TermKey, string>> = {}
  if (agreedRead?.reason) termProblems.agreed = `The price agreed: ${agreedRead.reason}`
  else if (agreedCents !== null && agreedCents > totals.subtotal) termProblems.agreed = `The price agreed is more than the lines come to (${money(totals.subtotal)}). Agree a lower price, or change the lines.`
  if (truckRead?.reason) termProblems.truck = `The truck's price: ${truckRead.reason}`
  if (!kmOk) termProblems.km = 'The distance is a whole number of km from 0 to 2,000, or nothing to take it from the map.'
  if (!pctOk) termProblems.discount = 'A discount is a percentage from 0 to 100, such as 10 or 12.5.'
  if (!validOk) termProblems.validFor = 'Prices hold for a whole number of days from 1 to 365.'
  if (!depOk) termProblems.deposit = 'A deposit is a whole percentage from 1 to 100, such as 25 or 50, or nothing for none.'
  const termKey = TERM_KEYS.find((k) => termProblems[k])
  // The first thing that stops the draft saving, where it is, and whether it's been left so it may be said.
  const problem = parsed[faultAt]?.fault?.why ?? (termKey ? termProblems[termKey] : undefined)
  const problemKey = faultAt >= 0 ? lines[faultAt]!.id : termKey
  const problemShown = problemKey !== undefined && touched.has(problemKey)
  // The page follows the side that's out (ADR 0262; a desk too, ADR 0263), a phone's from its quote bar and a desk's from the
  // switch on the strip: Edit is the lines, the ways to add and the terms;
  // Client is the quote as the client gets it, read only, with Send under it. Whatever leads to a line or a term brings Edit
  // out first, and a Send brings Client, so neither is ever a press into something hidden. A quote opens on Edit, where it's
  // changed, and the side then stays as it's left for the visit.
  const [mode, setMode] = useQuoteMode(job.id, q.id, hasKept(quoteEmailForm(q.id)) ? 'client' : undefined)
  const clientSide = mode === 'client' && lines.length > 0
  const sendAway = !clientSide && lines.length > 0
  const toContact = job.client ? quoteContact(job.client.contacts, q.forName) : undefined
  const toEmail = toContact && 'email' in toContact && typeof toContact.email === 'string' ? toContact.email : undefined
  // How a desk goes between the sides (ADR 0264). A press of the switch shows at once on the switch, the side that's out gives way
  // over the system's fast step, and the side asked for then comes in from the way the switch moved. Whatever else brings a side
  // out (a line to open, the Send) does it at once, having somewhere of its own to go.
  const shown: QuoteMode = clientSide ? 'client' : 'edit'
  /** The side the switch was pressed for, while the one that's out gives way. */
  const [wanted, setWanted] = useState<QuoteMode>()
  /** The side that has just come out, while it settles into place. */
  const [arrived, setArrived] = useState<QuoteMode>()
  /** How many times the switch has been pressed: each press takes the other name, so its pop runs again. */
  const [presses, setPresses] = useState(0)
  const want = wanted ?? shown
  const giveWay = useRef<ReturnType<typeof setTimeout>>(undefined)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => (clearTimeout(giveWay.current), clearTimeout(settle.current)), [])
  const strip = useRef<HTMLDivElement>(null)
  /** A desk's strip has the switch between the sides, and keeps that row in view (ADR 0263, 0389). */
  const onDesk = !phone && lines.length > 0
  useHeldStrip(strip, onDesk)
  // Each side keeps its place down the page for the visit, as two sheets of paper would: back on Edit, the line that was being
  // changed is where it was. And the switch never moves from under the pointer that pressed it: if the strip was stuck to the top
  // of the window it stays stuck, the side coming out starting no higher than its own top under the strip.
  const places = useRef<{ edit?: number; client?: number; from?: QuoteMode; stuck?: boolean; at?: number }>({})
  const bring = (next: QuoteMode) => {
    clearTimeout(giveWay.current)
    setWanted(undefined)
    if (next === shown) return
    if (!phone) {
      const at = strip.current
      places.current[shown] = window.scrollY
      places.current.from = shown
      places.current.at = window.scrollY
      places.current.stuck = !!at && at.getBoundingClientRect().top <= (parseFloat(getComputedStyle(at).top) || 0) + 1
      setArrived(next)
      clearTimeout(settle.current)
      settle.current = setTimeout(() => setArrived(undefined), 600)
    }
    setMode(next)
  }
  /** The switch, and the page's own words that do the same. */
  const turnTo = (next: QuoteMode) => {
    if (phone) return setMode(next)
    if (next === want) return
    setPresses((n) => n + 1)
    clearTimeout(giveWay.current)
    // Pressed back before the side had gone: it stays, and comes back to full.
    if (next === shown) return setWanted(undefined)
    setWanted(next)
    // The system's fast step (120ms, the same under reduced motion): how long the side that's out takes to go.
    giveWay.current = setTimeout(() => bring(next), 120)
  }
  const sideWas = useRef(clientSide)
  useLayoutEffect(() => {
    if (sideWas.current === clientSide) return
    sideWas.current = clientSide
    const form = under.current
    if (!form) return
    if (phone) {
      // A side brought out further down the page than it's long starts from its top.
      if (form.getBoundingClientRect().top < 0) glideTo(form)
      return
    }
    const at = strip.current
    const was = places.current
    if (!at || was.from === undefined) return
    let to = was.at ?? window.scrollY
    if (was.stuck) {
      // Where the strip first sticks with this side out: its own place on the page, less where it's held.
      const held = parseFloat(getComputedStyle(at).top) || 0
      at.style.position = 'static'
      const own = at.getBoundingClientRect().top
      at.style.position = ''
      to = Math.max(window.scrollY + own - held, places.current[shown] ?? 0)
    }
    // A side shorter than the one before can't be scrolled as far: room is left under it, so the strip keeps its place. Looked
    // at again once the side is drawn, as what it shows can settle a little shorter than it first measured.
    const hold = () => {
      const short = to + window.innerHeight - (document.documentElement.scrollHeight - (parseFloat(form.style.paddingBottom) || 0))
      form.style.paddingBottom = short > 0 ? `${Math.ceil(short)}px` : ''
      if (Math.abs(window.scrollY - to) >= 1) window.scrollTo({ top: to, behavior: 'instant' })
    }
    hold()
    const again = requestAnimationFrame(hold)
    return () => cancelAnimationFrame(again)
  }, [clientSide])
  useEffect(() => {
    if (lines.length === 0) setMode('edit')
  }, [lines.length === 0])
  const termErr = (k: TermKey) => (touched.has(k) ? termProblems[k] : undefined)
  const bad = (k: TermKey) => (termErr(k) ? { 'aria-invalid': true, 'aria-describedby': `${termIds}-${k}` } : {})
  const termNote = (k: TermKey, hint: ReactNode) => {
    const err = termErr(k)
    if (err)
      return (
        <small className="error" id={`${termIds}-${k}`}>
          {err}
        </small>
      )
    return hint ? <small>{hint}</small> : null
  }
  // What saves (audit of the quote flow, 8 November 2026, finding 13): every whole line, and for one not finished, what it
  // was when last saved, or nothing if it's new. So one half-made line holds back only itself, never the rest.
  const sendable = parsed.flatMap((c, i) => {
    if (c.line) return [c.line]
    const was = q.lines.find((l) => !l.extra && l.id === lines[i]!.id)
    return was ? [was] : []
  })
  const stored = [...sendable, ...worked]
  // Stored: what can save is what the draft holds. Saved: and nothing is held back.
  const storedSame =
    stored.length === q.lines.length &&
    stored.every((l, i) => sameLine(l, q.lines[i]!)) &&
    meals === (q.mealsProvided ?? false) &&
    rooms === (q.accommodationProvided ?? false) &&
    deliveryBy === (q.deliveryBy ?? null) &&
    truckCents === (q.deliveryCents ?? null) &&
    trips === (q.deliveryTrips ?? null) &&
    eachDay === (q.deliveryEachDay ?? false) &&
    kmRead === (q.travelKm ?? null) &&
    pct === q.discountPct &&
    agreedCents === (q.agreedCents ?? null) &&
    q.notes.trim() === notes.trim() &&
    valid === (q.validDays ?? DEFAULT_VALID_DAYS) &&
    dep === (q.depositPct ?? null) &&
    forName.trim() === (q.forName ?? '')
  const saved = storedSame && faultAt < 0
  const unpricedLines = good.filter((l) => needsPrice(l, good))
  // Whether there's enough of each product on the job's days (ADR 0089), as the job's kit is checked.
  const checks = quoteKit(job, quoteWants(good, (id) => m.package(id)?.items), today, {
    kit: view.kit,
    models: (id) => view.warehouse.models.find((x) => x.id === id),
    unusable: view.faults.unusable,
    lateOut: view.moves.lateOut,
  })
  // What the kit picker says of each product (research/quoting.md, feature 2): its price and rule, and how many are free
  // on the job's days beyond what the quote already wants, so a product that's short is seen before it's added.
  const kitInputs = { kit: view.kit, models: (id: string) => view.warehouse.models.find((x) => x.id === id), unusable: view.faults.unusable, lateOut: view.moves.lateOut }
  const wantedNow = quoteWants(good, (id) => m.package(id)?.items)
  const aboutKit = (modelId: string) => {
    // The LED screen builder (ADR 0207).
    if (modelId === SCREEN_PICK) return 'asks its size, its panel and whether it’s hung or ground stacked, then adds the kit that makes it'
    // A package (ADR 0129): what it holds and what it's charged.
    if (modelId.startsWith(PACKAGE_PICK)) {
      const p = m.package(modelId.slice(PACKAGE_PICK.length))
      if (!p) return ''
      const holds = packageIncludes(p, (id) => shownName(view.warehouse.models.find((x) => x.id === id)))
      const price = p.dayCents ? `${money(p.dayCents)} ${p.rate === 'weekly' ? 'a week' : 'a day'}` : 'its kit at its own prices'
      return [price, holds && `holds ${holds}`].filter(Boolean).join(' · ')
    }
    // A rack (ADR 0074) says what's built into it.
    const built = view.racks.of(modelId)?.slots ?? []
    const rack = built.length ? `a rack with ${plural(built.reduce((n, s) => n + s.qty, 0), 'thing')} in it` : ''
    const cents = m.productPrice(modelId)
    const rate = m.productRate(modelId)
    const price = cents === undefined ? 'No price yet' : cents === 0 ? NO_CHARGE : `${money(cents)} ${rate === 'weekly' ? 'a week' : 'a day'}${rate && rate !== 'daily' ? `, ${RATE_LABELS[rate]}` : ''}`
    const free = kitFree(job, modelId, wantedNow.get(modelId) ?? 0, today, kitInputs)
    const freeWords = free === undefined ? '' : free === 0 ? (wantedNow.get(modelId) ? 'no more free' : 'none free') : wantedNow.get(modelId) ? `${free} more free` : `${free} free`
    // Other quotes for the same days (ADR 0126): said beside what's free, since pencilled kit isn't taken until its quote is sent (ADR 0183).
    const pencilled = free === undefined ? 0 : kitPencilled(job, modelId, today, kitInputs)
    return [rack, price, freeWords, pencilled ? `${pencilled} pencilled on other drafts` : ''].filter(Boolean).join(' · ')
  }
  const shortLines = good.filter((l) => linesShort(l, checks, m.package(l.packageId ?? '')?.items).length > 0)
  // What it makes (ADR 0089), for the office and directors, who see quotes at all.
  const boss = useAccess().can('money')
  const ownPct = m.quoting.ownKitCostPct
  const costOf = (l: QuoteLine) => lineCostOf(l, l.kind === 'crew' ? m.bookedRate(job.id, l) : undefined, ownPct)
  // The price agreed on the job's order to a line's supplier (ADR 0254), offered as what the hired-in part costs.
  const hiredIn = boss ? view.subhire.job(job.id) : undefined
  const agreedOn = (l: LineDraft) => {
    const a = hiredIn && agreedCost(hiredIn, l.supplier, l.modelId, Number(l.subhire) || 0)
    return a ? { cents: a.cents, from: `${orderNumber(a.order.number)} to ${a.order.supplier}` } : undefined
  }
  const margin = quoteMargin(totals.net, all.map(costOf), ownKitUncosted(all, ownPct))
  // How each kit line's margin stands against what its product should make (ADR 0188), on its discount box.
  const markOf = (l: QuoteLine) => {
    if (!boss || !l.modelId) return undefined
    const model = view.warehouse.models.find((x) => x.id === l.modelId)
    return marginMark(l, model?.valueCents, marginTargetOf(m.quoting.marginTargetPct, model?.marginPct), ownPct)
  }
  const noCostLines = boss ? good.filter((l) => costOf(l) === undefined) : []
  // What to look at before a quote goes (research/quoting.md, feature 3), gathered at the moment it's sent or marked
  // sent, each opening where it's put right: what the client would see wrong, not the cost side, which isn't printed.
  const beforeItGoes: { key: string; words: string; look?: () => void }[] = []
  if (unpricedLines.length)
    beforeItGoes.push({ key: 'price', words: `${plural(unpricedLines.length, 'line')} with no price (€0.00)`, look: () => openLine(unpricedLines[0]!.id, 'price') })
  if (shortLines.length)
    beforeItGoes.push({ key: 'short', words: `${plural(shortLines.length, 'line')} short of kit`, look: () => openLine(shortLines[0]!.id) })
  if (extras.travel.km === null && good.some((l) => l.kind === 'crew'))
    beforeItGoes.push({ key: 'travel', words: "No crew travel: venue not on the map", look: () => openLine(TRAVEL_ROW) })
  if (delivery.shown && delivery.none) beforeItGoes.push({ key: 'delivery', words: `No delivery line: ${delivery.none.replace(/:.*$/, '').replace(/, so .*$/, '').replace(/^\w/, (c) => c.toLowerCase())}`, look: () => openLine(DELIVERY_ROW) })
  if (job.span && job.span.start < today) beforeItGoes.push({ key: 'past', words: `First day, ${dayLabel(job.span.start)}, has passed` })
  // A price or a pin that looks wrong is questioned before it goes (audit of 22 December 2026, finding 10): a Dublin venue
  // pinned in London put 559 km and €11,180 of delivery on a quote, and nothing said so.
  const farKm = [delivery.line ? delivery.km : null, extras.travel.km].find(farAway)
  if (typeof farKm === 'number')
    beforeItGoes.push({ key: 'far', words: `${farKm.toLocaleString('en-IE')} km away by the map: check ${delivery.to === 'address' && delivery.line ? 'the delivery address' : "the venue's pin"}`, look: () => openLine(delivery.line && farAway(delivery.km) ? DELIVERY_ROW : TRAVEL_ROW) })
  const deliveryCents = delivery.line ? lineCents(delivery.line) : 0
  const restCents = totals.subtotal - deliveryCents
  if (delivery.line && deliveryCents > restCents)
    beforeItGoes.push({ key: 'dear', words: `Delivery, ${money(deliveryCents)}, is more than everything else on the quote (${money(restCents)})`, look: () => openLine(DELIVERY_ROW) })
  // What the client is told they accept, and how they pay (finding 9): said at Send while there's none to print. Not one of
  // the things to check first, which stop each send: it's the same for every quote until Admin has them.
  const noTerms = !m.quoting.terms.trim()
  const noBank = !m.quoting.bank.trim()
  const without = noTerms && noBank ? 'No terms or bank details are set yet' : noTerms ? 'No terms are set yet' : noBank ? 'No bank details are set yet' : ''
  const withoutWhat = noTerms && noBank ? 'terms to accept or a way to pay' : noTerms ? 'terms to accept' : 'a way to pay'
  const sayWithout = without && (
    <>
      {without}
      {boss ? (
        <>
          : add them under <a href="#admin/company/quotes">Admin › Company › Printed quotes</a>.
        </>
      ) : (
        `, so the quote goes without ${withoutWhat}.`
      )}
    </>
  )
  // What each line was last charged in Current RMS (ADR 0092), by the names it goes by there.
  const namesOf = (l: LineDraft) => rmsNames(l, (id) => view.warehouse.models.find((x) => x.id === id))
  const last = useLastCharged(boss, job.id, lines.flatMap(namesOf).slice(0, MOST_LAST_CHARGED_NAMES))

  // The draft saves itself a moment after typing stops, once it reads as a quote: there's no Save to forget. Leaving
  // the page saves what's waiting at once. Saving goes through the device's queue, so it works with no signal.
  const payload =
    !storedSame && !termKey
      ? { id: q.id, projectId: job.id, lines: stored.slice(0, MAX_LINES), discountPct: pct, agreedCents, notes, validDays: valid, depositPct: dep, mealsProvided: meals, accommodationProvided: rooms, deliveryBy, deliveryCents: truckCents, deliveryTrips: trips, deliveryEachDay: eachDay, travelKm: kmRead, forName: forName.trim(), base: draftBase(opened.current) }
      : undefined
  const waiting = useRef(payload)
  waiting.current = payload
  // While the job is pencilled in, its kit list follows the draft (ADR 0126), so another quote for the same days sees it
  // and confirming the job holds it. Done by whoever may change the kit, as they save; the rest leave it to the Kit tab.
  const mayKit = useAccess().can('kit')
  const following = useRef({ view, job, mayKit })
  following.current = { view, job, mayKit }
  const flush = () => {
    const p = waiting.current
    if (!p) return
    waiting.current = undefined
    void run(async () => {
      const saved = await client.mutate('quote.save', p)
      const f = following.current
      // Following this save: the kit stays as it was if the server turns the save down (ADR 0365).
      if (f.mayKit && holdOf(f.job.status) === 'pencilled') await matchKitToQuote(f.view, f.job.id, p.lines, saved.id)
    })
  }
  const key = payload ? JSON.stringify(payload) : ''
  useEffect(() => {
    if (!key) return
    const t = setTimeout(flush, SAVE_AFTER_MS)
    return () => clearTimeout(t)
  }, [key])
  useEffect(() => () => flush(), [])
  // Closing the tab, or the app going to the background on a phone (often the last a page hears before it's put away),
  // saves what's waiting too: what was typed in the moment before was otherwise lost (audit of 3 December 2026, R9).
  const flushNow = useRef(flush)
  flushNow.current = flush
  useEffect(() => {
    const leaving = () => flushNow.current()
    const hidden = () => void (document.visibilityState === 'hidden' && flushNow.current())
    addEventListener('pagehide', leaving)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      removeEventListener('pagehide', leaving)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  // With email off, sending is getting the numbered PDF (audit of the quote flow, 8 November 2026, finding 14): one press
  // marks it sent, which gives it its number, and opens it to print or save, so it's never marked sent with nothing to send.
  // Busy while it's marked (Colly, 13 November 2026: a press with nothing moving reads as one that didn't land), so a second
  // press doesn't mark it twice, and past a second it spins and says what is working, here and in Next.
  const [marking, setMarking] = useState(false)
  const markLate = useLate(marking)
  const markAndPrint = () => {
    if (marking) return
    setMarking(true)
    void run(() => markSent(q.id, job, sentOn || today))
      .then((ok) => ok && !canEmail && onPrint())
      .finally(() => setMarking(false))
  }
  // Accepted by phone gets the same last look as sending (finding 18): it's the quote that becomes the invoice.
  const accept = () => void run(() => client.mutate('quote.answer', { id: q.id, answer: 'accepted', on: acceptedOn || today }))
  const late = useLate(!!payload)
  // Kept on the device while it can't save (finding 27), and let go once it can.
  const typed = !saved && problem ? JSON.stringify({ base: baseOf(q), lines, meals, rooms, kmTyped, by: deliveryBy, truck: truckTyped, trips, eachDay, discount, agreed, notes, validFor, deposit, forName } satisfies Typed) : ''
  useEffect(() => keepTyped(q.id, typed ? (JSON.parse(typed) as Typed) : undefined), [typed])

  const days = jobDays(job)
  const addLine = (
    l: Omit<LineDraft, 'id' | 'rate' | 'out' | 'discount' | 'packageId' | 'includes' | 'subhire' | 'supplier' | 'cost'> & Partial<Pick<LineDraft, 'rate' | 'packageId' | 'includes' | 'cost'>>,
    keepAdding = false
  ) => {
    const id = newId()
    setLines((ls) => [...ls, { rate: null, out: l.days, discount: '', packageId: null, includes: '', subhire: '', supplier: '', cost: '', id, ...l }])
    // Kit is picked one product after another (audit, 5 November 2026, finding 58): the picker stays open with the cursor in it for the
    // next, and the line it added waits closed, its How many a tap away.
    if (keepAdding) return setKitPicks((n) => n + 1)
    openLine(id)
    setAdding(undefined)
  }
  // An accessory's line under its product's (ADR 0245): how many for each one times how many of the product, out for the
  // same days. Included in the product's price, at nothing, unless it's charged, when it's at its own price from the list.
  const accessoryLine = (head: LineDraft, a: Accessory & { model: ModelView }): LineDraft => {
    const cents = a.charged ? m.productPrice(a.modelId) : undefined
    const rate = a.charged ? m.productRate(a.modelId) : undefined
    const each = Math.max(1, Math.round(num(head.qty)) || 1)
    return {
      id: newId(),
      kind: 'kit',
      what: nameWithLength(a.model),
      ref: null,
      modelId: a.modelId,
      group: DEPARTMENT_LABELS[a.model.department],
      qty: String(Math.min(10_000, a.qty * each)),
      days: String(days),
      out: String(days),
      price: cents ? euroText(cents) : '',
      vat: STANDARD_VAT,
      per: 'day',
      rate: rate && rate !== 'daily' ? rate : null,
      discount: '',
      packageId: null,
      includes: '',
      subhire: '',
      supplier: '',
      cost: '',
      under: head.id,
      accessory: a.qty,
      ...(!a.charged || cents === 0 ? { included: true } : {}),
    }
  }
  // The accessories of a line's product that aren't under it: the ones that are only offered, and any taken off since.
  const accessoriesLeft = (l: LineDraft, under: readonly LineDraft[]) =>
    l.kind === 'kit' && l.modelId && !l.under ? accessoriesOf(view.warehouse.models.find((x) => x.id === l.modelId), view.warehouse.models).filter((a) => !under.some((u) => u.modelId === a.modelId)) : []
  const addAccessory = (head: LineDraft, a: Accessory & { model: ModelView }) => {
    setLines((ls) => {
      if (ls.length >= MAX_LINES || ls.some((x) => x.under === head.id && x.modelId === a.modelId)) return ls
      const now = ls.find((x) => x.id === head.id)
      if (!now) return ls
      // After the last line under it, so it's listed with the rest of what comes with it.
      const at = ls.reduce((n, x, i) => (x.id === head.id || x.under === head.id ? i : n), -1)
      return [...ls.slice(0, at + 1), accessoryLine(now, a), ...ls.slice(at + 1)]
    })
    setShownSets((now) => new Set(now).add(head.id))
  }
  const addKit = (modelId: string, count = 1) => {
    const model = view.warehouse.models.find((x) => x.id === modelId)
    if (!model) return
    const cents = m.productPrice(modelId)
    // Charged by the product's rule (ADR 0085), for the job's days out.
    const rate = m.productRate(modelId)
    addLine({
      kind: 'kit',
      what: nameWithLength(model),
      ref: null,
      modelId,
      group: DEPARTMENT_LABELS[model.department],
      qty: String(count),
      days: String(days),
      price: cents === undefined || cents === 0 ? '' : euroText(cents),
      vat: STANDARD_VAT,
      per: 'day',
      rate: rate && rate !== 'daily' ? rate : null,
      // Priced at €0 on the price list, it's given at no charge (audit of the quote flow, 8 November 2026, finding 1).
      ...(cents === 0 ? { included: true } : {}),
    }, true)
    // A rack (ADR 0074) goes with what's built into it, listed under it as a package's kit is (ADR 0116), included in its price.
    const slots = view.racks.of(modelId)?.slots ?? []
    if (model.isRack && slots.length) {
      const inIt = new Map<string, number>()
      for (const sl of slots) inIt.set(sl.modelId, (inIt.get(sl.modelId) ?? 0) + sl.qty)
      setLines((ls) => {
        const rackLine = ls.at(-1)
        if (!rackLine || rackLine.modelId !== modelId) return ls
        const kids = [...inIt].flatMap(([id, n]): LineDraft[] => {
          const x = view.warehouse.models.find((y) => y.id === id)
          if (!x) return []
          return [
            { ...rackLine, id: newId(), what: nameWithLength(x), modelId: id, group: DEPARTMENT_LABELS[x.department], qty: String(n * count), price: euroText(0), rate: null, under: rackLine.id },
          ]
        })
        return [...ls, ...kids].slice(0, MAX_LINES)
      })
    }
    // Its accessories (ADR 0245), the ones that always come, as lines under its own, after anything built into it.
    setLines((ls) => {
      const head = ls.findLast((l) => l.modelId === modelId && !l.under)
      if (!head || ls.some((l) => l.under === head.id && l.accessory)) return ls
      return [...ls, ...accessoriesOf(model, view.warehouse.models).filter((a) => !a.offered).map((a) => accessoryLine(head, a))].slice(0, MAX_LINES)
    })
  }
  // Another product in a line's place (ADR 0245, step 4): the line keeps how many, its days and its discount, and takes
  // the new product's name, price and rule from the price list. What came with the old one goes with it (its accessories,
  // what was built into it), and what comes with the new one takes their place, as if it had been added afresh. Hired-in
  // counts and costs were the old product's, so they go too.
  const swapProduct = (l: LineDraft, modelId: string) => {
    const model = view.warehouse.models.find((x) => x.id === modelId)
    const was = view.warehouse.models.find((x) => x.id === l.modelId)
    setSwapping(undefined)
    if (!model || modelId === l.modelId) return
    const cents = m.productPrice(modelId)
    const rate = m.productRate(modelId)
    setSwapped({ was: l, under: linesUnder(lines, l.id), now: nameWithLength(model) })
    setRemoved(undefined)
    setLines((ls) => {
      const at = ls.find((x) => x.id === l.id)
      if (!at) return ls
      const { included: _was, ...rest } = at
      const head: LineDraft = {
        ...rest,
        what: nameWithLength(model),
        modelId,
        // Under its department still, where that's where it was; a group someone named is kept.
        group: was && at.group === DEPARTMENT_LABELS[was.department] ? DEPARTMENT_LABELS[model.department] : at.group,
        price: cents === undefined || cents === 0 ? '' : euroText(cents),
        rate: rate && rate !== 'daily' ? rate : null,
        subhire: '',
        supplier: '',
        cost: '',
        ...(cents === 0 ? { included: true as const } : {}),
      }
      const count = Math.max(1, Math.round(num(head.qty)) || 1)
      const inIt = new Map<string, number>()
      if (model.isRack) for (const sl of view.racks.of(modelId)?.slots ?? []) inIt.set(sl.modelId, (inIt.get(sl.modelId) ?? 0) + sl.qty)
      const built = [...inIt].flatMap(([id, n]): LineDraft[] => {
        const x = view.warehouse.models.find((y) => y.id === id)
        return x ? [{ ...head, id: newId(), what: nameWithLength(x), modelId: id, group: DEPARTMENT_LABELS[x.department], qty: String(n * count), price: euroText(0), rate: null, discount: '', under: head.id }] : []
      })
      const comes = accessoriesOf(model, view.warehouse.models).filter((a) => !a.offered).map((a) => accessoryLine(head, a))
      return ls.flatMap((x) => (x.id === l.id ? [head, ...built, ...comes] : x.under === l.id ? [] : [x])).slice(0, MAX_LINES)
    })
  }
  const undoSwap = () => {
    if (!swapped) return
    setLines((ls) => ls.flatMap((x) => (x.id === swapped.was.id ? [swapped.was, ...swapped.under] : x.under === swapped.was.id ? [] : [x])))
    setSwapped(undefined)
  }
  // What usually goes with a product (ADR 0245, step 4), from every other job's quote that counts (its newest that isn't
  // a draft): read once for the draft, then asked a product at a time as its line is drawn.
  const otherQuotes = useMemo(() => view.money.jobs.flatMap((x) => (x.job.id !== job.id && x.current ? [x.current] : [])), [view.money.jobs, job.id])
  const usualOf = useMemo(() => {
    const found = new Map<string, ReturnType<typeof usuallyWith>>()
    return (modelId: string) => found.get(modelId) ?? found.set(modelId, usuallyWith(otherQuotes, modelId)).get(modelId)!
  }, [otherQuotes])
  // A package (ADR 0087) is a shortcut for adding its kit (ADR 0116): its line, named for it, and each product it holds as a
  // line under it, to change for this job. A package with its own price is charged at that, with its kit included; one
  // without is its kit at the price list's prices. What else it includes in words is written on its line.
  const addPackage = (packageId: string, count = 1, keepAdding = false) => {
    const p = m.package(packageId)
    if (!p) return
    const whole = p.dayCents > 0
    // What its items come to, which its own price is a discount from (ADR 0116): kept on its line for the quote to show.
    const worth = packageWorth(p, (id) => ({ cents: m.productPrice(id), rate: m.productRate(id) }))
    const full = whole && !worth.unpriced && packageSaving(worth.cents, p.dayCents) ? worth.cents : undefined
    const titleId = newId()
    const blank = { ref: null, vat: STANDARD_VAT, per: 'day' as const, discount: '', includes: '', subhire: '', supplier: '', cost: '', days: String(days), out: String(days) }
    const title: LineDraft = {
      ...blank,
      id: titleId,
      kind: 'kit',
      what: p.name,
      modelId: null,
      group: DEPARTMENT_LABELS[p.department],
      qty: String(count),
      price: euroText(whole ? p.dayCents : 0),
      rate: whole && p.rate && p.rate !== 'daily' ? p.rate : null,
      packageId: p.id,
      includes: p.notes.trim(),
      ...(full ? { full } : {}),
    }
    const kids = p.items.flatMap((i): LineDraft[] => {
      const model = view.warehouse.models.find((x) => x.id === i.modelId)
      if (!model) return []
      const cents = whole ? 0 : m.productPrice(i.modelId)
      const rate = whole ? undefined : m.productRate(i.modelId)
      return [
        {
          ...blank,
          id: newId(),
          kind: 'kit',
          what: nameWithLength(model),
          modelId: i.modelId,
          group: DEPARTMENT_LABELS[model.department],
          qty: String(i.qty * count),
          price: cents === undefined || cents === 0 ? '' : euroText(cents),
          rate: rate && rate !== 'daily' ? rate : null,
          packageId: null,
          under: titleId,
          ...(!whole && cents === 0 ? { included: true } : {}),
        },
      ]
    })
    // What its products go out with (ADR 0245): the accessories that always come, so many for the whole package, as lines
    // under it with the rest. Included at no charge unless the product charges for one, which is then on top of the package.
    const extras = accessoriesWith(p.items, view.warehouse.models).flatMap((b): LineDraft[] => {
      const model = view.warehouse.models.find((x) => x.id === b.modelId)
      if (!model) return []
      const cents = b.charged ? m.productPrice(b.modelId) : undefined
      const rate = cents ? m.productRate(b.modelId) : undefined
      return [
        {
          ...blank,
          id: newId(),
          kind: 'kit',
          what: nameWithLength(model),
          modelId: b.modelId,
          group: DEPARTMENT_LABELS[model.department],
          qty: String(Math.min(10_000, b.qty * count)),
          price: cents ? euroText(cents) : '',
          rate: rate && rate !== 'daily' ? rate : null,
          packageId: null,
          under: titleId,
          ...(!cents && !whole ? { included: true } : {}),
        },
      ]
    })
    setLines((ls) => [...ls, title, ...kids, ...extras].slice(0, MAX_LINES))
    // Found in Add kit (ADR 0129), it waits closed like any kit picked there, the picker open for the next.
    if (keepAdding) return setKitPicks((n) => n + 1)
    setShownSets((now) => new Set(now).add(titleId))
    openLine(titleId)
    setAdding(undefined)
  }
  // Packages are found in Add kit with the products (ADR 0129; audit of the quote flow, finding 12), each marked as one.
  // So is the LED screen builder (ADR 0207), by the names a screen goes by: whoever types "led wall" into Add kit is asking for it.
  const kitFinds = useMemo(
    () => [
      ...view.warehouse.models,
      ...m.packages.map((p) => ({ id: PACKAGE_PICK + p.id, name: p.name, department: p.department, category: 'Package', aliases: [] })),
      { id: SCREEN_PICK, name: 'LED screen', department: 'video' as const, category: 'Screen builder', aliases: ['LED wall', 'Video wall', 'Screen builder'] },
    ],
    [view.warehouse.models, m.packages]
  )
  // Who can add to the stock list is offered New product… under what Add kit finds; whoever prices quotes can price it there too.
  const mayStock = useAccess().can('stock')
  const mayPrice = useAccess().can('money')
  useEffect(() => {
    if (!made || !view.warehouse.models.some((x) => x.id === made.id)) return
    setMade(undefined)
    addKit(made.id, made.count ?? 1)
  })
  // A new product starts in the department of the last kit on the quote: the one being added to.
  const lastKit = [...lines].reverse().find((l) => l.kind === 'kit' && l.modelId)
  const newDepartment = view.warehouse.models.find((x) => x.id === lastKit?.modelId)?.department ?? 'audio'
  const pickKit = (id: string, count?: number) =>
    id === SCREEN_PICK ? setScreening(count ? { count } : {}) : id.startsWith(PACKAGE_PICK) ? addPackage(id.slice(PACKAGE_PICK.length), count ?? 1, true) : addKit(id, count ?? 1)
  // The quote's kit, as a package to start the next one from (ADR 0116): each product once, with how many.
  const kitStart = (): PackageStart => {
    const qty = new Map<string, number>()
    for (const l of lines) if (l.kind === 'kit' && l.modelId) qty.set(l.modelId, (qty.get(l.modelId) ?? 0) + Math.max(1, Math.round(Number(l.qty)) || 1))
    const items = [...qty].map(([modelId, n]) => ({ modelId, qty: Math.min(10_000, n) })).slice(0, MOST_PACKAGE_ITEMS)
    const depts = new Map<Department, number>()
    for (const i of items) {
      const d = view.warehouse.models.find((x) => x.id === i.modelId)?.department
      if (d) depts.set(d, (depts.get(d) ?? 0) + 1)
    }
    return { items, department: [...depts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'audio' }
  }
  const addCrew = (role: string, count = 1) => {
    const r = m.roles.find((x) => x.role === role)
    const cents = r?.cents ?? r?.booked
    addLine({ kind: 'crew', what: role, ref: null, modelId: null, group: 'Crew', qty: String(count), days: String(days), price: cents === undefined ? '' : euroText(cents), vat: STANDARD_VAT, per: 'day' })
  }
  const addOther = () => addLine({ kind: 'other', what: '', ref: null, modelId: null, group: '', qty: '1', days: '1', price: '', vat: STANDARD_VAT, per: 'once' })
  // Words only (ADR 0128; finding 11): a heading or a note, under the last group until it's moved.
  const addWords = () => addLine({ kind: 'other', what: '', ref: null, modelId: null, group: groups.at(-1)?.group ?? '', qty: '1', days: '1', price: '', vat: STANDARD_VAT, per: 'once', words: true })
  // The office's order (ADR 0128): a line up or down its group, a group up or down among its kind.
  const moved = (next: LineDraft[] | undefined) => (next ? () => setLines(next) : undefined)
  // Transport (ADR 0089): charged once, with what it costs us beside it; named for a van booked on the job when there is one.
  const addTransport = (what: string, ref: string | null) =>
    addLine({ kind: 'other', what, ref, modelId: null, group: 'Transport', qty: '1', days: '1', price: '', vat: STANDARD_VAT, per: 'once' })
  const vans = view.vehicles.ofJob(job.id).filter((b) => b.vehicle && !lines.some((l) => l.ref === b.id))
  // A package's line goes with its kit, and comes back with it.
  const remove = (l: LineDraft) => {
    const under = linesUnder(lines, l.id)
    setRemoved({ line: l, at: lines.indexOf(l), under })
    setLines((ls) => ls.filter((x) => x.id !== l.id && x.under !== l.id))
    if (open === l.id) setOpen(undefined)
  }
  // A short line hires in what it's short of (ADR 0089), then opens for who from and what it costs.
  const hireIn = (l: LineDraft, n: number) => {
    set(l.id, { subhire: String(Math.min(num(l.qty), (num(l.subhire) || 0) + n)) })
    openLine(l.id, 'what', true)
  }
  const undoRemove = () => {
    if (!removed) return
    setLines((ls) => [...ls.slice(0, removed.at), removed.line, ...removed.under, ...ls.slice(removed.at)])
    setRemoved(undefined)
  }
  // An LED screen (ADR 0207): the builder, in a sheet, makes its line and the kit under it (screenLines.ts). The screen being
  // changed is its line and that kit as they are here, typed changes and all.
  const screenHead = screening?.was ? lines.find((l) => l.id === screening.was && l.screen) : undefined
  const screenWas: ScreenSet | undefined = screenHead && { head: screenHead, under: linesUnder(lines, screenHead.id) }
  // How many of a product are free for a screen: beyond what the rest of the quote wants, the screen's own kit left out.
  const wantedBesides = screenHead ? quoteWants(good.filter((l) => l.id !== screenHead.id && l.under !== screenHead.id), (id) => m.package(id)?.items) : wantedNow
  const screenFree = (modelId: string) => kitFree(job, modelId, wantedBesides.get(modelId) ?? 0, today, kitInputs)
  const landScreen = (set: ScreenSet) => {
    const was = screenWas
    setLines((ls) => {
      const at = was ? ls.findIndex((l) => l.id === was.head.id) : -1
      if (at < 0) return [...ls, set.head, ...set.under].slice(0, MAX_LINES)
      // Changed, it keeps its place: its line where it was, its kit after it.
      const rest = ls.filter((l) => l.id !== was!.head.id && l.under !== was!.head.id)
      const before = ls.slice(0, at).filter((l) => l.under !== was!.head.id).length
      return [...rest.slice(0, before), set.head, ...set.under, ...rest.slice(before)]
    })
    keepScreen(undefined)
    // Its kit is shown under it, and its group open, so what went on the quote is seen.
    setShownSets((now) => new Set(now).add(set.head.id))
    fold(set.head.group, false)
    if (open) touch(open)
    setOpen(undefined)
    setAdding(undefined)
    setScreening(undefined)
    const name = `${Number(set.head.qty) > 1 ? `${set.head.qty} × ` : ''}${set.head.what}`
    const unpriced = set.under.filter((u) => !u.included && !parseEuro(u.price).cents).length
    setLanded({
      id: set.head.id,
      title: `${was ? 'Changed' : 'Added'} ${name}`,
      body: `${plural(set.under.length, 'line')} of kit under it, in ${set.head.group}.${unpriced ? ` ${plural(unpriced, 'line')} with no price yet.` : ''}`,
    })
  }
  // Said where the person is looking (as a new crew role is, 13 November 2026): the page goes to the screen's line, which takes
  // the focus the sheet gave up, and a pop-up says what went on the quote.
  useEffect(() => {
    if (!landed) return
    const at = under.current?.querySelector<HTMLElement>(`[data-screen-head="${landed.id}"]`)
    // To the middle, as the quote's own jumps go: the top of the page is under the quote's totals, which stay in view.
    if (at) glideTo(at, { block: 'center', focus: at, mark: at })
    // Fetched when needed, as the quote's email does: notices.ts reaches the job screens through the messages, a loop otherwise
    // (imported here, the app's files were read in an order it couldn't start from once a device held its copy).
    void import('../notices.ts').then(({ showToast }) => showToast({ id: `screen-${landed.id}-${Date.now()}`, title: landed.title, body: landed.body }))
  }, [landed])
  const allKitDays = () => {
    const d = num(kitDays)
    if (!(d >= 0.5 && d <= 365 && Number.isInteger(d * 2))) return refuse('Days charged is a number of days, in halves, from 0.5 to 365.')
    // Lines charged by a rule work theirs out from their days out (ADR 0085), so this is for those charged by the day.
    setLines((ls) => ls.map((l) => (l.kind === 'kit' && l.per === 'day' && !l.rate ? { ...l, days: String(d) } : l)))
    setKitDays('')
    setKitDaysOpen(false)
  }
  // A department's discount (ADR 0085) is put on each of its lines, so each line still says what it's charged.
  const groupDiscount = (group: string, off: string) => {
    setLines((ls) => ls.map((l) => (l.group === group ? { ...l, discount: off } : l)))
    setDiscounting(undefined)
  }
  const groups = linesByGroup(lines)
  // What a drag of a department said, for a screen reader.
  const [saidOrder, setSaidOrder] = useState('')
  // Groups to pick from for a line: the quote's own, then the departments not used yet.
  const groupNames = [...new Set([...groups.map((g) => g.group), ...Object.values(DEPARTMENT_LABELS), 'Crew', 'Transport'])]
  const kitLines = lines.filter((l) => l.kind === 'kit' && l.per === 'day' && !l.rate).length
  const source = m.sourceOf(job.id)
  // Every line counts here, finished or not, so one being typed isn't offered again as new on the job.
  // What's built into a rack goes with the rack (ADR 0116), so isn't kit of its own to keep up with the job.
  const racked = inRacks(lines)
  const asLines = lines.filter((l) => !racked.has(l)).map((l): QuoteLine => ({ id: l.id, kind: l.kind, what: l.what, ref: l.ref, group: l.group, qty: num(l.qty), days: 1, unitCents: 0, vat: l.vat, modelId: l.modelId }))
  // The products in the quote's packages, so kit put on the job from them isn't offered again (ADR 0102).
  const packaged = new Set(lines.flatMap((l) => (l.packageId ? (m.package(l.packageId)?.items ?? []).map((i) => i.modelId) : [])))
  const changes = changesFromJob(asLines, source.kit, source.crew, { product: m.productPrice, role: m.rolePrice, crew: (c) => reducedCharge(c.phase, m.rolePrice(c.role, c.grade), m.quoting), rate: m.productRate }, newId, packaged)
  // And the lines that still have the days the job had when they were put on (ADR 0307): it's said at the top of the quote, and
  // again before it goes, as the client would read the job's new days over the old ones' price.
  const jobNow = m.jobNow(job.id, q.forName)
  const since = useJobChanged(q.id, changes, jobNow ? linesBehind(good, q.forJob, jobNow) : { behind: [], byHand: 0 })
  const sinceCard = useRef<HTMLElement>(null)
  if (since.behind.length && !since.left)
    beforeItGoes.unshift({
      key: 'days',
      words: `${plural(behindRows(since.behind).flatMap((r) => r.ids).length, 'line')} still on the job's old days`,
      look: () => {
        bring('edit')
        // Drawn with its side, and gone to once it is: to the middle, as the top of the page is under the quote's totals.
        requestAnimationFrame(() => sinceCard.current && glideTo(sinceCard.current, { block: 'center', focus: sinceCard.current, mark: sinceCard.current }))
      },
    })
  // What the mail asks for since the draft was changed (ADR 0098) is shown against the lines as they read, and taken here as if typed.
  const claude = useClaude(view)
  const asked: AskedLine[] = good.map((l) => ({ id: l.id, kind: l.kind, what: l.what, group: l.group, qty: l.qty, days: l.out ?? l.days, per: l.per ?? 'day', unitCents: l.unitCents, discountPct: l.discountPct ?? 0 }))
  const takeAdvice = (a: Advice) => {
    setLines((ls) => [
      ...ls
        .filter((l) => !a.remove[l.id])
        .map((l) => {
          const c = a.change[l.id] ? a.advice.change.find((x) => x.lineId === l.id) : undefined
          if (!c) return l
          return {
            ...l,
            ...(c.qty != null ? { qty: String(c.qty) } : {}),
            // A line charged by a rule (ADR 0085) is shown its days out, so those are what change.
            ...(c.days != null && l.per === 'day' ? (l.rate ? { out: String(c.days) } : { days: String(c.days) }) : {}),
            ...(c.discountPct != null ? { discount: c.discountPct ? String(c.discountPct) : '' } : {}),
            ...(c.priceCents != null ? { price: euroText(c.priceCents) } : {}),
          }
        }),
      ...a.add.filter((x) => x.take).map((x) => toDraft(suggestionLine(x.s, newId()))),
    ])
    if (a.discount && a.advice.discountPct !== null) setDiscount(String(a.advice.discountPct))
  }
  // A past gig's lines (Colly, 27 November 2026), after those already on, as if typed.
  const takePast = (picked: Offered[]) => {
    setLines((ls) => [...ls, ...picked.map((x) => toDraft(suggestionLine(x.s, newId())))].slice(0, MAX_LINES))
    setAdding(undefined)
  }
  // "Not saved yet" leads to what stops it: the line opens, or the terms field takes the focus, and its fault is said.
  const goToProblem = () => {
    if (problemKey === undefined) return
    // From the Client side, Edit comes out first and the problem is gone to once it's drawn.
    if (clientSide) {
      bring('edit')
      return void requestAnimationFrame(showProblem)
    }
    showProblem()
  }
  const showProblem = () => {
    if (problemKey === undefined) return
    touch(problemKey)
    if (faultAt >= 0) {
      if (open !== problemKey) return openLine(problemKey)
      // Already open, perhaps scrolled away (Send in the strip leads here too): to its first field at fault, once said.
      const n = faultAt + 1
      return void requestAnimationFrame(() => {
        const at = under.current?.querySelector<HTMLElement>(`[aria-invalid="true"][aria-label^="Line ${n}:"]`) ?? under.current?.querySelector<HTMLElement>(`[aria-label="Line ${n}: what"]`)
        if (at) glideTo(at, { block: 'center', focus: at })
      })
    }
    if (problemKey === 'km') return openLine(TRAVEL_ROW)
    termRefs.current[problemKey as TermKey]?.focus()
  }
  const full = lines.length >= MAX_LINES
  const nextNumber = m.quotesOf(job.id).find((v) => v.number)?.number ?? m.nextNumber
  // Send never leaves the strip (ADR 0140, part 2): one press does it, or says what stops it and takes you there. What
  // it starts, the last look or the email box, opens under Send at the foot, and the page glides there to show it.
  const sendHead = useRef<HTMLHeadingElement>(null)
  const [toFoot, setToFoot] = useState(0)
  useEffect(() => {
    if (toFoot && sendHead.current) glideTo(sendHead.current, { mark: sendHead.current })
  }, [toFoot])
  const send = () => {
    bring('client')
    if (canEmail) {
      if (beforeItGoes.length) setFree('email')
      else setSending('email')
    } else if (beforeItGoes.length) setFree('mark')
    else return markAndPrint()
    setToFoot((n) => n + 1)
  }
  // Pressed while the last change is still saving: it saves at once, and sends once it has.
  const [sendSaved, setSendSaved] = useState(false)
  useEffect(() => {
    if (sendSaved && saved) {
      setSendSaved(false)
      send()
    } else if (sendSaved && (error || problem)) setSendSaved(false)
  }, [sendSaved, saved, error, problem])
  const sendWord = canEmail ? 'Send quote' : 'Generate PDF'
  const unfinished = parsed.filter((c) => !c.line).length
  // The job's Next is this Send (ADR 0166): it says what a press does, or what stops it, and does the same as the strip's button.
  const pressSend = () => {
    if (problem) return goToProblem()
    if (marking) return
    if (saved) return send()
    flush()
    setSendSaved(true)
  }
  const sendLabel = problem
    ? termKey
      ? 'Send: a term to put right'
      : `Send: ${plural(unfinished, 'line')} to finish`
    : sendSaved
      ? 'Saving…'
      : markLate
        ? canEmail
          ? 'Marking it sent…'
          : 'Getting PDF…'
        : sendWord
  const composing = saved && q.lines.length > 0 && sending === 'email'
  const pressRef = useRef(pressSend)
  pressRef.current = pressSend
  // How the draft stands, said in the strip and in the phone's quote bar alike.
  const saveWords = termKey ? 'Not saved yet' : faultAt >= 0 ? `Line ${faultAt + 1} not saved` : payload ? (late ? 'Saving…' : '') : q.pending ? 'Saved on this device' : 'Saved'
  // Add kit, Add crew and More pressed on the phone's quote bar (ADR 0261): the way in opens at the foot of the lines, as its own
  // button there opens it, and the page glides down to it, so it reads as the same page.
  const addHere = useRef<HTMLDivElement>(null)
  const [toAdd, setToAdd] = useState(0)
  useEffect(() => {
    if (toAdd && addHere.current) glideTo(addHere.current, { mark: addHere.current })
  }, [toAdd])
  const addRef = useRef((what: QuoteAdd) => {})
  addRef.current = (what) => {
    if (what === 'more') {
      setAdding(undefined)
      setMoreOpen(true)
    } else setAdding(what)
    setToAdd((n) => n + 1)
  }
  const net = money(totals.net)
  useEffect(() => {
    setDraftSend(
      job.id,
      lines.length > 0
        ? { label: sendLabel, ready: !problem, composing, busy: marking, press: () => pressRef.current(), net, saved: saveWords, full, add: (what) => addRef.current(what) }
        : undefined
    )
  }, [job.id, lines.length > 0, sendLabel, !problem, composing, marking, net, saveWords, full])
  useEffect(() => () => setDraftSend(job.id, undefined), [job.id])
  // Next pressed on another tab opened this one to send: it sends as it opens, as a press here would, once the server has said
  // whether quotes go by email, so it never marks one sent while the email it was pressed for is still being asked about.
  useEffect(() => {
    if (emailKnown !== undefined && takeAskToSend(job.id) && lines.length > 0) pressRef.current()
  }, [emailKnown !== undefined])
  // One line, shut or open to change. A package's line (ADR 0116) comes to its own price and its kit's, and kit in a package
  // priced as a whole is included in it.
  const row = (l: LineDraft, under: readonly LineDraft[] = []) => {
    const n = lines.indexOf(l) + 1
    const c = parsed[n - 1]!
    const done = c.line
    const underDone = under.map((u) => parsed[lines.indexOf(u)]?.line)
    // An LED screen's own line (ADR 0207) comes to its kit and opens its builder: there's nothing on it to type.
    if (l.screen)
      return (
        <div key={l.id} className="quote-line-row">
          <ScreenRow l={l} n={n} total={underDone.every(Boolean) ? underDone.reduce((t, u) => t + lineCents(u!), 0) : undefined} onOpen={() => setScreening({ was: l.id })} />
          <div className="screen-does">
            {/* Drawn as a button, and there with no venue to say why it isn't (audit of 1 January 2027: it was grey words that read as a caption, and went without a word). */}
            {job.venue ? (
              <button type="button" className="link" onClick={() => setPlacing({ line: l.id })} aria-haspopup="dialog" aria-label={`See ${l.what} in the venue`}>
                See it in the venue
              </button>
            ) : (
              <p className="hint screen-pictured">
                <a href={`#jobs/${encodeURIComponent(job.id)}`}>Choose a venue</a> to see the screen in it.
              </p>
            )}
            <PixelMapButton quiet name={job.name} line={l} lines={() => lines.map((x) => ({ id: x.id, what: x.what, qty: num(x.qty), modelId: x.modelId, under: x.under ?? undefined, screen: x.screen }))} models={view.warehouse.models} />
            {/* The picture put on the quote from that sheet shows on the Client side only: said here too, once, where the screens are. */}
            {q.picture && lines.find((x) => x.screen)?.id === l.id && (
              <p className="hint screen-pictured">
                {pictureStands(q, job.venue?.id) ? `A picture of ${q.picture.places.length === 1 ? 'it' : 'the screens'} in the venue is on the quote. ${TURNS_SAID[clientTurns(q.picture)]}` : PICTURE_NOT_SHOWN}{' '}
                <button type="button" className="link" onClick={() => turnTo('client')}>
                  {pictureStands(q, job.venue?.id) ? 'See or change it on the Client side' : 'See why on the Client side'}
                </button>
              </p>
            )}
          </div>
        </div>
      )
    const setTotal = done && under.length && underDone.every(Boolean) ? lineCents(done) + underDone.reduce((t, u) => t + lineCents(u!), 0) : undefined
    const included = !!done && !needsPrice(done, good) && done.unitCents === 0 && !!l.under
    const kit = done && (done.kind === 'crew' ? <CrewNote l={done} crew={view.crew} job={job} today={today} full={open === l.id} /> : <KitNote l={done} checks={checks} items={under.length ? undefined : m.package(l.packageId ?? '')?.items} names={(id) => shownName(view.warehouse.models.find((x) => x.id === id))} onHire={l.modelId ? (k) => hireIn(l, k) : undefined} full={open === l.id} span={job.span} />)
    const cost = done ? costOf(done) : undefined
    // What else goes with its product (ADR 0245), each a press to add under it.
    const left = accessoriesLeft(l, under)
    const offers = left.length > 0 && (
      <p className="kit-note hint accessory-offers">
        <span>Goes with it:</span>
        {left.map((a) => (
          <button key={a.modelId} type="button" className="link" onClick={() => addAccessory(l, a)} aria-label={`Line ${n}: add ${a.qty * Math.max(1, Math.round(num(l.qty)) || 1)} × ${nameWithLength(a.model)}`}>
            Add {(a.qty * Math.max(1, Math.round(num(l.qty)) || 1)).toLocaleString('en-IE')} × {nameWithLength(a.model)}
          </button>
        ))}
      </p>
    )
    // What usually goes with it (ADR 0245, step 4), from other quotes: not on this one yet, and not its accessory, which the line above offers.
    const head = l.kind === 'kit' && l.modelId && !l.under ? l.modelId : undefined
    const each = Math.max(1, Math.round(num(l.qty)) || 1)
    const usual = head
      ? usualOf(head).flatMap((u) => {
          const x = view.warehouse.models.find((y) => y.id === u.modelId)
          return x && !lines.some((o) => o.modelId === u.modelId) && !left.some((a) => a.modelId === u.modelId) ? [{ ...u, model: x }] : []
        })
      : []
    const usually = usual.length > 0 && (
      <p className="kit-note hint accessory-offers usually-with">
        <span>Usually with it:</span>
        {usual.map((u) => (
          <button key={u.modelId} type="button" className="link" onClick={() => addKit(u.modelId, Math.min(10_000, u.qty * each))} aria-label={`Line ${n}: add ${u.qty * each} × ${nameWithLength(u.model)}, on ${u.quotes} of ${u.outOf} quotes with it`}>
            Add {(u.qty * each).toLocaleString('en-IE')} × {nameWithLength(u.model)}
          </button>
        ))}
      </p>
    )
    const swapFor = swapping === l.id && head && (
      <div className="swap-product">
        <ProductPicker
          autoFocus
          label={`Swap ${l.what || 'it'} for`}
          products={view.warehouse.models.filter((x) => x.id !== head)}
          value=""
          onPick={(id) => swapProduct(l, id)}
          about={aboutKit}
        />
        <p className="hint">It keeps how many and its days, takes the new product's price, and what comes with the new one replaces what came with this one.</p>
        <button type="button" className="link quiet" onClick={() => setSwapping(undefined)}>
          Keep {l.what || 'it'}
        </button>
      </div>
    )
    return open !== l.id ? (
      <div key={l.id} className="quote-line-row">
        <LineSummary l={l} n={n} done={done} onOpen={() => openLine(l.id)} focus={shut === l.id} total={setTotal} included={included} heads={under.length > 0} margin={done && !included ? markOf(done) : undefined} set={(ch) => set(l.id, ch)} fault={c.fault} left={touched.has(l.id)} onLeave={() => touch(l.id)} />
        {kit}
        {offers}
        {usually}
      </div>
    ) : (
      <div key={l.id} className="quote-line-row open">
        <LineEditor
          l={l}
          n={n}
          done={done}
          fault={c.fault}
          left={touched.has(l.id)}
          focus={focusField}
          set={(ch) => set(l.id, ch)}
          onRemove={() => remove(l)}
          onDone={() => {
            touch(l.id)
            setShut(l.id)
            setOpen(undefined)
          }}
          onLeave={() => touch(l.id)}
          kit={
            <>
              {swapFor}
              {kit}
              {offers}
              {usually}
            </>
          }
          onSwap={head && swapping !== l.id ? () => setSwapping(l.id) : undefined}
          last={<LastCharged found={lastOf(last, namesOf(l))} n={n} price={l.price} onUse={(cents) => set(l.id, { price: euroText(cents) })} />}
          cost={cost}
          boss={boss}
          suppliers={view.suppliers.names}
          agreed={agreedOn(l)}
          wantCost={wantCost}
          included={included || (under.length > 0 && !!l.packageId)}
          onProduct={l.modelId && view.warehouse.models.some((x) => x.id === l.modelId) ? () => setLooking(l.modelId!) : undefined}
          {...(l.under ? {} : { groups: groupNames, onMove: { up: moved(moveLine(lines, l.id, -1)), down: moved(moveLine(lines, l.id, 1)) } })}
        />
      </div>
    )
  }
  const undoSwapLine = swapped && lines.some((x) => x.id === swapped.was.id) && (
    <p className="undo-line" aria-live="polite">
      Swapped “{swapped.was.what || 'a line'}” for “{swapped.now}”, with what comes with it.{' '}
      <button type="button" className="link" onClick={undoSwap}>
        Undo
      </button>
    </p>
  )
  const undoLine = removed && (
    <p className="undo-line" aria-live="polite">
      Removed “{removed.line.what || 'a line'}”.{' '}
      <button type="button" className="link" onClick={undoRemove}>
        Undo
      </button>
    </p>
  )
  const swappedNow = swapped && lines.find((x) => x.id === swapped.was.id)
  const swappedIn = swappedNow ? linesByGroup([swappedNow])[0]!.group : undefined
  const removedGroup = removed ? linesByGroup([removed.line])[0]!.group : undefined

  // The strip's Send. Plain: the job's Next is the same press and holds the page's one red (ADR 0166), docked over the bar on a phone.
  const sendNow = lines.length > 0 && (
    <button type="button" className="send-now" disabled={!problem && sendSaved} aria-busy={(!problem && marking) || undefined} onClick={problem ? goToProblem : pressSend}>
      {sendLabel}
    </button>
  )

  return (
    <>
    <form
      ref={under}
      className={`quote-draft${adding === 'kit' || adding === 'crew' ? ' picking' : ''}`}
      data-leaving={wanted ? shown : undefined}
      data-arrived={arrived}
      aria-label={`Version ${q.version}, a draft`}
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        flush()
      }}
    >
      <section className="card quote-main">
        <header className="title">
          <h2>Version {q.version}</h2>
          <QuotePill q={q} />
        </header>
        <div className="quote-edit" hidden={clientSide}>
        <Amending q={q} versions={view.money.quotesOf(job.id)} />
        </div>
        {/* What it comes to, in view while the lines are changed below, with what needs a look: each a way to the first such line. */}
        {/* On a phone's Client side it's away: the quote bar carries what it comes to there (ADR 0261, 0262). */}
        <div className="quote-summary" role="group" aria-label="What it comes to" hidden={phone && clientSide} ref={strip}>
          <div className="figures">
            <span className="figure lead">
              <small>Before VAT</small> <b>{money(totals.net)}</b>
            </span>
            <span className="figure">
              <small>Total</small> <b>{money(totals.gross)}</b>
            </span>
            {boss && (
              <span className={`figure${margin.margin < 0 ? ' bad' : ''}`}>
                <small>
                  <span className="wide-only">Expected </span>margin
                </small>{' '}
                <b>{money(margin.margin)}</b>
                {margin.pct !== null && <span className="pct">{pctWord(margin.pct)}</span>}
                {/* Said beside it, so own kit at no cost doesn't read as a margin that high (finding 19 of the quote flow audit). */}
                {margin.ownUncosted && (
                  <a className="pct" href="#admin/company/own-kit">
                    own kit not costed
                  </a>
                )}
              </span>
            )}
          </div>
          <span className="send-state">
            <span className="save-state" aria-live="polite">
              {saveWords}
            </span>
            {/* On a desk's Client side it's out of sight, its room kept so the switch under it doesn't move: that side's is in the row (ADR 0389). */}
            {sendNow}
          </span>
          {unpricedLines.length + shortLines.length + noCostLines.length > 0 && (
            <div className="chips">
              {unpricedLines.length > 0 && (
                <button type="button" className="chip" onClick={() => openLine(unpricedLines[0]!.id, 'price')}>
                  {plural(unpricedLines.length, 'line')} with no price
                </button>
              )}
              {shortLines.length > 0 && (
                <button type="button" className="chip" onClick={() => openLine(shortLines[0]!.id)}>
                  {plural(shortLines.length, 'line')} short of kit
                </button>
              )}
              {noCostLines.length > 0 && (
                <button type="button" className="chip" onClick={() => openLine(noCostLines[0]!.id, 'what', true)}>
                  {plural(noCostLines.length, 'line')} with no cost yet
                </button>
              )}
            </div>
          )}
          {/* A desk's way between the two sides (ADR 0263), on the strip that stays in view: Edit with the ways to add beside it,
              Client with who it goes to. A phone has the quote bar for this (ADR 0261). Both sides' things are drawn all the time
              and the one away is hidden, as on the phone's bar, so one can leave as the other comes (ADR 0264). */}
          {onDesk && (
            <div className="quote-sides" data-side={want} data-pop={presses === 0 ? undefined : presses % 2 ? 'a' : 'b'}>
              <div className="views quote-side-switch" role="group" aria-label="Side of the quote">
                <button type="button" aria-pressed={want === 'edit'} onClick={() => turnTo('edit')} title={want === 'edit' ? 'Editing the quote: its lines, terms and notes' : 'Press to edit the quote: its lines, terms and notes'}>
                  <Icon name="edit" />
                  Edit
                </button>
                <button
                  type="button"
                  aria-pressed={want === 'client'}
                  onClick={() => turnTo('client')}
                  title={want === 'client' ? 'The quote as the client gets it, and the Send' : 'Press to see the quote as the client gets it, and send it'}
                >
                  <Icon name="person" />
                  Client
                </button>
              </div>
              <div className="quote-side-things">
                <div className="quote-side-thing" data-for="edit" inert={want !== 'edit'}>
                  <button type="button" onClick={() => addRef.current('kit')} disabled={full}>
                    <Icon name="add" />
                    Add kit
                  </button>
                  <button type="button" onClick={() => addRef.current('crew')} disabled={full}>
                    <Icon name="add" />
                    Add crew
                  </button>
                  <button type="button" onClick={() => addRef.current('more')} aria-label="More to add" title="More to add">
                    <span className="more-word">More</span>
                    <Icon name="more" />
                  </button>
                </div>
                {/* The strip's Send is here on this side, so it's in view with the quote it sends (ADR 0389); the PDF is with the Send section. */}
                <div className="quote-side-thing" data-for="client" inert={want !== 'client'}>
                  {job.client && <span className="quote-side-to">To {[toContact?.name, job.client.name].filter(Boolean).join(', ')}</span>}
                  {want === 'client' && sendNow}
                </div>
              </div>
              {/* What it comes to and how it stands, at the row's end once the figures above have gone up with the page (ADR 0389).
                  The strip's own are still there to a screen reader, so these aren't read twice. */}
              <p className="quote-held" aria-hidden="true">
                <b>{money(totals.net)}</b>
                <small>{saveWords === 'Saved' ? 'Before VAT · Saved' : saveWords || 'Before VAT'}</small>
              </p>
            </div>
          )}
        </div>

        {clientSide && (
          <div className="quote-client" role="group" aria-label="The quote as the client gets it">
            <p className="hint">
              This is what the client gets. To change anything,{' '}
              <button type="button" className="link" onClick={() => turnTo('edit')}>
                go back to Edit
              </button>
              .
            </p>
            <ClientShowsSwitches q={q} />
            <dl className="quote-to">
              {job.client && (
                <div>
                  <dt>To</dt>
                  <dd>
                    {toContact && <b>{toContact.name}</b>}
                    <span>{job.client.name}</span>
                    {toEmail && <span className="muted">{toEmail}</span>}
                  </dd>
                </div>
              )}
              <div>
                <dt>For</dt>
                <dd>
                  <b>{job.name}</b>
                  {job.venue && <span>{venueLabel(job.venue)}</span>}
                  {job.span && <span className="muted">{spanLabel(job.span)}</span>}
                </dd>
              </div>
            </dl>
            <p className="quote-facts">
              Quote {nextNumber} · Valid until {dayLabel(validUntil(q, today))} if sent today
            </p>
            <Lines lines={q.lines} shows={clientShowsOf(q)} />
            <Totals totals={q.totals} agreed={q.agreedCents != null} lines={q.lines} />
            {q.depositPct ? (
              <p className="quote-client-term">
                A deposit of {pctWord(q.depositPct)}, <b>{money(depositCents(q.totals.gross, q.depositPct))}</b>, confirms the booking.
              </p>
            ) : null}
            {paymentTermsLine(job.client?.paymentTerms) && <p className="quote-client-term">{paymentTermsLine(job.client?.paymentTerms)}</p>}
            {q.notes && (
              <div className="quote-client-notes">
                <h3 className="quote-subhead">Notes</h3>
                <p className="notes">{q.notes}</p>
              </div>
            )}
            <DraftPicture q={q} job={job} view={view} onOpen={() => setPlacing({})} />
            <p className="hint">
              The PDF, the printed page and the client's link show the same, on your letterhead
              {noTerms && noBank ? '.' : `, with ${[!noTerms && 'your terms', !noBank && 'how to pay'].filter(Boolean).join(' and ')}.`}
            </p>
          </div>
        )}
        <div className="quote-edit" hidden={clientSide}>
        <JobChangesCard since={since} quoteId={q.id} onTake={(next) => setLines((ls) => next(ls))} kit={source.kit} at={sinceCard} />
        {bothChanged.length > 0 && (
          <p className="warn-line both-changed" role="status">
            Someone else changed {bothChanged.length === 1 ? `“${bothChanged[0]}”` : `${bothChanged.length} of the same lines`} while you were on it. Yours is kept, and the rest of their changes are in.{' '}
            {/* Named for what it does, as every other press is (audit of 1 January 2027): the app's own word for putting a notice away. */}
            <button type="button" className="link quiet" onClick={() => setBothChanged([])}>
              Dismiss
            </button>
          </p>
        )}
        {claude.offered && <MailOnQuote view={view} projectId={job.id} jobDays={days} lines={asked} discountPct={pctOk ? pct : 0} onTake={takeAdvice} />}

        {lines.length === 0 && <Empty>No lines yet. Add kit, crew or anything else the quote is for, or start from a past gig.</Empty>}
        {/* A past gig like this one, the most in common first (Colly, 27 November 2026): open on an empty quote, under More once it has lines. */}
        {lines.length === 0 && <FromPastGig view={view} job={job} days={days} today={today} adding={(words) => `Add ${words} to the quote`} onAdd={takePast} />}
        {/* Each band of groups (kit, crew, the rest) is put in the office's order by dragging a department's grip, as the Board's
            cards are (Colly, 18 November 2026); a group never leaves its band. */}
        {groupBands(lines).map((band, b) => (
          <OrderedList
            key={b}
            items={band}
            idOf={(g) => g.group}
            nameOf={(g) => g.group}
            where="the quote"
            canOrder={band.length > 1}
            gripOnly
            className="quote-groups"
            itemClassName="quote-group-item"
            gripClassName="quote-grip"
            helpTitle="Drag to move the department, or press this and move it with the arrow keys."
            say={setSaidOrder}
            onOrder={(order) => setLines((ls) => orderGroups(ls, order))}
            render={(g, grip) => {
          // Folded, unless a line in it is open: one being changed, or just added, is never hidden.
          const shut = isFolded(g.group, g.lines) && !g.lines.some((l) => l.id === open)
          // What the group comes to as typed, each package's kit with it; a line not finished yet counts for nothing.
          const cents = (l: LineDraft) => (parsed[lines.indexOf(l)]?.line ? lineCents(parsed[lines.indexOf(l)]!.line!) : 0)
          const groupCents = g.lines.reduce((t, l) => t + cents(l) + linesUnder(lines, l.id).reduce((u, x) => u + cents(x), 0), 0)
          // The lines a discount on every line would change: the group's own and the kit under them that's in the group, as an LED
          // screen's is (ADR 0207), so a screen alone in its group can still be discounted in one go.
          const inGroup = lines.filter((l) => l.group === g.group).length
          return (
          <section key={g.group} className={`quote-group${shut ? ' folded' : ''}`} role="group" aria-label={g.group}>
            <div className="group-head">
              <h3 className="group">
                <button type="button" className="fold" aria-expanded={!shut} onClick={() => fold(g.group, !shut)}>
                  {g.group}
                  {shut && (
                    <small>
                      {' '}
                      {plural(g.lines.length, 'line')} · {money(groupCents)}
                    </small>
                  )}
                </button>
              </h3>
              {grip}
            </div>
            {!shut && g.lines.map((l) => {
              const under = linesUnder(lines, l.id)
              if (!under.length) return row(l)
              const shown = shownSets.has(l.id) || under.some((u) => u.id === open)
              return (
                <div key={l.id} className="quote-set">
                  {row(l, under)}
                  <button type="button" className="link quiet set-toggle" aria-expanded={shown} onClick={() => toggleSet(l.id)}>
                    {/* A package's kit is in it; a product's accessories (ADR 0245) come with it. */}
                    {headsKit(l) || !under.some((u) => u.accessory) ? (shown ? 'Hide what’s in it' : `What’s in it (${plural(under.length, 'line')})`) : shown ? 'Hide what comes with it' : `What comes with it (${plural(under.length, 'line')})`}
                  </button>
                  {shown && <div className="set-lines">{under.map((u) => row(u))}</div>}
                </div>
              )
            })}
            {/* Each department's subtotal at its end (Colly, 18 November 2026), as the printed quote has it; one group's is the
                subtotal. Discounting every line sits on that line too, under the lines it changes (Colly, 18 November 2026). */}
            {!shut && (groups.length > 1 || (inGroup > 1 && discounting !== g.group)) && (
              <div className="group-total">
                <span className="group-total-what">
                  {groups.length > 1 && <span>{g.group} subtotal</span>}
                  {inGroup > 1 && discounting !== g.group && (
                    <button type="button" className="link quiet" onClick={() => setDiscounting(g.group)}>
                      Discount every line…
                    </button>
                  )}
                </span>
                {groups.length > 1 && <b>{money(groupCents)}</b>}
              </div>
            )}
            {!shut && discounting === g.group && <GroupDiscount group={g.group} onApply={(off) => groupDiscount(g.group, off)} onCancel={() => setDiscounting(undefined)} refuse={refuse} />}
            {removedGroup === g.group && undoLine}
            {swappedIn === g.group && undoSwapLine}
          </section>
          )
            }}
          />
        ))}
        <p className="sr-only" aria-live="polite">
          {saidOrder}
        </p>
        {removed && !groups.some((g) => g.group === removedGroup) && undoLine}
        {/* A dry hire has no travel or subsistence to charge (ADR 0128; finding 10), until it has crew on it after all. */}
        {/* Nothing to say about travel on a quote with no lines yet: it waits until there's something to travel with (review of 11
            November 2026, finding 18). */}
        {(kindOf(job) !== 'hire' || good.some((l) => l.kind === 'crew')) && (good.length > 0 || !!kmTyped) && (
          <TravelAndSubsistence
            extras={extras}
            meals={meals}
            setMeals={setMeals}
            rooms={rooms}
            setRooms={setRooms}
            km={kmTyped}
            setKm={setKmTyped}
            kmProblem={termErr('km')}
            onLeaveKm={() => touch('km')}
            fuelSetOn={m.quoting.fuelSetOn ?? null}
            today={today}
            open={open}
            setOpen={openLine}
            shut={isExtraFolded(TRAVEL_GROUP, [TRAVEL_ROW, ACCOMMODATION_ROW])}
            onFold={(shut) => fold(TRAVEL_GROUP, shut)}
          />
        )}

        {delivery.shown && (
          <DeliveryRow
            delivery={delivery}
            job={job}
            open={open}
            setOpen={openLine}
            setBy={setDeliveryBy}
            setTrips={setTrips}
            setEachDay={setEachDay}
            truck={truckTyped}
            setTruck={setTruckTyped}
            truckProblem={termErr('truck')}
            onLeaveTruck={() => touch('truck')}
            shut={isExtraFolded(DELIVERY_GROUP, [DELIVERY_ROW])}
            onFold={(shut) => fold(DELIVERY_GROUP, shut)}
          />
        )}

        <div className="quote-add" role="group" aria-label="Add to the quote" ref={addHere}>
          {adding === 'kit' ? (
            <div
              className="adding"
              onKeyDown={(e) => {
                // An Escape the picker didn't use (nothing typed, its list shut) closes it.
                if (e.key === 'Escape') setAdding(undefined)
              }}
            >
              <ProductPicker
                key={kitPicks}
                autoFocus
                label="Kit to add"
                products={kitFinds}
                value=""
                onPick={pickKit}
                actions={mayStock ? [{ key: 'new', label: 'New product…' }] : []}
                actionsWhenTyped
                onAction={(key, typed, count) => key === 'new' && setMaking({ name: typed, count })}
                counted
                about={aboutKit}
                hint={
                  kitPicks
                    ? `${plural(kitPicks, 'line')} added. Pick the next, or Done.`
                    : `Type how many first, as 12 y10. Priced from the price list; free counts are for the job's days. ${m.packages.length ? 'Packages and the LED screen builder' : 'The LED screen builder'} ${m.packages.length ? 'are' : 'is'} found here too.`
                }
              />
              <button type="button" className="link quiet" onClick={() => setAdding(undefined)}>
                {kitPicks ? 'Done' : 'Cancel'}
              </button>
            </div>
          ) : adding === 'package' ? (
            <AddPackage packages={m.packages} onAdd={addPackage} onCancel={() => setAdding(undefined)} />
          ) : adding === 'past' && lines.length > 0 ? (
            <FromPastGig view={view} job={job} days={days} today={today} adding={(words) => `Add ${words} to the quote`} onAdd={takePast} onCancel={() => setAdding(undefined)} />
          ) : adding === 'save-package' ? (
            <PackageEditor view={view} start={kitStart()} onDone={() => setAdding(undefined)} />
          ) : adding === 'transport' ? (
            <AddTransport
              vans={vans.map((b) => ({ id: b.id, what: transportWords(b.vehicle!.kind, !!b.driver), name: `${b.vehicle!.name}${b.driver ? `, ${b.driver.name} driving` : ''}` }))}
              onAdd={addTransport}
              onCancel={() => setAdding(undefined)}
            />
          ) : adding === 'crew' ? (
            <AddCrew roles={m.roles.map((r) => r.role)} onAdd={addCrew} onCancel={() => setAdding(undefined)} />
          ) : (
            <>
              <button type="button" onClick={() => setAdding('kit')} disabled={full}>
                <Icon name="add" />
                Add kit
              </button>
              <button type="button" onClick={() => setAdding('crew')} disabled={full}>
                <Icon name="add" />
                Add crew
              </button>
              {/* The rarer ways in, under More (ADR 0140, part 4): kit (which finds packages too) and crew are most of every quote.
                  An empty quote shows them all, as any of them may be its first line. */}
              {(moreOpen || lines.length === 0) ? (
                <>
                {m.packages.length > 0 && (
                  <button type="button" onClick={() => setAdding('package')} disabled={full}>
                    <Icon name="add" />
                    Add a package
                  </button>
                )}
                {/* The LED screen builder (ADR 0207): three questions in a sheet, then the screen and the kit that makes it. */}
                <button type="button" aria-haspopup="dialog" onClick={() => setScreening({})} disabled={full}>
                  <Icon name="add" />
                  Add LED screen
                </button>
                <button type="button" onClick={() => setAdding('transport')} disabled={full}>
                  <Icon name="add" />
                  Add transport
                </button>
                <button type="button" onClick={addOther} disabled={full}>
                  <Icon name="add" />
                  Add something else
                </button>
                <button type="button" onClick={addWords} disabled={full}>
                  <Icon name="add" />
                  Add words
                </button>
                {lines.length > 0 && (
                  <button type="button" onClick={() => setAdding('past')} disabled={full}>
                    <Icon name="add" />
                    Add from a past gig
                  </button>
                )}
                {lines.some((l) => l.kind === 'kit' && l.modelId) && (
                  <button type="button" className="link" onClick={() => setAdding('save-package')}>
                    Save kit as package
                  </button>
                )}
                </>
              ) : (
                <button type="button" className="link" aria-expanded={false} onClick={() => setMoreOpen(true)}>
                  More to add…
                </button>
              )}
            </>
          )}
        </div>
        {kitLines > 0 &&
          (moreOpen || kitDaysOpen) &&
          (kitDaysOpen ? (
            <div className="kit-days-all">
              <label>
                Charge all kit for
                <UnitBox unit="days">
                  <input
                    inputMode="decimal"
                    value={kitDays}
                    onChange={(e) => setKitDays(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        allKitDays()
                      }
                    }}
                    placeholder="3"
                    aria-label="Days charged for all kit"
                    autoFocus
                  />
                </UnitBox>
              </label>
              <button type="button" onClick={allKitDays} disabled={!kitDays.trim()}>
                Apply
              </button>
              <button type="button" className="link quiet" onClick={() => setKitDaysOpen(false)}>
                Cancel
              </button>
              <p className="hint">A week's hire charged as three days, say. Each line's days can still be changed on its own.</p>
            </div>
          ) : (
            <button type="button" className="link quiet" onClick={() => setKitDaysOpen(true)}>
              Same days for all kit…
            </button>
          ))}
        </div>
      </section>

      <section className="card quote-side">
        <div className="quote-edit" hidden={clientSide}>
        <h3 className="quote-head group">Terms</h3>
        {/* Open while a term needs putting right, so what stops the quote saving is never folded away. */}
        {!(termsOpen || termKey) ? (
          <div className="terms-line">
            <p>
              {[
                agreedCents !== null ? `Agreed at ${money(agreedCents)} before VAT` : pctOk && pct > 0 ? `${pctWord(pct)} off` : 'No discount',
                `prices hold ${validOk ? plural(valid, 'day') : `${DEFAULT_VALID_DAYS} days`}`,
                dep !== null && depOk ? `${pctWord(dep)} deposit` : 'no deposit',
                job.client && (forName || job.client.contacts[0]) ? `for ${forName || job.client.contacts[0]!.name}` : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <button type="button" className="link" aria-expanded={false} onClick={() => setTermsOpen(true)}>
              Change<span className="sr-only"> the terms</span>
            </button>
          </div>
        ) : (
        <>
        <div className="quote-terms quote-discount">
          {agreedCents === null ? (
            <label className="field">
              Discount
              <UnitBox unit="%">
                <input
                  inputMode="decimal"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  onBlur={() => touch('discount')}
                  ref={(el) => {
                    termRefs.current.discount = el
                  }}
                  // None, as Deposit says it, rather than a 0 (audit, 5 November 2026, finding 89).
                  placeholder="None"
                  aria-label="Discount, %"
                  {...bad('discount')}
                />
              </UnitBox>
              {termNote('discount', m.discountOf(job.clientId) !== undefined && `${job.client?.name} usually gets ${pctWord(m.discountOf(job.clientId)!)} off.`)}
            </label>
          ) : (
            <div className="field">
              Discount
              <p className="agreed-note">
                {money(totals.discount)} off, {pctWord(totals.discountPct)}, to come to the price agreed.
              </p>
            </div>
          )}
          <label className="field">
            Agree a total
            <UnitBox unit="€" before>
              <input
                inputMode="decimal"
                value={agreed}
                onChange={(e) => setAgreed(e.target.value)}
                onBlur={() => touch('agreed')}
                ref={(el) => {
                  termRefs.current.agreed = el
                }}
                placeholder="None"
                aria-label="Agreed price before VAT, €"
                {...bad('agreed')}
              />
            </UnitBox>
            {termNote('agreed', agreed.trim() ? 'Before VAT. Clear it to go back to a percentage.' : 'Before VAT: the discount becomes whatever comes to it.')}
          </label>
        </div>
        <div className="quote-terms">
          <label className="field">
            Prices hold for
            <UnitBox unit="days">
              <input
                inputMode="numeric"
                value={validFor}
                onChange={(e) => setValidFor(e.target.value)}
                onBlur={() => touch('validFor')}
                ref={(el) => {
                  termRefs.current.validFor = el
                }}
                aria-label="Prices hold for, days"
                {...bad('validFor')}
              />
            </UnitBox>
            {termNote('validFor', `Printed as valid until ${dayLabel(validUntil({ sentOn: null, validDays: validOk ? valid : DEFAULT_VALID_DAYS }, today))} if sent today.`)}
            {/* The day to answer by can fall after the job itself (audit of 22 December 2026, small ones): said, never changed for them. */}
            {!termErr('validFor') && job.span && job.span.start >= today && validUntil({ sentOn: null, validDays: validOk ? valid : DEFAULT_VALID_DAYS }, today) >= job.span.start && (
              <small className="warn-line valid-note">
                That is on or after the job's first day, {dayLabel(job.span.start)}. Fewer days here asks for an answer before it.
              </small>
            )}
          </label>
          <label className="field">
            Deposit
            <UnitBox unit="%">
              <input
                inputMode="numeric"
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
                onBlur={() => touch('deposit')}
                ref={(el) => {
                  termRefs.current.deposit = el
                }}
                placeholder="None"
                aria-label="Deposit, %"
                {...bad('deposit')}
              />
            </UnitBox>
            {termNote('deposit', dep !== null && depOk && `${money(depositCents(totals.gross, dep))} before the job, of ${money(totals.gross)}.`)}
          </label>
        </div>
        {/* Who at the client it's for (ADR 0128; audit of the quote flow, finding 6): printed under the client's name. */}
        {job.client && (job.client.contacts.length > 0 || forName) && (
          <label className="field">
            For
            <select value={forName} onChange={(e) => setForName(e.target.value)} aria-label="Who at the client it's for">
              <option value="">{job.client.contacts[0] ? `${job.client.contacts[0].name} (their first contact)` : 'Nobody named'}</option>
              {job.client.contacts.slice(1).map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                  {c.role ? `, ${c.role}` : ''}
                </option>
              ))}
              {forName && !job.client.contacts.slice(1).some((c) => c.name === forName) && <option value={forName}>{forName}</option>}
            </select>
          </label>
        )}
        {!termKey && (
          <button type="button" className="link quiet" aria-expanded onClick={() => setTermsOpen(false)}>
            Close terms
          </button>
        )}
        </>
        )}
        <label className="field">
          Notes for the client
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={3} placeholder="Load in from 8am. Prices include delivery to the venue." />
        </label>

        <Totals totals={totals} agreed={agreedCents !== null} />
        </div>

        <h3 className="quote-head group" ref={sendHead} hidden={sendAway}>
          Send
        </h3>
        <Refusal error={error} />
        {!saved &&
          problem &&
          (termKey ? (
            problemShown ? <p className="warn-line">{problem} It saves once that's put right.</p> : <p className="hint">Not saved yet.</p>
          ) : problemShown ? (
            <p className="warn-line">{problem} The rest is saved; this line saves once it's put right.</p>
          ) : (
            <p className="hint">Line {faultAt + 1} isn't finished, so it isn't saved. The rest is.</p>
          ))}
        {/* On a phone's Edit side the Send is away with the Client side (ADR 0262): kept as it stands, and said where it is. */}
        {sendAway && (
          <p className="hint">
            Sending, the PDF and the client’s answer are on the Client side.{' '}
            <button type="button" className="link" onClick={() => turnTo('client')}>
              See it as the client gets it
            </button>
          </p>
        )}
        <div className="quote-edit" hidden={sendAway}>
        {/* A draft of worked-out lines alone (delivery) has no Client side, so what the client sees is chosen here (ADR 0295). */}
        {!lines.length && q.lines.length > 0 && <ClientShowsSwitches q={q} />}
        {saved && q.lines.length > 0 && sending === 'email' ? (
          <SendQuote q={q} onSent={() => setSending(undefined)} onCancel={() => setSending(undefined)} />
        ) : (
          <>
            {/* Two chunks under Send (Colly, 14 November 2026: the buttons at the foot read as one jumble). First the way it goes:
                what Send does, said once, then the PDF to keep or print. Then, apart and quieter, what already happened
                outside the app, each opening its day to record, so no button is a question and nothing sits off to one side. */}
            {saved && q.lines.length > 0 && (
              <p className="hint">
                {canEmail
                  ? `Emails the PDF to the client from the operations mailbox, as quote ${nextNumber}.`
                  : `Marks it sent as quote ${nextNumber} and opens the PDF for you to send. The app sends nothing.`}
              </p>
            )}
            {saved && q.lines.length > 0 && sayWithout && (
              <p className="warn-line send-without" role="note">
                {sayWithout}
              </p>
            )}
            {saved && q.lines.length > 0 && !canEmail && (
              <div className="quote-send">
                <label>
                  Sent to the client on
                  <input type="date" value={sentOn} max={irishToday()} onChange={(e) => setSentOn(e.target.value)} />
                </label>
              </div>
            )}
            {/* On a phone's Client side the figures strip and its Send are away with Edit (ADR 0262): while the job's Next is
                something else, so the quote bar isn't there, the Send is here. Left out while the bar has it (jobs.css). */}
            {phone && clientSide && saved && q.lines.length > 0 && (
              <button type="button" className="send-here" disabled={sendSaved} aria-busy={marking || undefined} onClick={pressSend}>
                {sendLabel}
              </button>
            )}
            <div className="actions quote-send-row">
              {/* The PDF as it stands, to keep or send yourself, apart from Send (ADR 0166). A draft's says so on it. */}
              {saved && q.lines.length > 0 && (
                <GetFile
                  className="link"
                  href={serverUrl(`/api/quotes/${encodeURIComponent(q.id)}/pdf?download=1`)}
                  name="Quote.pdf"
                  label="Download PDF"
                  working="Getting PDF…"
                />
              )}
              <button type="button" className="link" onClick={onPrint} disabled={!saved}>
                Print a draft
              </button>
            </div>
            {free && beforeItGoes.length > 0 && (
              <Confirm
                className="before-it-goes"
                question={`${plural(beforeItGoes.length, 'thing')} to check first`}
                yes={free === 'email' ? 'Send anyway' : free === 'accept' ? 'Record anyway' : canEmail ? 'Mark sent anyway' : 'Get PDF anyway'}
                no="Look first"
                onYes={() => {
                  setFree(undefined)
                  if (free === 'email') setSending('email')
                  else if (free === 'accept') accept()
                  else markAndPrint()
                }}
                onNo={() => {
                  setFree(undefined)
                  beforeItGoes.find((b) => b.look)?.look?.()
                }}
              >
                {/* Each thing a row of its own that opens where it's put right (Colly, 14 December 2026: the list was bulleted
                    buttons, ragged and long). Rows, not buttons, so the two answers under them stay the only buttons. */}
                <ul className="look-rows">
                  {beforeItGoes.map((b) => (
                    <li key={b.key}>
                      {b.look ? (
                        <button
                          type="button"
                          onClick={() => {
                            setFree(undefined)
                            b.look!()
                          }}
                        >
                          <span>{b.words}</span>
                          <span className="go" aria-hidden="true">
                            ›
                          </span>
                        </button>
                      ) : (
                        <span>{b.words}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </Confirm>
            )}
            {saved && q.lines.length > 0 && (
              <div className="quote-done" role="group" aria-labelledby={`${q.id}-done`}>
                <h4 className="quote-subhead" id={`${q.id}-done`}>
                  Done another way
                </h4>
                {!recording ? (
                  <>
                    <p className="hint">{canEmail ? 'Sent it yourself, or the client said yes by phone: record it here.' : 'The client said yes by phone or in person: record it here.'}</p>
                    <div className="actions quote-send-row">
                      {canEmail && (
                        <button type="button" className="link quiet" onClick={() => setRecording('sent')}>
                          Mark as sent…
                        </button>
                      )}
                      <button type="button" className="link quiet" onClick={() => setRecording('accepted')}>
                        Mark accepted…
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="quote-send">
                    <label>
                      {recording === 'sent' ? 'Sent to the client on' : 'Accepted on'}
                      <input
                        type="date"
                        value={recording === 'sent' ? sentOn : acceptedOn}
                        max={irishToday()}
                        onChange={(e) => (recording === 'sent' ? setSentOn : setAcceptedOn)(e.target.value)}
                      />
                    </label>
                    <div className="actions">
                      {recording === 'sent' ? (
                        <button type="button" onClick={() => (beforeItGoes.length ? setFree('mark') : markAndPrint())} aria-busy={marking || undefined}>
                          {markLate ? 'Marking sent…' : 'Mark as sent'}
                        </button>
                      ) : (
                        <button type="button" onClick={() => (beforeItGoes.length ? setFree('accept') : accept())}>
                          Mark accepted
                        </button>
                      )}
                      <button type="button" className="link quiet" onClick={() => setRecording(undefined)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        </div>
      </section>
    </form>
    {looking && <ProductSheet view={view} id={looking} onClose={() => setLooking(undefined)} />}
    {making && (
      <NewProductSheet
        view={view}
        name={making.name}
        department={newDepartment}
        priced={mayPrice}
        onMade={(id) => setMade({ id, count: making.count })}
        onClose={() => setMaking(undefined)}
      />
    )}
    {screening && (
      <ScreenSheet
        view={view}
        days={days}
        free={screenFree}
        room={MAX_LINES - lines.length}
        was={screenWas}
        count={screening.count}
        kept={screenWas ? undefined : keptScreen.current}
        onKeep={keepScreen}
        onDone={landScreen}
        onRemove={screenWas ? () => remove(screenWas.head) : undefined}
        onClose={() => setScreening(undefined)}
      />
    )}
    {placing && <ScreenRoomSheet q={q} job={job} view={view} lines={lines} line={placing.line} onClose={() => setPlacing(undefined)} />}
    </>
  )
}

/** Where a job is on the map: its venue's pin, or else the first of its phases' venues that has one. */
const pinOf = (job: JobView): Pin | null => job.venue?.pin ?? job.phases.find((p) => p.venue?.pin)?.venue?.pin ?? null

/** New ids that stay the same from one draw to the next, so a line worked out afresh isn't a change each time. */
function useStableIds() {
  const made = useRef<string[]>([])
  let n = 0
  return () => (made.current[n++] ??= newId())
}

/**
 * What the client is shown of the lines (ADR 0295), chosen on the client's side before it goes and taking effect at once:
 * the lines, or each group's total alone; and with the lines, each one's price or only what it comes to. Off and off for
 * a job's first quote (Colly, 14 December 2026). The price each is only a choice while the lines are shown.
 */
function ClientShowsSwitches({ q }: { q: QuoteView }) {
  const { run, error } = useAct()
  // Turned at once under the finger, and then as the draft has it, from here or another device.
  const had = clientShowsOf(q)
  const [shows, setShows] = useState(had)
  useEffect(() => setShows(had), [had])
  const lines = shows !== 'totals'
  const set = (next: ClientShows) => {
    setShows(next)
    void run(() => client.mutate('quote.shows', { id: q.id, shows: next }))
  }
  return (
    <fieldset className="quote-shows">
      <legend className="quote-subhead">What the client sees</legend>
      <label className="signal">
        <input type="checkbox" role="switch" checked={lines} onChange={(e) => set(e.target.checked ? 'lines' : 'totals')} />
        <span>
          <b>Line items</b>
          <small>{lines ? 'Each line, how many and for how long, and what it comes to.' : 'Off: each group’s total only, like “Audio” and what it comes to.'}</small>
        </span>
      </label>
      <label className={lines ? 'signal' : 'signal off'}>
        <input type="checkbox" role="switch" checked={shows === 'prices'} disabled={!lines} onChange={(e) => set(e.target.checked ? 'prices' : 'lines')} />
        <span>
          <b>Price each</b>
          <small>{!lines ? 'Only with the line items.' : shows === 'prices' ? 'Each line’s price a day, or once, beside what it comes to.' : 'Off: each line shows only what it comes to.'}</small>
        </span>
      </label>
      <Refusal error={error} />
    </fieldset>
  )
}
