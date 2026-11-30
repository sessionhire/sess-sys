import type { Pin } from './jobs.ts'
import { STANDARD_VAT, type LineExtra, type QuoteLine, type QuoteSettings } from './quotes.ts'

/**
 * Travel and subsistence on a quote (ADR 0086), worked out by the quote
 * itself so nobody has to remember them or do the sums.
 *
 * - **Travel**: the crew's own, not the vans' (whose fuel is in the
 *   transport lines). A venue further than so many km from Dublin city
 *   centre is charged a car's fuel there and back for each crew day, or
 *   for each car load when crew share: the distance each way, twice, at
 *   what a car uses for 100 km and the fuel price. The
 *   distance comes from the venue's pin on the map, as the crow flies and
 *   then a fifth more for the roads, unless the office types the real
 *   one on the quote.
 * - **Subsistence**: a per diem for each of the crew for each day they're
 *   quoted for, unless it's switched off on the quote (ADR 0223; the
 *   switch is kept as `mealsProvided`, its first meaning).
 * - **Accommodation** (ADR 0156): further than so many km again, the crew
 *   stay over: a room for each crew day, unless the job puts them up. When
 *   they stay, they drive there and back once rather than each day, so the
 *   travel is a car trip for each of the crew, or each car load.
 *
 * The office sets the fuel price, what a car uses, how many share one, where travel starts
 * and the per diem in Admin. A price not set yet charges nothing, and the
 * quote says so, rather than guessing a figure for a client's quote.
 */

/** Dublin city centre: O'Connell Bridge. */
export const DUBLIN_CENTRE: Pin = { lat: 53.3472, lng: -6.2592 }

/** How much further Irish roads are than a straight line, on the whole: about a fifth (Galway, Cork and Belfast all come close). */
export const ROAD_FACTOR = 1.2

/** Until the office says otherwise: travel past 50 km, each of the crew in their own car, using 6.5 litres for 100 km. */
export const DEFAULT_TRAVEL_FROM_KM = 50
export const DEFAULT_LITRES_PER_100_KM = 6.5
export const DEFAULT_CREW_PER_CAR = 1
/**
 * Until the office says otherwise, the crew stay over past 180 km each way, by the map's reckoning: Galway (223), Cork
 * (264), Limerick, Sligo and Derry, but not Belfast (169), Waterford (161) or Athlone (134), which they drive home from.
 */
export const DEFAULT_STAY_FROM_KM = 180

/** Past this many days the fuel price is worth checking again. */
export const FUEL_PRICE_FRESH_DAYS = 30

export interface TravelSettings {
  fromKm: number
  /** Cent a litre, to one place: 174.9. Null while not set. */
  fuelCentsPerLitre: number | null
  litresPer100Km: number
  perDiemCents: number | null
  fuelSetOn: string | null
  fuelAuto: boolean
  fuelMonth: string | null
  /** How many of the crew share a car to a job. */
  crewPerCar: number
  /** Past this many km each way the crew stay over (ADR 0156). */
  stayFromKm: number
  /** A room for one of the crew for a night, in cents. Null while not set. */
  roomCents: number | null
}

export function travelSettingsOf(s: Partial<QuoteSettings> | undefined): TravelSettings {
  return {
    fromKm: s?.travelFromKm ?? DEFAULT_TRAVEL_FROM_KM,
    fuelCentsPerLitre: s?.fuelCentsPerLitre ?? null,
    litresPer100Km: s?.litresPer100Km ?? DEFAULT_LITRES_PER_100_KM,
    perDiemCents: s?.perDiemCents ?? null,
    fuelSetOn: s?.fuelSetOn ?? null,
    fuelAuto: s?.fuelAuto ?? true,
    fuelMonth: s?.fuelMonth ?? null,
    crewPerCar: s?.crewPerCar ?? DEFAULT_CREW_PER_CAR,
    stayFromKm: s?.stayFromKm ?? DEFAULT_STAY_FROM_KM,
    roomCents: s?.roomCents ?? null,
  }
}

/** The distance between two pins along the ground, in km. */
export function kmBetween(a: Pin, b: Pin): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** About how far a venue is from Dublin city centre by road, each way, in whole km. */
export const roadKmFromDublin = (pin: Pin) => Math.round(kmBetween(DUBLIN_CENTRE, pin) * ROAD_FACTOR)

/** The fuel for one car there and back, to the cent. */
export const fuelCents = (kmEachWay: number, s: Pick<TravelSettings, 'fuelCentsPerLitre' | 'litresPer100Km'>) =>
  Math.round(((2 * kmEachWay * s.litresPer100Km) / 100) * (s.fuelCentsPerLitre ?? 0))

/** The crew's days on a quote: each crew line's how many times its days, a half day counted as a day for meals. */
export const crewDays = (lines: readonly Pick<QuoteLine, 'kind' | 'qty' | 'days' | 'per' | 'extra'>[]) =>
  lines.filter((l) => l.kind === 'crew' && !l.extra).reduce((n, l) => n + l.qty * Math.ceil(l.per === 'once' ? 1 : l.days), 0)

/** The crew on a quote, each crew line's how many: the people who'd each drive there once when they stay over. */
export const crewPeople = (lines: readonly Pick<QuoteLine, 'kind' | 'qty' | 'extra'>[]) => lines.filter((l) => l.kind === 'crew' && !l.extra).reduce((n, l) => n + l.qty, 0)

/** Where the distance came from: typed on the quote, the venue's pin, or nowhere yet. */
export type KmFrom = 'typed' | 'map' | 'none'

export interface Extras {
  /** The lines to put at the end of the quote, travel first. */
  lines: QuoteLine[]
  travel: {
    km: number | null
    from: KmFrom
    /** Why there's no travel line, in words, or null when there is one. */
    none: string | null
    /** Car trips there and back: the crew days, or the crew when they stay over, by however many share a car. */
    trips: number
  }
  subsistence: {
    crewDays: number
    none: string | null
  }
  accommodation: {
    /** Whether the venue is far enough, with crew on the quote, that the crew would stay over. */
    far: boolean
    /** Whether they do: far, and the office prices rooms or the job puts them up, so travel is once each. */
    stay: boolean
    nights: number
    none: string | null
  }
}

export const EXTRA_GROUP = 'Travel and subsistence'

/**
 * The travel and subsistence lines a draft should have, from its other lines, the venue and the settings. Each keeps
 * the id it had, so a draft that already has them reads as saved.
 */
export function extrasFor(o: {
  lines: readonly QuoteLine[]
  settings: TravelSettings
  /** The venue's pin, if it's on the map. */
  pin: Pin | null | undefined
  /** The distance typed on the quote, which wins over the map. */
  typedKm: number | null | undefined
  /** Subsistence is switched off on this quote (ADR 0223): kept under its first name, from when it meant the job fed the crew. */
  mealsProvided: boolean
  /** The job puts the crew up (ADR 0156). Left out, it doesn't. */
  accommodationProvided?: boolean
  ids: Partial<Record<LineExtra, string>>
  newId: () => string
}): Extras {
  const s = o.settings
  const km = o.typedKm ?? (o.pin ? roadKmFromDublin(o.pin) : null)
  const from: KmFrom = o.typedKm != null ? 'typed' : o.pin ? 'map' : 'none'
  const days = crewDays(o.lines)
  // Far enough to stay over (ADR 0156): each of the crew drives there once and home once, not each day. Only once the
  // office prices rooms, or the job puts the crew up, so travel on a far job reads as before until then.
  const far = km !== null && km > s.stayFromKm && days > 0
  const stay = far && (s.roomCents !== null || !!o.accommodationProvided)
  const trips = Math.ceil((stay ? Math.min(days, crewPeople(o.lines)) : days) / Math.max(1, s.crewPerCar))
  const lines: QuoteLine[] = []
  let travelNone: string | null = null
  if (km === null) travelNone = "The venue isn't on the map, so the distance isn't known: put it on the map, or type the distance."
  else if (km <= s.fromKm) travelNone = `${km} km from Dublin city centre, so within the ${s.fromKm} km travel starts after.`
  else if (days === 0) travelNone = 'No crew on the quote yet.'
  else if (trips > 10_000) travelNone = 'More car trips than a line has room for.'
  else if (s.fuelCentsPerLitre === null) travelNone = 'No fuel price set yet: set it in Admin › Company › Travel and subsistence.'
  else
    lines.push({
      id: o.ids.travel ?? o.newId(),
      kind: 'other',
      what: `Crew travel, ${km} km each way from Dublin, ${trips} car trip${trips === 1 ? '' : 's'}${stay ? ', staying over' : ''}`,
      ref: null,
      group: EXTRA_GROUP,
      qty: trips,
      days: 1,
      unitCents: fuelCents(km, s),
      vat: STANDARD_VAT,
      per: 'once',
      extra: 'travel',
    })
  let subNone: string | null = null
  if (o.mealsProvided) subNone = 'Not charged on this quote.'
  else if (days === 0) subNone = 'No crew on the quote yet.'
  else if (s.perDiemCents === null) subNone = 'No per diem set yet: set it in Admin › Company › Travel and subsistence.'
  else if (days > 10_000) subNone = 'More crew days than a line has room for.'
  else
    lines.push({
      id: o.ids.subsistence ?? o.newId(),
      kind: 'other',
      what: `Crew subsistence, ${days} crew day${days === 1 ? '' : 's'}`,
      ref: null,
      group: EXTRA_GROUP,
      // So many crew days, for a day each: printed as the per diem a day.
      qty: days,
      days: 1,
      unitCents: s.perDiemCents,
      vat: STANDARD_VAT,
      per: 'day',
      extra: 'subsistence',
    })
  let stayNone: string | null = null
  if (km === null) stayNone = "The venue isn't on the map, so whether the crew stay over isn't known."
  else if (km <= s.stayFromKm) stayNone = `${km} km from Dublin city centre, so within the ${s.stayFromKm} km the crew stay over after.`
  else if (days === 0) stayNone = 'No crew on the quote yet.'
  else if (o.accommodationProvided) stayNone = 'The job puts the crew up.'
  else if (s.roomCents === null) stayNone = 'No room price set yet: set it in Admin › Company › Travel and subsistence.'
  else if (days > 10_000) stayNone = 'More crew nights than a line has room for.'
  else
    lines.push({
      id: o.ids.accommodation ?? o.newId(),
      kind: 'other',
      what: `Crew accommodation, ${days} crew night${days === 1 ? '' : 's'}`,
      ref: null,
      group: EXTRA_GROUP,
      // A room for each crew day, for a night each: printed as the room a night.
      qty: days,
      days: 1,
      unitCents: s.roomCents,
      vat: STANDARD_VAT,
      per: 'day',
      extra: 'accommodation',
    })
  return {
    lines,
    travel: { km, from, none: travelNone, trips },
    subsistence: { crewDays: days, none: subNone },
    accommodation: { far, stay, nights: days, none: stayNone },
  }
}

/**
 * Travel and warehouse days (ADR 0174): a phase of a job whose name starts with Travel ("Travel", "Travel day", "Travel
 * home") or Warehouse ("Warehouse", "Warehouse day"), when the crew get to or from work far away or work in the
 * warehouse. Crew on one are paid a share of the day rate, half unless the office says otherwise in Admin, and charged
 * the same share of their role's price.
 */
export type ReducedDay = 'travel' | 'warehouse'
export const REDUCED_DAY_LABELS: Record<ReducedDay, string> = { travel: 'travel day', warehouse: 'warehouse day' }
export function reducedDay(phase: string | null | undefined): ReducedDay | undefined {
  const n = phase?.trim() ?? ''
  return /^travel\b/i.test(n) ? 'travel' : /^warehouse\b/i.test(n) ? 'warehouse' : undefined
}

/** Half a day rate, until the office sets another share. */
export const DEFAULT_REDUCED_DAY_PCT = 50
export const reducedDayPct = (s: Pick<QuoteSettings, 'reducedDayPct'> | undefined) => s?.reducedDayPct ?? DEFAULT_REDUCED_DAY_PCT

/** The share of someone's own day rate an offer on a phase is made at (ADR 0174): the travel or warehouse share there, else all of it. */
export const ownSharePct = (phase: string | null | undefined, s: Pick<QuoteSettings, 'reducedDayPct'> | undefined) => (reducedDay(phase) ? reducedDayPct(s) : 100)

/** So much of a day rate, to the cent. */
export const shareOf = (cents: number, pct: number) => Math.round((cents * pct) / 100)

/**
 * What a day of crew on a phase is charged on the quote: on a travel or warehouse day, the share of the role's price;
 * else undefined, for the role's own price as on any phase.
 */
export function reducedCharge(phase: string | null | undefined, roleCents: number | undefined, s: Pick<QuoteSettings, 'reducedDayPct'> | undefined): number | undefined {
  return reducedDay(phase) && roleCents !== undefined ? shareOf(roleCents, reducedDayPct(s)) : undefined
}

/** The fuel price read from AA Ireland's monthly survey (ADR 0086), offered to the office to save. */
export interface FuelPriceFound {
  /** Diesel at the pump, cent a litre, to one place. */
  centsPerLitre: number
  /** The survey's month: "October 2026". */
  month: string
  source: string
}

/** AA Ireland's monthly survey of pump prices, the second Monday of each month. */
export const AA_FUEL_PAGE = 'https://www.theaa.ie/aa-membership/fuel-prices/'
