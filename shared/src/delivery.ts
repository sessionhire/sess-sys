import { MAX_PHASE_DAYS, type HireTerms, type Pin, type ProjectKind } from './jobs.ts'
import { money, STANDARD_VAT, type DeliveryBy, type DeliveryTrips, type QuoteLine } from './quotes.ts'
import { roadKm, warehouseFrom } from './road.ts'

/**
 * Delivery and collection on a quote (ADR 0183, widened by ADR 0201).
 *
 * At first a dry hire's alone (Colly, 14 November 2026: "Using that field can autopopulate a delivery line item on the
 * quote. This is calculated based on the distance from the warehouse to the delivery address. The unit charged per km
 * should be set in the admin section."). Then every quote (Colly, 26 November 2026: "add a section to the quote for
 * delivery/collection. Stipulate Van or Truck, if Van then base price is 160 within Dublin and then charge additional
 * for distances travelled more than that"): the quote says No delivery, Van or Truck. A van is priced by Admin as below;
 * a truck is priced for each job ("Trucks are priced individually per job"), so its price is typed on the quote.
 *
 * Worked out on the draft as travel is (ADR 0086), so nobody does the sum: the road km from the warehouse's pin to where
 * it goes, as the vans' drives are measured (ADR 0179: as the crow flies and a fifth more). A dry hire goes to its
 * delivery address; anything else to its venue. Until the warehouse is on the map it's measured from Dublin city centre,
 * as the vans are, and the row says so. A dry hire the client collects has no delivery.
 *
 * Priced as Colly asked on 15 November 2026 ("a set amount … for a certain distance, and then km after that are charged
 * at an individual rate"): a set amount covers the first so many km (the €160 "within Dublin"), and each km past them is
 * charged at the price a km. With no set amount, every km is charged at the price a km.
 *
 * Once for the job, or on each day of it (Colly, 10 December 2026: "multiday events where there is delivery and collection
 * on each day … Right now transport just shows as a delivery at the start and then a collection at the end"). Each day,
 * the line is charged for the job's working days as a line by the day is, so the quote shows the trips and the days, and
 * a truck's typed price is for a day.
 */

/** What Admin › Company › Delivery and collection says a van's delivery costs. */
export interface DeliveryPrice {
  /** The set amount, in cents, covering the first `baseKm`. */
  baseCents?: number | null
  /** How many km the set amount covers. */
  baseKm?: number | null
  /** Each km past them, or every km with no set amount. */
  centsPerKm?: number | null
}

export const DELIVERY_BY_LABELS: Record<DeliveryBy, string> = { none: 'No delivery', van: 'Van', truck: 'Truck' }

export const DELIVERY_GROUP = 'Delivery and collection'
export const DELIVERY_TRIPS_LABELS: Record<DeliveryTrips, string> = { both: 'Delivery and collection', delivery: 'Delivery only', collection: 'Collection only' }
/** How often it goes: once at the start and end, or on each day of the job. */
export const DELIVERY_OFTEN_LABELS = { once: 'Once for the job', daily: 'Each day' } as const

/** The van's line within the km the set amount covers (Colly, 26 November 2026: "called dublin flat fee"). */
export const FLAT_FEE = 'Dublin flat fee'

/** Where the prices are set, as the quote points to it. */
export const DELIVERY_WHERE = 'Admin › Company › Delivery and collection'

/**
 * What a quote that hasn't said starts on: a dry hire we deliver goes by van, as it did before the choice; anything else
 * has no delivery, so a quote from before it comes to what it did.
 */
export const deliveryByDefault = (job: { kind?: ProjectKind; hire?: HireTerms | null | undefined }): DeliveryBy =>
  job.kind === 'hire' && job.hire?.handover === 'delivery' ? 'van' : 'none'

export interface Delivery {
  /** Whether the quote has the section at all: not for a dry hire the client collects. */
  shown: boolean
  /** What the quote says, or what it starts on. */
  by: DeliveryBy
  /** There and back, or one way only. */
  trips: DeliveryTrips
  /** On each day of the job, not once. */
  eachDay: boolean
  /** The job's working days, charged for when it goes each day. */
  days: number
  line: QuoteLine | undefined
  km: number | null
  /** Measured from the warehouse's own pin, not Dublin city centre standing in for it. */
  fromWarehouse: boolean
  /** Where it goes: a dry hire's delivery address, or the venue. */
  to: 'address' | 'venue'
  /** Why there's no line, in words, or null when there is one or none is wanted. */
  none: string | null
  /** How the line's amount is made up, in words, when there is one. */
  how: string
}

export function deliveryFor(o: {
  job: { kind?: ProjectKind; hire?: HireTerms | null | undefined }
  /** The venue's pin, for anything that isn't a dry hire. */
  venue?: Pin | null | undefined
  warehouse: Pin | null | undefined
  /** The van's price, from Admin. */
  price: DeliveryPrice
  /** The truck's price for this job, typed on the quote. */
  truckCents?: number | null | undefined
  /** What the quote says; left out, it's what the job starts on. */
  by?: DeliveryBy | null | undefined
  /** There and back, or one way only; left out is both. */
  trips?: DeliveryTrips | null | undefined
  /** On each day of the job, not once; left out is once. */
  eachDay?: boolean | null | undefined
  /** The job's working days (each day of its phases), for a delivery each day. */
  days?: number | undefined
  id: string | undefined
  newId: () => string
}): Delivery {
  const from = warehouseFrom(o.warehouse)
  const hire = o.job.kind === 'hire'
  const h = o.job.hire
  const to: Delivery['to'] = hire ? 'address' : 'venue'
  const by = o.by ?? deliveryByDefault(o.job)
  const trips = o.trips ?? 'both'
  const oneWay = trips !== 'both'
  // Admin's van prices are for one trip (Colly, 26 November 2026: "70 euro each way"): delivery and collection is two.
  const trips_ = oneWay ? 1 : 2
  const only = oneWay ? `, ${trips} only` : ''
  const eachDay = o.eachDay === true
  const days = Math.max(1, Math.min(MAX_PHASE_DAYS, Math.round(o.days ?? 1)))
  // Each day: charged by the day, for the job's days, so the quote shows the trips and the days.
  const daily = eachDay ? ' each day' : ''
  const perDays = eachDay ? (`, ${days} ${days === 1 ? 'day' : 'days'}` as const) : ''
  const nothing = { line: undefined, km: null, fromWarehouse: from.set, to, how: '', trips, eachDay, days } as const
  // A dry hire the client collects (or one from before the question) has nobody to deliver it.
  if (hire && h?.handover !== 'delivery') return { ...nothing, shown: false, by, none: null }
  if (by === 'none') return { ...nothing, shown: true, by, none: null }
  const pin = hire ? (h!.address?.trim() ? h!.pin : null) : (o.venue ?? null)
  const km = pin ? Math.max(1, roadKm(from.pin, pin)) : null
  const at = km === null ? '' : `, ${km} km from ${from.set ? 'the warehouse' : 'Dublin'}`
  const lineOf = (what: string, qty: number, unitCents: number): QuoteLine => ({
    id: o.id ?? o.newId(),
    kind: 'other',
    what,
    ref: null,
    group: DELIVERY_GROUP,
    qty,
    days: eachDay ? days : 1,
    unitCents,
    vat: STANDARD_VAT,
    per: eachDay ? 'day' : 'once',
    extra: 'delivery',
  })
  const missing = hire && !h!.address?.trim() ? 'No delivery address yet: add it under Change details.' : null
  // A truck is priced for each job, as the office types it, so it needs no distance: the km are said when they're known.
  if (by === 'truck') {
    const none = missing ?? (o.truckCents == null ? "No price for the truck yet: trucks are priced for each job, so type this one's." : null)
    if (none) return { shown: true, by, trips, eachDay, days, line: undefined, km, fromWarehouse: from.set, to, none, how: '' }
    const what = oneWay ? `${trips === 'delivery' ? 'Delivery' : 'Collection'} only by truck` : 'Delivery and collection by truck'
    return {
      shown: true,
      by,
      trips,
      eachDay,
      days,
      line: lineOf(`${what}${daily}${at}`, 1, o.truckCents!),
      km,
      fromWarehouse: from.set,
      to,
      none: null,
      how: eachDay ? `Priced for a day, ${days} ${days === 1 ? 'day' : 'days'}` : 'Priced for this job',
    }
  }
  const { baseCents, centsPerKm: rate } = o.price
  const baseKm = baseCents == null ? 0 : (o.price.baseKm ?? 0)
  const over = km === null ? 0 : Math.max(0, km - baseKm)
  const none =
    missing ??
    (km === null
      ? hire
        ? "The delivery address isn't on the map, so the distance isn't known: find it under Change details."
        : "The venue isn't on the map, so the distance isn't known: put it on the map under Change details."
      : baseCents == null && rate == null
        ? `No van delivery price set yet: set it in ${DELIVERY_WHERE}.`
        : over > 0 && rate == null
          ? `No van price a km past the first ${baseKm} km set yet: set it in ${DELIVERY_WHERE}.`
          : null)
  if (none || km === null) return { shown: true, by, trips, eachDay, days, line: undefined, km, fromWarehouse: from.set, to, none, how: '' }
  const each = (n: number) => `${n} km at ${money(rate ?? 0)} a km`
  // No set amount: every km at the price a km, as a line of so many km.
  const byTheKm = baseCents == null
  const twice = oneWay ? '' : ', two trips'
  const how = (byTheKm ? `${km} km × ${money(rate!)} a km` : over > 0 ? `${money(baseCents)} for the first ${baseKm} km, then ${each(over)}` : `${money(baseCents)} for up to ${baseKm} km`) + (oneWay ? ', one trip' : `, each way${twice}`) + (eachDay ? ` a day${perDays}` : '')
  // Within the set amount's km it's the Dublin flat fee; past them, the fee and each km after. A trip each way.
  const line = byTheKm
    ? lineOf(`Van${oneWay ? `, ${trips} only` : ', delivery and collection'}${daily}${at}`, Math.min(km * trips_, 10_000), rate!)
    : lineOf(`${FLAT_FEE}${over > 0 ? `, then ${each(over)}` : ''}${oneWay ? only : ', delivery and collection'}${daily}`, trips_, baseCents + over * (rate ?? 0))
  return { shown: true, by, trips, eachDay, days, line, km, fromWarehouse: from.set, to, none: null, how }
}

/**
 * What a van's trips to a place so far away come to at Admin's prices (audit of 22 December 2026, finding 10): said beside
 * the prices as they're typed, so a price a km that's ten times too much shows as a sum nobody would charge. Null while
 * no price is set, or none for the km past the set amount's.
 */
export function vanTripsCents(price: DeliveryPrice, km: number, trips = 2): number | null {
  const { baseCents, centsPerKm: rate } = price
  if (baseCents == null && rate == null) return null
  const over = Math.max(0, km - (baseCents == null ? 0 : (price.baseKm ?? 0)))
  if (over > 0 && rate == null) return null
  return ((baseCents ?? 0) + over * (rate ?? 0)) * trips
}

/** The distances the prices are worked through at, beside them: across Dublin, to Galway or Cork, and the far end of the country. */
export const DELIVERY_EXAMPLE_KM = [20, 200, 400] as const

/**
 * Further by road than anywhere on the island is from Dublin (Mizen Head is about 390 km): a pin this far away is far more
 * often in the wrong place than a real job (finding 10: a Dublin venue pinned in London put 559 km on a quote).
 */
export const FAR_KM = 450
export const farAway = (km: number | null | undefined): km is number => typeof km === 'number' && km > FAR_KM
