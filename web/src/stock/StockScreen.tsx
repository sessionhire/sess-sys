import {
  addDays,
  CATEGORY_IDEAS,
  dayLabel,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  itemByCode,
  newId,
  normaliseNumber,
  productCode,
  readCode,
  readProductCode,
  parseEuro,
  placeRange,
  plural,
  spanLabel,
  standing,
  STANDING_HEADINGS,
  listHeading,
  type Department,
  type ModelView,
  type PickList,
  type Tracking,
  type View,
  listed,
  PRODUCT_SORTS,
  productNameKey,
  productFilters,
  wholeNumber,
  shownName,
  nameWithLength,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { glideTo } from '../glide.ts'
import { useWindowed } from '../windowed.ts'
import { ListTools, PillGroup, useListChoices } from '../ListTools.tsx'
import { Beside, JobStatusPill, Top, useHash } from '../jobs/common.tsx'
import { ShortagesScreen } from './Shortages.tsx'
import { BuyOrHireScreen } from './BuyOrHire.tsx'
import { ConsumablesScreen } from './Consumables.tsx'
import { productName } from '../jobs/Kit.tsx'
import { Pending } from '../StatusPill.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { useToday, useView, useWide } from '../view.ts'
import { amountLabel, atLabel, numberLabel, productOfCode, ScanResult, TrackingChoice } from './common.tsx'
import { CountPage, CountScreen } from './Counts.tsx'
import { ItemRow } from './ItemRow.tsx'
import { ItemScreen } from './ItemScreen.tsx'
import { LostThisYear, RepairList } from './Faults.tsx'
import { TestingScreen } from './Inspections.tsx'
import { ImportStockScreen } from './ImportStock.tsx'
import { AddProductsScreen } from './AddProducts.tsx'
import { ToFinishScreen } from './ToFinish.tsx'
import { ClaimLabel, LabelsScreen, RunScreen, type ClaimMemory } from './Labels.tsx'
import { PlaceScreen } from './PlaceScreen.tsx'
import { CameraScanner, primeSound } from './Scanner.tsx'
import { BandShut, ScanBar, useScanBand } from './ScanBar.tsx'
import { PageAction, usePhone } from '../foot.tsx'
import { inApp } from '../native.ts'
import { ProductScreen } from './ProductScreen.tsx'
import { VehicleScreen, VehiclesScreen } from './Vehicles.tsx'
import { PlanScreen } from '../jobs/PlanScreen.tsx'
import { RackDesigner } from './RackDesigner.tsx'
import { BringInPurchasesScreen, PurchaseScreen, PurchasesScreen } from './Purchases.tsx'
import { asksLength, LengthField, LengthTidyScreen } from './CableLength.tsx'
import { ColourField, colourFrom, ColourTidyScreen } from './ProductColour.tsx'
import { LongSubhireScreen, SubhireOverviewScreen } from './SubhireOverview.tsx'
import { RacksScreen, sizeFrom, SizeFields, sizeTypedOf, suppliersOf, whoseFrom, WhoseFields, whoseTypedOf } from './Racks.tsx'
import { PackagesScreen } from './Packages.tsx'
import { EarningsScreen } from './Earnings.tsx'
import { CategoriesScreen } from './Categories.tsx'
import './stock.css'
import { PLACES, STOCK, type Trail } from '../Up.tsx'
import { StockViews } from '../Views.tsx'
import { SupplierScreen, SuppliersScreen } from './Suppliers.tsx'
import { productPhotoOf, Thumb } from '../Picture.tsx'
import { departmentIcon, kitIcon } from './kitIcon.ts'
import { Heading, Icon } from '../Icon.tsx'
import { inKitOf, Narrowed, useMyKitDepartment, useNarrowed } from '../Narrowed.tsx'
import { LongOverdue, splitStillOut, StillOutRow } from './StillOut.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * Stock (ADR 0013): the catalogue of products, the numbered items of each,
 * where everything is kept, and what's counted; the kit on jobs that's
 * short (ADR 0014); labels (ADR 0015); the camera, to scan them (ADR 0016);
 * the pick lists going out and still out (ADR 0017); and faults and
 * missing kit waiting to be sorted out (ADR 0018); and inspections due
 * (ADR 0020). The catalogue, places, labels, counting, testing and repairs
 * are pages along Stock's row (ADR 0041: #stock, #stock/places,
 * #stock/labels, #stock/count, #stock/testing, #stock/repairs). A product,
 * item or place opens on its own page (#stock/product/<id>,
 * #stock/item/<id>, #stock/place/<id>), a run of labels on its own
 * (#stock/labels/<id>), and a count's on #stock/count/<id> (ADR 0030).
 * The company's vehicles are along the row too (#stock/vehicles), each on
 * #stock/vehicles/<id> (ADR 0047). Racks are along it too (#stock/racks, ADR 0074), and packages beside them
 * (#stock/packages, ADR 0116; once on Money's price list, which links across), what each product has earned
 * (#stock/earnings, ADR 0249), the products' categories, each renamed on every product in it (#stock/categories, ADR 0265), and the purchase list
 * (#stock/buy, each request on #stock/buy/<id>, a list brought in at #stock/buy/bring-in; ADR 0077); the suppliers we hire kit in
 * from (#stock/suppliers, each on #stock/suppliers/<id>, or ~<name> for a name with no details yet; ADR 0253), and every job's sub-hire
 * by where it's at (#stock/subhire, ADR 0256), with each sub-hire over several shows on #stock/subhire/<id> (ADR 0258), and the
 * shortage forecast, what to hire in and by when (#stock/shortages, ADR 0280).
 * The stock list is brought in at #stock/import (ADR 0026).
 * Everything works with no signal and syncs later, like the rest of the app.
 */
export function StockScreen() {
  const view = useView()
  const hash = useHash()
  const wide = useWide()
  const mayStock = useAccess().can('stock')
  if (hash === '#stock/places') return <PlacesScreen view={view} />
  if (hash === '#stock/repairs') return <RepairsScreen view={view} />
  if (hash === '#stock/import') return <ImportStockScreen view={view} />
  if (hash === '#stock/add') return <AddProductsScreen view={view} />
  if (hash === '#stock/finish') return <ToFinishScreen view={view} />
  if (hash === '#stock/labels') return <LabelsScreen view={view} />
  if (hash === '#stock/testing') return <TestingScreen view={view} />
  if (hash === '#stock/count') return <CountScreen view={view} />
  if (hash === '#stock/vehicles') return <VehiclesScreen view={view} />
  if (hash === '#stock/racks') return <RacksScreen view={view} />
  if (hash === '#stock/packages') return <PackagesScreen view={view} />
  if (hash === '#stock/earnings') return <EarningsScreen view={view} />
  if (hash === '#stock/categories') return <CategoriesScreen view={view} />
  if (hash === '#stock/lengths') return <LengthTidyScreen view={view} />
  if (hash === '#stock/colours') return <ColourTidyScreen view={view} />
  if (hash === '#stock/buy') return <PurchasesScreen view={view} />
  if (hash === '#stock/suppliers') return <SuppliersScreen view={view} />
  if (hash === '#stock/subhire') return <SubhireOverviewScreen view={view} />
  if (hash === '#stock/shortages') return <ShortagesScreen view={view} />
  if (hash === '#stock/buy-or-hire') return <BuyOrHireScreen view={view} />
  if (hash === '#stock/consumables') return <ConsumablesScreen view={view} />
  const [, long] = /^#stock\/subhire\/(.+)$/.exec(hash) ?? []
  if (long) return <LongSubhireScreen view={view} id={decodeURIComponent(long)} />
  if (hash === '#stock/buy/bring-in') return <BringInPurchasesScreen view={view} />
  const [, supplier] = /^#stock\/suppliers\/(.+)$/.exec(hash) ?? []
  if (supplier) return <SupplierScreen key={supplier} view={view} said={decodeURIComponent(supplier)} />
  const [, buy] = /^#stock\/buy\/(.+)$/.exec(hash) ?? []
  if (buy) return <PurchaseScreen key={buy} view={view} id={decodeURIComponent(buy)} />
  const [, rack] = /^#stock\/racks\/(.+)$/.exec(hash) ?? []
  if (rack) return <RackDesigner key={rack} view={view} id={decodeURIComponent(rack)} />
  // The vehicles' planner (ADR 0179): #stock/vehicles/week/<monday>[/days], #stock/vehicles/month/<first>.
  if (/^#stock\/vehicles\/(week|month)(\/|$)/.test(hash)) return <PlanScreen view={view} hash={hash} home="stock" />
  const [, vehicle] = /^#stock\/vehicles\/(.+)$/.exec(hash) ?? []
  if (vehicle) return <VehicleScreen key={vehicle} view={view} id={decodeURIComponent(vehicle)} />
  const [, count] = /^#stock\/count\/(.+)$/.exec(hash) ?? []
  if (count) return <CountPage key={count} view={view} id={decodeURIComponent(count)} />
  const [, run] = /^#stock\/labels\/(.+)$/.exec(hash) ?? []
  if (run) return <RunScreen key={run} view={view} id={decodeURIComponent(run)} />
  const [, kind, id, part] = /^#stock\/(product|item|place)\/([^/]+)(?:\/([a-z]+))?$/.exec(hash) ?? []
  const open = id ? decodeURIComponent(id) : ''
  // Keyed by the record, so a form left open on one page isn't still open on the next.
  const record =
    kind === 'product' ? (
      <ProductScreen key={open} view={view} id={open} part={part} bare={wide} />
    ) : kind === 'item' ? (
      <ItemScreen key={open} view={view} id={open} part={part} bare={wide} />
    ) : kind === 'place' ? (
      <PlaceScreen key={open} view={view} id={open} bare={wide} />
    ) : undefined
  // On a laptop the catalogue keeps a column of its own (audit finding 25), with its search, beside the open record or the rest of the tab; on a phone the record is a page of its own.
  if (wide) {
    const product = kind === 'product' ? open : kind === 'item' ? view.warehouse.assets.get(open)?.modelId : undefined
    return (
      <Beside
        view={view}
        title="Stock"
        className="warehouse"
        views={<StockViews view={view} current="catalogue" />}
        heading="Catalogue"
        add={mayStock ? { key: 'product', label: 'New product' } : undefined}
        list={<StockCard view={view} current={product} />}
        open={kind && `${kind}/${open}`}
        up={recordTrail(view, kind, open)}
      >
        {record ?? <StockRest view={view} />}
      </Beside>
    )
  }
  return record ?? <Catalogue view={view} />
}

/** Where an open product, item or place sits under Stock, for the breadcrumbs beside the catalogue. */
function recordTrail(view: View, kind: string | undefined, id: string): Trail {
  const w = view.warehouse
  if (kind === 'product') return { steps: [STOCK], here: shownName(w.models.find((m) => m.id === id)) }
  if (kind === 'place') return { steps: [STOCK, PLACES], here: w.places.find((p) => p.id === id)?.name }
  const a = w.assets.get(id)
  if (!a) return { steps: [STOCK] }
  const model = a.model && !a.model.mistake ? a.model : undefined
  return { steps: model ? [STOCK, { href: `#stock/product/${model.id}`, label: model.name }] : [STOCK], here: numberLabel(a) }
}

function Catalogue({ view }: { view: View }) {
  // While something is typed in the search, what it finds is all there is on a phone: the day's cards under it step aside, so the
  // finds aren't pushed down or followed by today's pick lists (UX sweep, 6 November 2026, move 8). Beside it on a laptop, they stay.
  const [searching, setSearching] = useState(false)
  const mayStock = useAccess().can('stock')
  const findToReport = () => {
    const field = document.querySelector<HTMLInputElement>('.app.warehouse input[type="search"]')
    // Up this page to the search, glided to as it's the same page; the field's own focus ring says where it landed.
    if (field) glideTo(field, { block: 'center', focus: field })
  }
  return (
    <div className="app warehouse">
      <Top view={view} title="Stock" views={<StockViews view={view} current="catalogue" />} heading="Catalogue" add={mayStock ? { key: 'product', label: 'New product' } : undefined} />

      {/* For a role that doesn't run the stock, the one thing it can do here first, in the link's words (Move 9 of the sweep of 6 November
          2026): reporting broken or missing kit, from the item, found below or by its label (ADR 0034). */}
      {!mayStock && !searching && (
        <section className="card report-kit" aria-label="Broken or missing kit">
          <h2>Broken or missing kit</h2>
          <p>Find it below or scan its label, then report it from its page, so it's checked before it goes out again.</p>
          <button type="button" className="link" onClick={findToReport}>
            Report it ›
          </button>
        </section>
      )}

      {/* Kit in the warehouse that isn't on the list yet: anyone adds it (ADR 0203). */}
      {!mayStock && !searching && (
        <section className="card report-kit" aria-label="Kit not on the list yet">
          <h2>Kit not on the list yet</h2>
          <p>Photograph it and Claude fills in what it is, for you to check and add.</p>
          <a className="link" href="#stock/add">
            Add products ›
          </a>
        </section>
      )}

      <StockCard view={view} onSearching={setSearching} />

      {!searching && <StockRest view={view} />}
    </div>
  )
}

/** What goes out and comes back today: under the catalogue on a phone, beside it on a laptop. The rest is along the row. */
function StockRest({ view }: { view: View }) {
  return (
    <>
      <PickLists view={view} />

      <ShortKit view={view} />
    </>
  )
}

/** Where kit is kept, on a page along Stock's row (ADR 0041). */
function PlacesScreen({ view }: { view: View }) {
  const mayAdd = useAccess().can('stock')
  return (
    <div className="app warehouse">
      <Top view={view} title="Stock" views={<StockViews view={view} current="places" />} heading="Places" add={mayAdd ? { key: 'place', label: 'New place' } : undefined} />
      <Places view={view} />
    </div>
  )
}

/** Faults and missing kit waiting to be sorted out (ADR 0018), on a page along Stock's row. */
function RepairsScreen({ view }: { view: View }) {
  return (
    <div className="app warehouse">
      <Top view={view} title="Stock" views={<StockViews view={view} current="repairs" />} heading="Repairs" />
      {view.faults.open.length === 0 ? (
        <section className="card">
          <Empty>Nothing is waiting to be repaired or found. Faults and missing kit are reported from an item's or a product's page.</Empty>
          <LostThisYear view={view} />
        </section>
      ) : (
        <RepairList view={view} />
      )}
    </div>
  )
}

/**
 * What a search finds among the numbered items: the one its number or old tag names exactly, an old tag from before Session Hire's
 * labels first, as a scan reads it (ADR 0026); and the others it's part of, once there's enough typed to mean something, one added
 * by mistake only by its exact number.
 */
function itemsFound(w: View['warehouse'], search: string) {
  const q = search.trim().toLowerCase()
  const number = normaliseNumber(search)
  const exact = w.byOldNumber.get(q) ?? (number ? w.byNumber.get(number) : undefined)
  const items =
    q.length >= 3
      ? [...w.assets.values()]
          .filter((a) => a !== exact && a.retiredReason !== 'mistake' && [a.number, a.serial, a.oldNumber, ...a.formerNumbers].some((t) => t.toLowerCase().includes(q)))
          .sort((a, b) => a.number.localeCompare(b.number))
          .slice(0, 20)
      : []
  return { q, number, exact, items }
}

/**
 * The catalogue: the search, the camera, the department filters, the products and adding one; `current` marks the one open beside
 * it, and `onSearching` hears whether anything is typed in the search.
 */
/** Where a number is typed on the catalogue when the camera can't be used: its search box, which a phone may have scrolled past. */
const FIND_ABOVE = 'in the Find box above'

function StockCard({ view, current, onSearching }: { view: View; current?: string; onSearching?: (searching: boolean) => void }) {
  const w = view.warehouse
  const access = useAccess()
  const mayAdd = access.can('stock')
  const mayBring = access.can('settings')
  const wide = useWide()
  const [department, setDepartment] = useState<Department | 'all'>('all')
  // Filter and sort (ADR 0099), the department first among the filters: ours or dry hire (ADR 0075) once there's any dry hire to tell apart, the
  // category, and whether any is in stock; in the order chosen.
  const [choices, setChoices] = useListChoices('products')
  const filters = useMemo(() => productFilters(w.models), [w.models])
  const [search, setTyped] = useState('')
  const setSearch = (typed: string) => {
    setTyped(typed)
    onSearching?.(typed.trim() !== '')
  }
  const { q, number, exact, items } = itemsFound(w, search)
  const words = q.split(/\s+/).filter(Boolean)
  // A label that isn't on anything yet (ADR 0015): one from a run, or anything typed as a label rather than a bare number.
  // A product's code on its own, "0123" as on a bag of cables (ADR 0195), opens the product, before any SH- number written short.
  const own = readProductCode(search) ? productOfCode(search, w) : undefined
  const unclaimed = number && !exact && !own && (view.labels.runOf(number) || /^\s*sh|\/a\//i.test(search) || readCode(search)) ? number : undefined
  const searchField = useRef<HTMLInputElement>(null)
  const claimField = useRef<HTMLInputElement>(null)
  const memory = useRef<ClaimMemory>({ product: '', where: '' })
  const [claimed, setClaimed] = useState('')
  const [camera, setCamera] = useState(false)
  const [cameraFailed, setCameraFailed] = useState(false)
  // The item the camera last read, shown under it while it stays on for the next (audit finding 18).
  const [scanned, setScanned] = useState('')
  const lastRead = camera && scanned ? w.assets.get(scanned) : undefined
  // On a phone, the pick list's way of scanning (ADR 0276): Scan in the foot's bar, with the answer to the last read over it, and
  // in a browser the camera a band under the top bar that opens down out of it; the phone apps hold their own camera at the top.
  const phone = usePhone()
  const band = useScanBand<HTMLDivElement>(phone && camera && !inApp())
  /** A code the camera read that isn't an item's, a product's or a new label's: put in the search, and said in the bar. */
  const [searchedRead, setSearchedRead] = useState('')
  const searchForm = useRef<HTMLFormElement>(null)
  const justClaimed = claimed && !search.trim() ? w.assets.get(claimed) : undefined
  const matches = (m: ModelView) => {
    const text = `${nameWithLength(m)} ${m.code} ${productCode(m)} ${m.category} ${DEPARTMENT_LABELS[m.department]}`.toLowerCase()
    return words.every((x) => text.includes(x))
  }
  const found = w.models.filter(matches)
  const searched = found.filter((m) => department === 'all' || m.department === department)
  const shown = listed(searched, filters, PRODUCT_SORTS, choices)
  const count = (d: Department) => w.models.filter((m) => m.department === d).length
  // The departments are in Filter, as pills (audit of 3 December 2026, U1), where the Jobs list keeps its own: on the page they
  // were three or four rows on a phone between the search and the first product. One on shows as a chip under Filter, as every
  // filter does, so a catalogue that is only Lighting never looks like the whole of it. Pressing the one that's on takes it off.
  const stocked = DEPARTMENTS.filter((d) => count(d) > 0)
  const departmentPills = stocked.length > 0 && (
    <PillGroup label="Department">
      {stocked.map((d) => (
        <button key={d} type="button" data-egg-hold="loadout" aria-pressed={department === d} onClick={() => setDepartment(department === d ? 'all' : d)}>
          <Icon name={departmentIcon(d)} />
          {DEPARTMENT_LABELS[d]} ({count(d)})
        </button>
      ))}
    </PillGroup>
  )

  // A scanner types a label's number and Enter: straight to the item, or to saying what a new label is on.
  const go = (e: FormEvent) => {
    e.preventDefault()
    if (own) location.hash = `#stock/product/${own.id}`
    else if (exact) location.hash = `#stock/item/${exact.id}`
    else if (unclaimed) claimField.current?.focus()
    else if (items.length === 1) location.hash = `#stock/item/${items[0]!.id}`
    else if (shown.length === 1) location.hash = `#stock/product/${shown[0]!.id}`
  }
  // Ready for the next label: the camera's still on, or the search is, for a scanner that types.
  const onClaimed = (id: string) => {
    setClaimed(id)
    setSearch('')
    if (!camera) searchField.current?.focus()
  }
  // Read by the camera: an item's label or its maker's serial shows it under the camera, which stays on; a product's stock code opens the product; a label on nothing yet asks what it's on.
  const onRead = (code: string) => {
    // A product's code on its own (ADR 0195), as on a bag of cables, is the product, before any SH- number written short.
    const own = readProductCode(code) ? productOfCode(code, w) : undefined
    const found = own ? undefined : itemByCode(w, code)
    // A cable label's code is its product's stock code (ADR 0095): straight to the product.
    const read = code.trim().toLowerCase()
    const coded = found ? [] : own ? [own] : w.models.filter((m) => m.code && m.code.toLowerCase() === read)
    setSearchedRead('')
    if (found) {
      setScanned(found.id)
      setSearch('')
    } else if (coded.length === 1) {
      location.hash = `#stock/product/${coded[0]!.id}`
    } else {
      setScanned('')
      setSearch(code)
      setSearchedRead(code)
    }
  }
  const closeCamera = () => {
    setCamera(false)
    setScanned('')
    setSearchedRead('')
  }
  const switchCamera = () => {
    if (camera) return closeCamera()
    primeSound()
    setCamera(true)
  }
  // The camera turned on with the page at its head, where the catalogue's title, views and search are over the band: the page
  // glides up until the band is held under the top bar, as the apps' camera is held at the top, with the list straight under it.
  // Scrolled into the list already, the band is held there from the start, and the page stays.
  const banded = phone && camera && !inApp()
  useEffect(() => {
    const el = band.ref.current
    const next = el?.nextElementSibling
    if (!banded || !el || !(next instanceof HTMLElement)) return
    const held = parseFloat(getComputedStyle(el).top) || 0
    if (el.getBoundingClientRect().top > held + 2) glideTo(next, { block: 'start' })
  }, [banded])
  // On a phone a read that asks for more brings the page to it, under the camera: a new label to what it's on, a code that only
  // the search can place to what the search finds. The answer is in the bar; this is where to act on it.
  useEffect(() => {
    if (!phone || !camera || !(unclaimed || searchedRead)) return
    const frame = requestAnimationFrame(() => {
      const to = (unclaimed && document.querySelector<HTMLElement>('.app.warehouse form.claim')) || searchForm.current
      if (to) glideTo(to, { block: 'start', mark: to })
    })
    return () => cancelAnimationFrame(frame)
  }, [phone, camera, unclaimed, searchedRead])
  // What the bar says about the last read, on a phone with the camera on.
  const answer = !phone || !camera ? undefined : lastRead ? (
    <ScanResult>
      <ItemRow view={view} a={lastRead} />
    </ScanResult>
  ) : justClaimed ? (
    <ScanResult key={`added-${justClaimed.id}`}>
      Added <a href={`#stock/item/${justClaimed.id}`}>{justClaimed.number}</a> ({shownName(justClaimed.model) ?? 'an item'})
      {(justClaimed.placeId || justClaimed.caseId) && ` ${atLabel(justClaimed, w)}`}.
    </ScanResult>
  ) : unclaimed ? (
    <ScanResult key={`new-${unclaimed}`}>{mayAdd ? `${unclaimed} isn't on anything yet. Say which product it's on, under the camera.` : `${unclaimed} isn't on an item yet.`}</ScanResult>
  ) : searchedRead && search === searchedRead ? (
    <ScanResult key={`read-${searchedRead}`}>{`Read ${searchedRead}. No item has it as its number: what the search finds is under the camera.`}</ScanResult>
  ) : undefined

  return (
    <section className="card plain stock-card" aria-label="Catalogue">
      {/* On a phone, a heading of its own, so the strip of parts names it with the day's cards under it (ADR 0033; UX sweep, 6 November
          2026, move 8), with its count once there's one and the copy has arrived, as Home's headed counts have. On a laptop it's the
          column beside them that keeps its place as the page scrolls, unheaded as every list beside a record is, so no strip comes over
          it. */}
      {!wide && <Heading icon="kit">Catalogue{w.models.length > 0 && !view.copying ? ` (${w.models.length})` : ''}</Heading>}
      {/* First in the list, as every list's add is (UX sweep, 6 November 2026, move 1): a plain fold where the eye lands, not after
          two hundred products. A new product starts in the department the list is narrowed to. */}
      {mayAdd && (
        <Fold label="New product" from="product">
          <NewProduct view={view} department={department === 'all' ? 'audio' : department} />
        </Fold>
      )}
      <form role="search" className="scan-row" onSubmit={go} ref={searchForm}>
        <SearchField
          ref={searchField}
          className="search"
          type="search"
          enterKeyHint="go"
          placeholder="Find a product, number or serial"
          value={search}
          onChange={(e) => {
            const typed = e.target.value
            setSearch(typed)
            // A label's whole number, on one item and nothing else, opens that item as it's typed or read, with no Go to press (UX
            // sweep, 6 November 2026, move 8). A shorter one may be on its way to another, and a number the item had before is said
            // on its row first, so those wait for Go.
            const whole = wholeNumber(typed)
            const found = whole ? itemsFound(w, typed) : undefined
            if (found?.exact && found.exact.number === whole && found.items.length === 0) location.hash = `#stock/item/${found.exact.id}`
          }}
          aria-label="Find"
        />
        {/* On a phone Scan is the bar's, in the foot. */}
        {!phone && (
          <button type="button" aria-pressed={camera} onClick={switchCamera}>
            Scan
          </button>
        )}
      </form>
      {band.open ? (
        <div ref={band.ref} className={band.className}>
          {camera ? <CameraScanner onRead={onRead} onStop={closeCamera} typeWhere={FIND_ABOVE} onProblem={setCameraFailed} /> : <BandShut />}
        </div>
      ) : (
        camera && <CameraScanner onRead={onRead} onStop={closeCamera} small={!!unclaimed} typeWhere={FIND_ABOVE} />
      )}
      {phone && (
        <PageAction>
          <ScanBar className="stock-bar" scanLabel="Scan a label" camera={camera} cameraFailed={cameraFailed} onScan={switchCamera}>
            {answer}
          </ScanBar>
        </PageAction>
      )}
      {/* The item read, on the one item row: whether it's out, missing or can't go out, as well as where it's kept (UX sweep,
          6 November 2026, move 3). On a phone it's in the bar. */}
      {lastRead && !phone && (
        <ScanResult onClose={closeCamera}>
          <ItemRow view={view} a={lastRead} />
          <p>Scan the next label.</p>
        </ScanResult>
      )}
      {justClaimed && !(phone && camera) && (
        <p className="added" role="status">
          Added <a href={`#stock/item/${justClaimed.id}`}>{justClaimed.number}</a> ({shownName(justClaimed.model) ?? 'an item'})
          {(justClaimed.placeId || justClaimed.caseId) && ` ${atLabel(justClaimed, w)}`}. Scan the next label.
        </p>
      )}
      {/* Putting a label on an item is stock's (audit finding 9): a role without it is told the label is free. */}
      {unclaimed && !mayAdd && <p className="hint">{unclaimed} isn't on an item yet.</p>}
      {unclaimed && mayAdd && <ClaimLabel key={unclaimed} number={unclaimed} view={view} memory={memory} productField={claimField} onClaimed={onClaimed} />}
      {w.models.length > 0 && (
        <ListTools
          name="products"
          items={searched}
          filters={filters}
          sorts={PRODUCT_SORTS}
          choices={choices}
          onChange={setChoices}
          shown={shown.length}
          what="products"
          lead={departmentPills || undefined}
          leadActive={department === 'all' ? [] : [{ key: 'department', label: DEPARTMENT_LABELS[department], off: () => setDepartment('all') }]}
          onClear={() => setDepartment('all')}
          total={found.length}
        />
      )}
      {(exact || items.length > 0) && (
        <ul className="item-list" aria-label="Items found">
          {[...(exact ? [exact] : []), ...items].map((a) => (
            <li key={a.id}>
              <ItemRow view={view} a={a} note={a.number !== number && number && a.formerNumbers.includes(number) ? `Had ${number} before` : undefined} />
            </li>
          ))}
        </ul>
      )}
      {shown.length === 0 && searched.length > 0 && !exact && !unclaimed && items.length === 0 && <p className="empty">No product here matches those filters.</p>}
      {searched.length === 0 && !exact && !unclaimed && items.length === 0 && (
        <Empty>
          {w.models.length === 0 && mayAdd && (
            <>
              Add the first one under New product{mayBring && <>, or <a href="#stock/import">bring in the stock list</a></>}.
            </>
          )}
        </Empty>
      )}
      {/* Search first; for a browse, twenty in the laptop's column, which has nothing under it, and five on a phone, where the pick
          lists are under it (audit, 20 October 2026, finding 97). A search on a phone has nothing under it either. */}
      <ShowAll items={shown} limit={wide || q ? 20 : 5} name="catalogue" what={department === 'all' ? 'products' : `${DEPARTMENT_LABELS[department].toLowerCase()} products`} keep={(m) => m.id === current}>
        {(rows) => <ProductRows rows={rows} current={current} />}
      </ShowAll>
    </section>
  )
}

/**
 * The products listed, drawn only near the screen (audit, 20 October 2026,
 * finding 97): Show all on three hundred products builds a few dozen rows,
 * as Jobs does (ADR 0050), and Back finds its place by them (places.ts).
 */
function ProductRows({ rows, current }: { rows: readonly ModelView[]; current: string | undefined }) {
  const win = useWindowed('products', rows, (m) => m.id, 64)
  const faults = useView().faults
  return (
    <ul className="job-list windowed" ref={win.list} style={win.style}>
      {win.rows.map((m, i) => (
        <li key={m.id} ref={win.row(m.id)} data-place={m.id} aria-setsize={rows.length} aria-posinset={win.start + i + 1}>
          <a className="job-row" href={`#stock/product/${m.id}`} aria-current={m.id === current ? 'page' : undefined}>
            <Thumb icon={kitIcon(m)} src={productPhotoOf(m)} />
            <div>
              <b>{nameWithLength(m)}</b>
              <p>{[m.category, DEPARTMENT_LABELS[m.department]].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="side">
              <Pending pending={m.pending} />
              <small>{amountLabel(m)}</small>
              {/* What can't go out, where people look for kit (audit, 5 November 2026, finding 69). */}
              {faults.unusable(m.id) > 0 && <small className="flag bad">{faults.unusable(m.id).toLocaleString('en-IE')} can't go out</small>}
            </div>
          </a>
        </li>
      ))}
    </ul>
  )
}

/**
 * Every line of kit short on a day from today on, soonest first: first the ones Home counts, under its count's words and
 * number, then the rest; the first few of each, then the rest on request.
 */
function ShortKit({ view }: { view: View }) {
  // Opened from a count on Home, the kit it counted, a department's or everyone's (audit, 20 October 2026, finding 4); from
  // anywhere else, a head's own kit (Move 3 of the sweep of 6 November 2026).
  const [department, widen] = useNarrowed('#stock', useMyKitDepartment())
  const today = useToday()
  const short = view.kit.short.filter((l) => inKitOf(department)(l.model))
  // Home's count is of the confirmed jobs' lines whose kit is held in the next fortnight (Move 3 of the sweep of 6 November 2026).
  const counted = standing(view, today, { department })['kit-short']
  const rest = short.filter((l) => !counted.includes(l))
  if (view.kit.short.length === 0) return null
  const row = (l: (typeof short)[number]) => (
    <li key={l.id}>
      <a className="job-row" href={`#jobs/${l.projectId}/kit`}>
        <div>
          <b>
            {productName(l)}: short {l.short}
          </b>
          <p>
            {l.job?.name ?? 'A job'} · {dayLabel(l.shortDay!)}
            {l.shortDays > 1 && ` and ${plural(l.shortDays - 1, 'more day')}`}
          </p>
        </div>
        <div className="side">{l.job && <JobStatusPill status={l.job.status} pending={l.pending} />}</div>
      </a>
    </li>
  )
  const lines = (ls: typeof short) => (
    <>
      <ul className="job-list">{ls.slice(0, 5).map(row)}</ul>
      {ls.length > 5 && (
        <details>
          <summary>{ls.length - 5} more</summary>
          <ul className="job-list">{ls.slice(5).map(row)}</ul>
        </details>
      )}
    </>
  )
  // None of their department's while others are short: said quietly, as healthy is, with the way to the others' rather than no
  // card at all, as "Show all departments" is the one way to widen (ADR 0034).
  return (
    <section className={short.length > 0 ? 'card kit-short' : 'card'} aria-label="Kit short">
      <Heading icon={short.length > 0 ? 'attention' : 'kit'}>Kit short</Heading>
      <Narrowed department={department} onWiden={widen} kit />
      {short.length === 0 ? (
        <p className="empty">None of this department's kit is short.</p>
      ) : (
        <p className="hint">
          On jobs from today on, once the confirmed jobs on the same days have theirs. Quotes and enquiries show what they'd need if they go ahead.
        </p>
      )}
      {counted.length > 0 && (
        <>
          <h3 className="group">{listHeading(STANDING_HEADINGS['kit-short'], counted.length)}</h3>
          {lines(counted)}
        </>
      )}
      {rest.length > 0 && (
        <>
          <h3 className="group">{listHeading('Later, or not confirmed yet', rest.length)}</h3>
          {lines(rest)}
        </>
      )}
      {/* The same added up by product, with the day to order each by (ADR 0280). */}
      {short.length > 0 && (
        <p>
          <a href="#stock/shortages">What to hire in, and by when</a>
        </p>
      )}
    </section>
  )
}

/** Jobs going out in the next two weeks or on now, each opening its pick list (ADR 0017), and the jobs with kit to check back in (ADR 0109). */
function PickLists({ view }: { view: View }) {
  const { soon } = view.moves
  const today = useToday()
  // Home's counts of them are these lists' lengths, under the same words (Move 3 of the sweep of 6 November 2026): what's still
  // to pick for today or tomorrow, the rest of the fortnight's, and what's to check back in.
  const lists = standing(view, today)
  const toPick = lists['to-pick']
  const stillOut = lists['still-out']
  const { recent: recentOut, long: longOut } = splitStillOut(stillOut)
  const later = soon.filter((p) => !toPick.includes(p))
  if (soon.length === 0 && stillOut.length === 0) return null
  // The word Home used for the same jobs, so the tile's count is found here (audit, 5 November 2026, finding 92).
  const when = (s: { start: string; end: string } | undefined) =>
    !s || s.end < today ? '' : s.start < today ? 'On now: ' : s.start === today ? 'Today: ' : s.start === addDays(today, 1) ? 'Tomorrow: ' : ''
  const row = (p: PickList) => (
    <li key={p.job.id}>
      <a className="job-row" href={`#jobs/${p.job.id}/pick`}>
        <div>
          <b>{p.job.name}</b>
          <p>
            {when(p.job.span)}
            {p.job.span ? spanLabel(p.job.span) : 'No dates yet'}
          </p>
        </div>
        <div className="side">
          <small className={`flag ${p.out >= p.need ? 'ok' : ''}`}>
            {p.out} of {p.need} out
          </small>
        </div>
      </a>
    </li>
  )
  return (
    <section className="card pick-lists" aria-label="Pick lists">
      <Heading icon="pick-list">Pick lists</Heading>
      {/* Today's work first, then what's late back, latest first with the rest on request (audit, 20 October 2026, finding 99; ADR 0017). */}
      {toPick.length > 0 && (
        <>
          <h3 className="group">{listHeading(STANDING_HEADINGS['to-pick'], toPick.length)}</h3>
          <ul className="job-list">{toPick.map(row)}</ul>
        </>
      )}
      {later.length > 0 && (
        <>
          <h3 className="group">Going out in the next two weeks</h3>
          <ul className="job-list">{later.map(row)}</ul>
        </>
      )}
      {stillOut.length > 0 && (
        <>
          <h3 className="group">{listHeading(STANDING_HEADINGS['still-out'], stillOut.length)}</h3>
          {/* Past its days to come back and two more stays in view, amber, under the fold too (ADR 0109). */}
          {recentOut.length > 0 && (
            <ShowAll items={recentOut} limit={5} what="jobs" keep={(k) => k.late}>
              {(rows) => (
                <ul className="job-list">
                  {rows.map((k) => (
                    <StillOutRow key={k.job.id} k={k} />
                  ))}
                </ul>
              )}
            </ShowAll>
          )}
          <LongOverdue view={view} kits={longOut} />
        </>
      )}
    </section>
  )
}

/**
 * A new product for the stock list. On Stock it opens the new product's page; from a quote's Add kit (in a sheet over the quote)
 * it starts with the name that found nothing, can take its hire price a day for the price list, and hands the new product back
 * to go on the quote.
 */
export function NewProduct({
  view,
  department,
  name: start = '',
  priced,
  onMade,
}: {
  view: View
  department: Department
  name?: string
  /** Asks its hire price a day too, for the price list: where it's made for a quote, by someone who prices them. */
  priced?: boolean
  onMade?: (id: string) => void
}) {
  const w = view.warehouse
  const blank = { name: '', department, category: '', tracking: 'serialised' as Tracking, isCase: false, value: '', day: '', colour: '' }
  const [f, setF] = useState({ ...blank, name: start })
  const [whose, setWhose] = useState(whoseTypedOf())
  const [size, setSize] = useState(sizeTypedOf())
  const cable = asksLength(f.name, f.category, '')
  const { run, error, refuse } = useAct()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const name = f.name.trim()
    if (!name) return
    const value = parseEuro(f.value)
    if (value.reason !== undefined) return refuse(value.reason)
    const valueCents = value.cents
    const day = parseEuro(f.day)
    if (day.reason !== undefined) return refuse(day.reason)
    const owned = whoseFrom(whose)
    if (!owned.whose) return refuse(owned.reason)
    const sized = sizeFrom(size, w.models)
    if (!sized.size) return refuse(sized.reason)
    const hue = colourFrom(f.colour)
    if (hue.reason !== undefined) return refuse(hue.reason)
    // A name, a length and a colour together make a product (ADR 0202, 0247): "XLR" 5 m long and "XLR" 10 m long are two.
    const taken = w.models.find((m) => productNameKey(m) === productNameKey({ name, lengthM: sized.size.lengthM, colour: hue.colour }))
    if (taken) return refuse(`There's already a product called ${nameWithLength(taken)}.`)
    const id = newId()
    const args = {
      ...owned.whose,
      ...sized.size,
      id,
      name,
      colour: hue.colour,
      department: f.department,
      category: f.category.trim(),
      tracking: f.tracking,
      isCase: f.isCase && f.tracking === 'serialised',
      valueCents,
      notes: '',
    }
    // A refusal brings what was typed back, unless the next thing has been typed since.
    const cleared = { ...blank, department: f.department }
    setF(cleared)
    void run(async () => {
      await client.mutate('model.create', args)
      if (priced && day.cents !== null) await client.mutate('price.product', { modelId: id, dayCents: day.cents })
    }).then((ok) => {
      if (ok && onMade) onMade(id)
      else if (ok) {
        setSize(sizeTypedOf())
        // A new product of our own has nothing yet, so it opens where its items and counts go in (ADR 0082).
        location.hash = args.dryHire ? `#stock/product/${id}` : `#stock/product/${id}/items`
      } else setF((now) => (now === cleared ? f : now))
    })
  }
  const categories = [...new Set([...w.categories, ...CATEGORY_IDEAS])]
  return (
    <form className="grid-form" onSubmit={submit}>
      <label className="wide">
        Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. d&b Y10P, XLR, Amp rack" required />
      </label>
      {cable && <LengthField name={f.name} length={size.length} onChange={(n) => (setF({ ...f, name: n.name }), setSize({ ...size, length: n.length }))} />}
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
        Category <input list="category-names" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="e.g. Speakers" />
      </label>
      <ColourField name={f.name} colour={f.colour} models={w.models} onChange={(n) => setF({ ...f, ...n })} />
      <TrackingChoice tracking={f.tracking} isCase={f.isCase} onChange={(t) => setF({ ...f, ...t })} />
      <WhoseFields f={whose} onChange={setWhose} suppliers={suppliersOf(view)} />
      <label className="wide">
        {whose.dryHire ? 'To buy one, in euro' : 'Value of one, in euro'} <span className="optional">(optional)</span>
        <span className="hint" id="product-value-hint" aria-hidden="true">
          What it would cost to replace.
        </span>
        <input
          aria-describedby="product-value-hint"
          inputMode="decimal"
          value={f.value}
          onChange={(e) => setF({ ...f, value: e.target.value })}
        />
      </label>
      {priced && (
        <label className="wide">
          Hire price a day, in euro <span className="optional">(optional)</span>
          <span className="hint" id="product-day-hint" aria-hidden="true">
            Goes on the price list, and prices it on this quote.
          </span>
          <input aria-describedby="product-day-hint" inputMode="decimal" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
        </label>
      )}
      <SizeFields f={size} onChange={setSize} rack={false} lengthAbove={cable} />
      <Refusal error={error} className="wide" />
      <button type="submit" className="primary wide">
        {onMade ? 'Add product to the quote' : 'Add product'}
      </button>
      <datalist id="category-names">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </form>
  )
}

function Places({ view }: { view: View }) {
  const w = view.warehouse
  const [name, setName] = useState('')
  // Said in a green line, with the way to it, as the list may be folded past it.
  const [added, setAdded] = useState<{ id: string; name: string; more: number; skipped: string[] }>()
  const { run, error, refuse } = useAct()
  const mayAdd = useAccess().can('stock')
  // A range makes each place in it (ADR 0176): "Bay A1 to A20" is twenty bays.
  const range = placeRange(name)
  const taken = (n: string) => w.places.find((p) => p.name.trim().toLowerCase() === n.trim().toLowerCase())
  const add = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    const names = range ?? [n]
    const fresh = names.filter((x) => !taken(x))
    if (fresh.length === 0) return refuse(names.length === 1 ? `There's already a place called ${taken(n)!.name}.` : `All ${names.length} of those places are here already.`)
    const ids = fresh.map(() => newId())
    setAdded(undefined)
    // A refusal brings what was typed back, unless the next name has been typed since.
    setName('')
    void run(async () => {
      for (const [i, x] of fresh.entries()) await client.mutate('place.upsert', { id: ids[i]!, name: x, notes: '' })
    }).then((ok) => {
      if (ok) setAdded({ id: ids[0]!, name: fresh[0]!, more: fresh.length - 1, skipped: names.filter((x) => taken(x) && !fresh.includes(x)) })
      else setName((now) => (now === '' ? name : now))
    })
  }
  return (
    <section className="card plain" aria-label="Places">
      {/* First in the list, as every list's add is (UX sweep, 6 November 2026, move 1). */}
      {mayAdd && (
        <Fold label="New place" from="place">
          <form className="inline-add" onSubmit={add}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bay A3, or Bay A1 to A20" aria-label="New place" />
            {/* The page's one next thing once the fold is open, as every list's add opens onto. */}
            <button type="submit" className="primary">
              {range ? `Add ${range.length} places` : 'Add place'}
            </button>
          </form>
          {range && (
            <p className="hint">
              {range.length > 3 ? `${range[0]}, ${range[1]} … ${range[range.length - 1]}` : range.join(', ')}
              {range.some((x) => taken(x)) && `. ${plural(range.filter((x) => taken(x)).length, 'is', 'are')} here already and stay as they are`}.
            </p>
          )}
          {added && (
            <p className="added" role="status">
              Added <a href={`#stock/place/${added.id}`}>{added.name}</a>
              {added.more > 0 && ` and ${plural(added.more, 'more place')}`}
              {added.skipped.length > 0 && `; ${added.skipped.length.toLocaleString('en-IE')} were here already`}.
            </p>
          )}
          <Refusal error={error} />
        </Fold>
      )}
      {w.places.length === 0 && <Empty>Where kit is kept: the warehouse, its bays and shelves, the vans. Places are also added as you type them in.</Empty>}
      <ShowAll items={w.places} limit={50} what="places">
        {(rows) => (
          <ul className="job-list">
            {rows.map((p) => (
              <li key={p.id}>
                <a className="job-row" href={`#stock/place/${p.id}`}>
                  <div>
                    <b>{p.name}</b>
                    <p>
                      {[p.itemTotal > 0 && plural(p.itemTotal, 'item'), p.countedTotal > 0 && `${p.countedTotal.toLocaleString('en-IE')} counted`]
                        .filter(Boolean)
                        .join(' · ') || 'Nothing here yet'}
                    </p>
                  </div>
                  <div className="side">
                    <Pending pending={p.pending} />
                  </div>
                </a>
              </li>
            ))}
          </ul>
        )}
      </ShowAll>
    </section>
  )
}
