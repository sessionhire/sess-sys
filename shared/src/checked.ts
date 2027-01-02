import type { CommandInput, CommandName } from './commands.ts'
import { nameParts } from './crew-names.ts'
import { certificateOf, type DocumentKind } from './documents.ts'
import { gradeOf } from './grades.ts'
import { allowanceId } from './leave.ts'
import type { EntityName } from './model.ts'
import { CABLES_SETTING_ID, OFFICE_SETTING_ID, TIMESHEETS_SETTING_ID, TODO_SETTING_ID, WHATSAPP_SETTING_ID } from './office.ts'
import { clientShowsOf, QUOTE_SETTINGS_ID, roleKey } from './quotes.ts'
import { siteTimeId } from './site-times.ts'
import { stepId, type JobStep } from './steps.ts'
import { stockId, type Where } from './stock.ts'
import { TRACKER_SETTINGS_ID } from './trackers.ts'

/**
 * What two people can both change on one record, and how the app keeps one from saving over the other (ADR 0304).
 *
 * It's looked at twice, each time against what the person was looking at:
 *
 * - on the device, as a form is saved (`clashesIn`, which web/src/boxes.ts asks): against the box as it was when they
 *   began on it, for what has reached the device since. Two people with one form open is the usual way to clash.
 * - on the server, as the change arrives (server/src/seen.ts): against the record as the device's copy had it, for what
 *   the device hadn't heard of yet, such as a phone that was out of signal.
 *
 * Both work a field at a time: one the person left alone keeps whatever anyone else has put there, and one they both
 * changed is said rather than overwritten. The words for each field are here so the two say it alike.
 *
 * Every command is in one of the two lists here, and everything a command in the first carries is a field or is beside
 * them with why it isn't one (shared/test/checked.test.ts), so a box added to a form can't be left out unnoticed: many had
 * been by the audit of 22 December 2026 (finding 2).
 */

type Data = Record<string, unknown>
type FieldOf<N extends CommandName> = N extends unknown ? keyof CommandInput<N> & string : never

interface Checked<N extends CommandName = CommandName> {
  /** The record it changes, as the change feed names its kind. */
  entity: EntityName
  /** Each field it sets that two people could set differently, in words that follow "the". */
  fields: Partial<Record<FieldOf<N>, string>>
  /** What else it carries, and why that isn't a field to check. */
  also?: Partial<Record<FieldOf<N>, string>>
  /**
   * What travels with a field: set in the one gesture and meaning nothing apart from it, as a place and the drawing it
   * was given on, or a screen's width and its panels across. They're named here rather than excused in words (audit,
   * 1 January 2027): where the server keeps somebody else's value of the field it keeps theirs of these with it, and a
   * person who changed one of these has changed the field (server/src/seen.ts). Before, it took these from the older
   * copy, and the record came out half one person's and half the other's.
   */
  with?: Partial<Record<FieldOf<N>, readonly FieldOf<N>[]>>
  /** The record, in a few words, from what it holds now: "the job Electric Picnic". */
  what: (data: Data | undefined) => string
  /** What joins a field's words to the record's: "of" unless said. */
  joined?: string
  /** The record with its fields under the names the change gives them, and those a copy from before they existed lacks. */
  read?: (data: Data, args: Data) => Data
  /** The record's id in the feed, for a change that doesn't carry it as `id`: the office's one record, a count by product and place. */
  idOf?: (args: Data) => string | undefined
  /** The record goes when its fields are cleared, so one that isn't there is an empty one (which `read` says in nulls) rather than one removed. */
  clears?: true
  /**
   * What takes the record away, for a change that would make it again if it weren't there. A copy saved from before someone
   * else took it away is turned down rather than bringing it back (ADR 0366, server/src/seen.ts).
   */
  removedBy?: CommandName
  /** A field kept with another record, from this one as the change leaves it: the day on a certificate's card. */
  elsewhere?: (data: Data) => Elsewhere | undefined
}

interface Elsewhere {
  field: string
  entity: EntityName
  id: string
  read: (data: Data) => unknown
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
const named = (kind: string) => (d: Data | undefined) => (text(d?.name) ? `the ${kind} ${text(d?.name)}` : `this ${kind}`)
const titled = (kind: string) => (d: Data | undefined) => (text(d?.title) ? `the ${kind} “${text(d?.title)}”` : `this ${kind}`)
const always = (words: string) => () => words
const person = (d: Data | undefined) => text(d?.name) ?? 'this person'
const quoteVersion = (d: Data | undefined) => (typeof d?.version === 'number' ? `version ${d.version} of this quote` : 'this quote')
const call = (d: Data | undefined) => (text(d?.role) && text(d?.project) ? `the call for ${text(d?.role)} on ${text(d?.project)}` : 'this call')
const item = (d: Data | undefined) => text(d?.number) ?? 'this item'
const role = (d: Data | undefined) => (text(d?.role) ? `the role ${text(d?.role)}` : 'this role')

/** A certificate's card keeps no day of its own: the certificate on the person holds it (ADR 0029). */
const certificateDay = (d: Data): Elsewhere | undefined => {
  const cert = certificateOf(d.kind as DocumentKind)
  if (!cert || typeof d.personId !== 'string') return undefined
  return { field: 'expires', entity: 'person', id: d.personId, read: (p) => ((p.certificates ?? {}) as Record<string, Data | undefined>)[cert]?.expires ?? null }
}

const WHO_DOES_IT = 'who is making the change'
const WHOSE = 'whose it is, which never changes'

export const CHECKED = {
  'project.update': {
    entity: 'project',
    fields: {
      name: 'name',
      clientId: 'client',
      venueId: 'venue',
      status: 'status',
      kind: 'kind of job',
      notes: 'notes',
      officeNotes: 'office notes',
      prepDays: 'days to get the kit ready',
      returnDays: 'days to check the kit back',
      hire: 'delivery and collection',
      // Said whole each time (ADR 0217), so one person's way for a screen isn't saved over another's made since.
      cabled: 'LED screen cabling',
    },
    also: { waits: 'whether crew hear of a stopped job at once or after the time to undo it' },
    what: named('job'),
  },
  'phase.update': {
    entity: 'phase',
    fields: { name: 'name', start: 'first day', end: 'last day', venueId: 'venue', notes: 'notes', contactId: 'contact on the day', localCrew: 'local crew' },
    also: { moveCrew: 'whether the crew booked on it move with its days' },
    what: named('phase'),
  },
  'venue.upsert': { entity: 'venue', fields: { name: 'name', address: 'address', notes: 'notes', contact: 'contact' }, what: named('venue') },
  'venue.pin': { entity: 'venue', fields: { pin: 'place on the map' }, what: named('venue') },
  'supplier.upsert': {
    entity: 'supplier',
    removedBy: 'supplier.remove',
    fields: { name: 'name', contacts: 'contacts', address: 'address', website: 'website', hires: 'list of what we hire from them', notes: 'notes', noticeDays: 'days of notice' },
    also: { from: 'the name it goes by on orders, when this is the first time its details are kept' },
    what: named('supplier'),
  },
  'subhireOrder.update': {
    entity: 'subhireOrder',
    fields: { supplier: 'supplier', status: 'stage', delivery: 'way it gets here', inDay: 'day it comes in', backDay: 'day it goes back', lines: 'kit', supplierRef: "supplier's reference", notes: 'notes' },
    what: always('this order'),
    joined: 'on',
  },
  'subhireOrder.count': {
    entity: 'subhireOrder',
    fields: { lines: 'count' },
    also: { stage: 'which count it is: in, out, back or back to them' },
    what: always('this order'),
    joined: 'on',
    // What was counted before at that stage, of the products this one names: each is said all told, not how many more.
    read: (d, a) => {
      const got = new Map(((d.got ?? []) as Data[]).map((g) => [g.modelId, g]))
      const line = (l: Data) => {
        const g = got.get(l.modelId)
        return { modelId: l.modelId, qty: g?.[String(a.stage)] ?? 0, ...(l.damaged === undefined ? {} : { damaged: g?.damaged ?? 0 }), ...(l.note === undefined ? {} : { note: g?.note }) }
      }
      return { lines: Array.isArray(a.lines) ? (a.lines as Data[]).map(line) : undefined }
    },
  },
  'client.upsert': {
    entity: 'client',
    fields: { name: 'name', contacts: 'contacts', notes: 'notes', address: 'address', paymentTerms: 'payment terms' },
    what: named('client'),
  },
  'person.upsert': {
    entity: 'person',
    fields: {
      name: 'name',
      firstName: 'first name',
      lastName: 'last name',
      kind: 'choice of staff or freelance',
      email: 'email address',
      phone: 'phone number',
      skills: 'skills',
      skillGrades: 'grades',
      dayRateCents: 'day rate',
      notes: 'notes',
      department: 'department',
      level: 'level',
      knownAs: 'name they go by',
      certificates: 'certificates',
      company: 'company details',
      approvesLeave: 'leave approver setting',
      homeAddress: 'home address',
      emergencyContact: 'emergency contact',
      dietary: 'dietary needs',
    },
    also: { nameChecked: 'that the office has looked at the name, which only ever becomes so', keepEmail: 'whether the address replaced still finds them' },
    what: person,
    // A copy from before the name was asked for in two (ADR 0066) reads as split, as the server reads the row.
    read: (d) => (typeof d.name === 'string' ? { ...d, ...nameParts(d as { name: string; firstName?: string; lastName?: string }) } : d),
  },
  'person.contact': { entity: 'person', fields: { email: 'email address', phone: 'phone number' }, what: person },
  'person.mainEmail': { entity: 'person', fields: { email: 'main email address' }, what: person },
  'person.level': { entity: 'person', fields: { level: 'level' }, what: person },
  'person.role': { entity: 'person', fields: { role: 'role' }, what: person },
  'person.grade': {
    entity: 'person',
    fields: { grade: 'grade' },
    also: { skill: 'the skill graded' },
    what: person,
    read: (d, a) => ({ ...d, grade: gradeOf(d as { skills: string[]; skillGrades?: Record<string, number>; level?: number }, String(a.skill)) ?? 0 }),
  },
  'call.update': {
    entity: 'crewCall',
    fields: {
      role: 'role',
      start: 'first day',
      end: 'last day',
      callTime: 'call time',
      callTimes: "days' own call times",
      needed: 'number needed',
      dayRateCents: 'rate',
      details: 'details for crew',
      replyBy: 'reply-by day',
      project: "job's name",
      phase: 'phase',
      venue: 'venue',
      needsCertificates: 'certificates needed',
      department: 'department',
      gradeNeeded: 'grade needed',
      finishTime: 'finish time',
    },
    what: call,
  },
  'late.say': {
    entity: 'runningLate',
    fields: { by: 'delay', arriveAt: 'time they will be there', note: 'note' },
    also: { offerId: 'the booking it is about', day: 'the day it is about' },
    what: always('this day'),
    joined: 'for',
  },
  'leave.allowance': {
    entity: 'leaveAllowance',
    fields: { days: 'days', carriedOver: 'days carried over', note: 'note' },
    also: { personId: WHOSE, year: 'the year it is for', by: WHO_DOES_IT },
    what: always('this allowance'),
    joined: 'in',
    idOf: (a) => (typeof a.personId === 'string' && typeof a.year === 'number' ? allowanceId(a.personId, a.year) : undefined),
  },
  'siteTime.set': {
    entity: 'siteTime',
    fields: { arrived: 'arrival time', left: 'leaving time' },
    also: { offerId: 'the booking it is about', day: 'the day it is about' },
    what: always('this day'),
    joined: 'on',
    idOf: (a) => (typeof a.offerId === 'string' && typeof a.day === 'string' ? siteTimeId(a.offerId, a.day) : undefined),
  },
  'debrief.save': {
    entity: 'debrief',
    fields: { wrong: 'answer on what went wrong', unused: "answer on what wasn't used", venue: 'answer about the venue' },
    also: { jobId: 'the job it is of, which never changes', by: WHO_DOES_IT },
    what: always('this debrief'),
    joined: 'in',
  },
  // The rest that save typed text or a whole record (audit, 20 October 2026, finding 20). Two people on a job's kit or a
  // stock count at once is the warehouse's normal day, and arrival order lost one of them without a word.
  'kit.update': {
    entity: 'kitLine',
    fields: { phaseId: 'phase', modelId: 'product', qty: 'quantity', subhireQty: 'quantity hired in', supplier: 'supplier', notes: 'notes' },
    also: {
      under: 'the product it is listed under, which the app works out from the quote the list follows and nobody types',
      package: 'the package it is listed under, which the app works out from the quote the list follows and nobody types',
    },
    what: always('this line of kit'),
  },
  'stock.set': {
    entity: 'stock',
    fields: { qty: 'count' },
    also: { modelId: 'the product counted', placeId: 'where it was counted', caseId: 'where it was counted' },
    what: always('this product in this place'),
    // A count is kept by product and place, so its id is built from those, as the handler builds it.
    idOf: (a) => (typeof a.modelId === 'string' ? stockId(a.modelId, a as unknown as Where) : undefined),
  },
  'consumable.set': {
    entity: 'consumable',
    fields: { reorderAt: 'level to order more at' },
    also: { modelId: 'the product', used: 'whether it is used up on jobs, on or off in one press' },
    what: always('this product'),
    joined: 'for',
    read: (d) => ({ ...d, reorderAt: d.reorderAt ?? null }),
    idOf: (a) => text(a.modelId),
    clears: true,
  },
  'model.update': {
    entity: 'model',
    fields: {
      name: 'name',
      department: 'department',
      category: 'category',
      tracking: 'tracking',
      isCase: 'case setting',
      valueCents: 'value',
      notes: 'notes',
      patMonths: 'months between PAT tests',
      liftingMonths: 'months between lifting checks',
      functionMonths: 'months between function tests',
      functionAfterJob: 'function test after every job',
      marginPct: 'margin target',
      aliases: 'other names',
      listId: 'list',
      isRack: 'rack setting',
      code: 'stock code',
      units: 'rack units',
      depthMm: 'depth',
      weightKg: 'weight',
      powerW: 'power',
      dryHire: 'dry hire setting',
      supplier: 'supplier',
      hireDayCents: 'hire price',
      rackMount: 'rack mounting',
      rackWidth: 'rack width',
      caseWidthMm: 'case width',
      caseHeightMm: 'case height',
      caseDepthMm: 'case depth',
      castors: 'castors setting',
      powerLimitA: 'power limit',
      rackPart: 'rack part setting',
      lengthM: 'length',
      colour: 'colour',
      manualLink: 'link to the manual',
      setupNotes: 'notes on setting it up',
      panel: 'panel size',
      accessories: 'accessories',
    },
    what: named('product'),
  },
  'asset.update': {
    entity: 'asset',
    fields: { modelId: 'product', serial: 'serial', notes: 'notes', oldNumber: 'old number', patDue: 'PAT due day' },
    what: item,
  },
  'itemCertificate.save': {
    entity: 'itemCertificate',
    removedBy: 'itemCertificate.remove',
    fields: { kind: 'kind', title: 'title', day: 'day on it', expires: 'day it runs out', assetIds: 'items it covers', link: 'link' },
    what: titled('certificate'),
  },
  'fault.update': { entity: 'fault', fields: { usable: 'usable mark', note: 'description', repair: 'repair notes' }, what: always('this fault') },
  'labels.update': {
    entity: 'labelRun',
    fields: { name: 'name', notes: 'notes' },
    what: (d) => (text(d?.name) ? `the labels ${text(d?.name)}` : 'this run of labels'),
  },
  'rackSlot.set': {
    entity: 'rackSlot',
    removedBy: 'rackSlot.remove',
    fields: {
      modelId: 'product',
      top: 'place on the rails',
      side: 'side',
      qty: 'quantity',
      notes: 'note',
      across: 'place across the rails',
      label: 'label',
      group: 'group',
      colour: 'tape colour',
      inSlotId: 'shelf or drawer',
    },
    also: { rackId: 'the rack it is in, which never changes' },
    what: always('this place in the rack'),
  },
  'vehicle.save': {
    entity: 'vehicle',
    fields: { name: 'name', registration: 'registration', kind: 'type', seats: 'seats', payloadKg: 'payload', notes: 'notes', checks: 'checks' },
    what: named('vehicle'),
  },
  'vehicle.offRoad': { entity: 'vehicle', fields: { out: 'time off the road' }, what: named('vehicle'), joined: 'for', read: (d) => ({ ...d, out: d.outOfService }) },
  'vehicleDocument.save': {
    entity: 'vehicleDocument',
    removedBy: 'vehicleDocument.remove',
    fields: { kind: 'kind', title: 'title', link: 'link', shown: 'choice to show it in the vehicle' },
    also: { vehicleId: WHOSE, runsOut: "the day the vehicle's check moves on to, which is kept on the vehicle" },
    what: titled('document'),
  },
  'vehicleBooking.update': {
    entity: 'vehicleBooking',
    fields: { vehicleId: 'vehicle', phaseId: 'phase', start: 'first day', end: 'last day', driverId: 'driver', notes: 'note', driveMinutes: 'drive time', arriveBy: 'time at the venue', leaveAt: 'time it leaves the venue' },
    also: { override: 'that it was booked knowing it is on another job' },
    what: always('this booking'),
  },
  'tracker.name': { entity: 'tracker', fields: { name: 'name' }, what: always('this tracker') },
  'tracker.attach': { entity: 'tracker', fields: { assetId: 'item' }, what: always('this tracker'), joined: 'for' },
  'trackers.home': {
    entity: 'trackerSettings',
    fields: { home: 'place on the map', address: 'address', radiusM: 'distance that counts as there' },
    what: always('the warehouse'),
    joined: 'for',
    idOf: () => TRACKER_SETTINGS_ID,
  },
  'quote.save': {
    entity: 'quote',
    fields: {
      lines: 'lines',
      discountPct: 'discount',
      notes: 'notes for the client',
      validDays: 'days the prices hold',
      depositPct: 'deposit',
      agreedCents: 'agreed price',
      mealsProvided: 'meals',
      travelKm: 'travel distance',
      accommodationProvided: 'accommodation',
      deliveryBy: 'delivery and collection',
      deliveryCents: "truck's price",
      deliveryTrips: 'delivery or collection',
      deliveryEachDay: 'delivery each day',
      forName: 'person it is for',
    },
    also: { projectId: 'the job it is for, which never changes', base: 'what the draft was when its editor opened, which merges it line by line instead (ADR 0113)' },
    what: quoteVersion,
  },
  'quote.answer': {
    entity: 'quote',
    fields: { answer: "client's answer", on: 'day they answered', why: 'reason they said no', note: 'note on their answer' },
    what: quoteVersion,
    joined: 'on',
    read: (d) => ({ ...d, answer: d.status === 'accepted' || d.status === 'declined' ? d.status : 'none', on: d.answeredOn, why: d.declinedWhy, note: d.declinedNote }),
  },
  'quote.shows': { entity: 'quote', fields: { shows: 'choice of what the client sees' }, what: quoteVersion, joined: 'on', read: (d) => ({ ...d, shows: clientShowsOf(d) }) },
  'quote.invoiced': {
    entity: 'quote',
    fields: { on: 'invoice day', ref: 'invoice number' },
    what: quoteVersion,
    joined: 'on',
    read: (d) => ({ ...d, on: d.invoicedOn, ref: d.invoiceRef }),
  },
  'quote.paid': { entity: 'quote', fields: { on: 'day it was paid' }, what: quoteVersion, joined: 'on', read: (d) => ({ ...d, on: d.paidOn }) },
  'cost.paid': { entity: 'costPaid', fields: { on: 'day it was paid' }, what: always('this timesheet'), joined: 'on', read: (d) => ({ ...d, on: d.paidOn ?? null }), clears: true },
  'price.product': {
    entity: 'productPrice',
    fields: { dayCents: 'price' },
    also: { modelId: 'the product', rate: 'one rule for every product now (ADR 0222), whatever an older app sends' },
    what: always('this product'),
    read: (d) => ({ ...d, dayCents: d.dayCents ?? null }),
    idOf: (a) => text(a.modelId),
    clears: true,
  },
  'price.role': {
    entity: 'rolePrice',
    fields: { dayCents: 'price' },
    also: { role: 'the role, which is what the price is kept by' },
    what: role,
    joined: 'for',
    read: (d) => ({ ...d, dayCents: d.dayCents ?? null }),
    idOf: (a) => (typeof a.role === 'string' ? roleKey(a.role) : undefined),
    clears: true,
  },
  'role.defaults': {
    entity: 'rolePrice',
    fields: { payCents: 'day rate', gradeNeeded: 'grade needed', department: 'department', needsCertificates: 'certificates needed', grades: "grades' own rates" },
    also: { role: 'the role, which is what they are kept by' },
    what: role,
    joined: 'for',
    // Only the grades named, and of each only what is said of it: the others stay as they are.
    read: (d, a) => {
      const by = (d.byGrade ?? {}) as Record<string, Data | undefined>
      const kept = (g: Data, k: string) => (g[k] === undefined ? {} : { [k]: by[String(g.grade)]?.[k] ?? null })
      return { ...d, grades: Array.isArray(a.grades) ? (a.grades as Data[]).map((g) => ({ grade: g.grade, ...kept(g, 'dayCents'), ...kept(g, 'payCents') })) : undefined }
    },
    idOf: (a) => (typeof a.role === 'string' ? roleKey(a.role) : undefined),
    clears: true,
  },
  'price.client': {
    entity: 'clientDiscount',
    fields: { pct: 'discount' },
    also: { clientId: 'the client' },
    what: always('this client'),
    joined: 'for',
    read: (d) => ({ ...d, pct: d.pct ?? null }),
    idOf: (a) => text(a.clientId),
    clears: true,
  },
  'damage.charge': { entity: 'damageCharge', fields: { ask: 'charge', cents: 'amount' }, what: always('this damage'), joined: 'for', read: (d) => ({ ...d, ask: d.ask ?? null, cents: d.cents ?? null }), clears: true },
  'package.save': {
    entity: 'package',
    removedBy: 'package.remove',
    fields: { name: 'name', department: 'department', dayCents: 'price', rate: 'rate', items: 'contents', notes: 'notes' },
    what: named('package'),
  },
  'office.update': {
    entity: 'setting',
    fields: { name: 'name', phone: 'phone number', email: 'email address', vatNumber: 'VAT number', address: 'address' },
    what: always("the office's details"),
    joined: 'in',
    idOf: () => OFFICE_SETTING_ID,
  },
  'company.details': {
    entity: 'setting',
    fields: { tradingName: 'trading name', legalName: 'registered name', croNumber: 'CRO number', registeredAddress: 'registered office', directors: 'directors', vatNumber: 'VAT number', address: 'address' },
    what: always("the company's details"),
    joined: 'in',
    idOf: () => OFFICE_SETTING_ID,
  },
  'timesheets.use': {
    entity: 'setting',
    fields: { on: 'setting', from: 'first day' },
    what: always('timesheets'),
    joined: 'for',
    read: (d) => ({ on: d.useTimesheets, from: d.timesheetsFrom }),
    idOf: () => TIMESHEETS_SETTING_ID,
  },
  'whatsapp.use': {
    entity: 'setting',
    fields: { mode: 'setting', testTo: 'numbers to try it on' },
    what: always('offers on WhatsApp'),
    joined: 'for',
    read: (d) => ({ mode: d.whatsapp, testTo: d.whatsappTestTo }),
    idOf: () => WHATSAPP_SETTING_ID,
  },
  'cables.colours': { entity: 'setting', fields: { colours: 'colours' }, what: always('cable lengths'), joined: 'for', read: (d) => ({ colours: d.cableColours }), idOf: () => CABLES_SETTING_ID },
  'cables.printer': { entity: 'setting', fields: { address: 'address' }, what: always('the cable-label printer'), read: (d) => ({ address: d.ptouchAddress }), idOf: () => CABLES_SETTING_ID },
  'todo.times': { entity: 'setting', fields: { times: 'usual times' }, what: always('tasks'), joined: 'for', read: (d) => ({ times: d.taskTimes }), idOf: () => TODO_SETTING_ID },
  'todo.hours': {
    entity: 'setting',
    fields: { minutes: 'usual length', people: 'people whose day differs' },
    what: always('the working day'),
    joined: 'in',
    read: (d) => ({ ...(d.workDay as Data | undefined) }),
    idOf: () => TODO_SETTING_ID,
  },
  'quoting.update': {
    entity: 'quoteSettings',
    fields: { nextNumber: 'next quote number', terms: 'terms', bank: 'bank details' },
    what: always('what every quote says'),
    joined: 'in',
    idOf: () => QUOTE_SETTINGS_ID,
  },
  'quoting.travel': {
    entity: 'quoteSettings',
    fields: {
      travelFromKm: 'distance travel is charged from',
      fuelCentsPerLitre: 'fuel price',
      litresPer100Km: 'fuel a vehicle uses',
      perDiemCents: 'subsistence',
      fuelAuto: 'monthly fuel price setting',
      fuelMonth: "fuel price's month",
      crewPerCar: 'crew in a car',
      stayFromKm: 'distance accommodation is charged from',
      roomCents: 'room price',
    },
    also: { on: 'the day a fuel price typed in is from' },
    what: always('how travel is charged'),
    joined: 'in',
    idOf: () => QUOTE_SETTINGS_ID,
  },
  'quoting.delivery': {
    entity: 'quoteSettings',
    fields: { baseCents: 'set amount', baseKm: 'km the set amount covers', centsPerKm: 'price a km' },
    what: always('how delivery is charged'),
    joined: 'in',
    read: (d) => ({ baseCents: d.deliveryBaseCents, baseKm: d.deliveryBaseKm, centsPerKm: d.deliveryCentsPerKm }),
    idOf: () => QUOTE_SETTINGS_ID,
  },
  'quoting.quoteCc': { entity: 'quoteSettings', fields: { people: 'staff copied in' }, what: always('quote emails'), joined: 'on', read: (d) => ({ people: d.quoteCc }), idOf: () => QUOTE_SETTINGS_ID },
  'quoting.ownKit': { entity: 'quoteSettings', fields: { costPct: 'running cost' }, what: always('our own kit'), read: (d) => ({ costPct: d.ownKitCostPct }), idOf: () => QUOTE_SETTINGS_ID },
  'quoting.marginTarget': { entity: 'quoteSettings', fields: { pct: 'margin target' }, what: always('every product'), joined: 'for', read: (d) => ({ pct: d.marginTargetPct }), idOf: () => QUOTE_SETTINGS_ID },
  'quoting.reducedDays': { entity: 'quoteSettings', fields: { pct: 'share of a day rate' }, what: always('travel and warehouse days'), joined: 'for', read: (d) => ({ pct: d.reducedDayPct }), idOf: () => QUOTE_SETTINGS_ID },
  'place.upsert': { entity: 'place', removedBy: 'place.remove', fields: { name: 'name', notes: 'notes' }, what: named('place') },
  'purchase.update': {
    entity: 'purchaseRequest',
    fields: { title: 'title', details: 'details', link: 'link', department: 'department' },
    what: (d) => (text(d?.title) ? `the request for ${text(d?.title)}` : 'this request'),
  },
  'purchase.status': {
    entity: 'purchaseRequest',
    fields: { status: 'stage', notes: "office's notes" },
    what: (d) => (text(d?.title) ? `the request for ${text(d?.title)}` : 'this request'),
  },
  'document.save': {
    entity: 'document',
    removedBy: 'document.remove',
    fields: { kind: 'kind', title: 'title', expires: 'day it runs out' },
    also: { personId: WHOSE },
    what: titled('document'),
    elsewhere: certificateDay,
  },
  'document.check': { entity: 'document', fields: { expires: 'day it runs out' }, what: titled('document'), elsewhere: certificateDay },
  'attachment.save': {
    entity: 'attachment',
    removedBy: 'attachment.remove',
    fields: { kind: 'kind', title: 'title', link: 'link', crew: 'crew setting' },
    also: { owner: 'what it is kept on, which never changes', ownerId: 'which one it is kept on, which never changes' },
    what: titled('document'),
  },
  'venueMark.save': {
    entity: 'venueMark',
    removedBy: 'venueMark.remove',
    fields: {
      kind: 'kind',
      name: 'name',
      points: 'place',
      height: 'height',
      loadKg: 'load limit',
      source: "load limit's source",
      supply: 'supply',
      width: 'width',
      high: 'height of the opening',
      note: 'note',
    },
    also: { planId: 'the plan it is on, which never changes', drawing: 'which drawing its place was given on, which goes with the place' },
    with: { points: ['drawing'] },
    what: (d) => (text(d?.name) ? `the mark ${text(d?.name)}` : 'this mark'),
  },
  'venueSight.save': {
    entity: 'venueSight',
    fields: { name: 'name', at: 'place', up: 'height off the floor', turn: 'turn', size: 'size', note: 'note' },
    also: { planId: 'the plan it is on, which never changes', drawing: 'which drawing its place was given on, which goes with the place' },
    with: { at: ['drawing'] },
    what: (d) => (text(d?.name) ? `the view ${text(d?.name)}` : 'this view'),
  },
  'layoutItem.save': {
    entity: 'layoutItem',
    removedBy: 'layoutItem.remove',
    fields: {
      kind: 'kind',
      name: 'name',
      at: 'place',
      up: 'height off the floor',
      turn: 'turn',
      width: 'width',
      height: 'height',
      depth: 'depth',
      hung: 'hung or standing',
      weightKg: 'weight',
      hangsFrom: 'rigging points',
      note: 'note',
      array: 'boxes and angles',
      rise: 'rise towards the back',
    },
    also: {
      projectId: 'the job it is on, which never changes',
      planId: 'the room, which goes with the place',
      drawing: 'which drawing its place was given on, which goes with the place',
      cols: 'its panels, which go with its size',
      rows: 'its panels, which go with its size',
      lineId: 'the line of the quote it is, which goes with its size',
      panelsKg: 'what its panels weigh, which goes with its size',
    },
    with: { at: ['planId', 'drawing'], width: ['cols', 'lineId', 'panelsKg'], height: ['rows', 'lineId', 'panelsKg'] },
    what: (d) => (text(d?.name) ? `${text(d?.name)} in the layout` : 'this part of the layout'),
    // One from before a speaker could be an array has none, and one from before seats could rise is flat.
    read: (d) => ({ ...d, array: d.array ?? null, rise: d.rise ?? 0 }),
  },
  'flySheet.save': {
    entity: 'flySheet',
    removedBy: 'flySheet.remove',
    fields: {
      name: 'name',
      design: 'design it is from',
      box: 'boxes and angles',
      frame: 'frame',
      frameAngle: 'frame angle',
      top: 'top height',
      bottom: 'bottom height',
      weightKg: 'total weight',
      points: 'points',
      note: 'note',
    },
    also: { jobId: 'the job it is on, which never changes', boxes: 'the boxes, which go with their family', splays: 'the angles, which go with the boxes' },
    with: { box: ['boxes', 'splays'] },
    what: (d) => (text(d?.name) ? `the fly sheet ${text(d?.name)}` : 'this fly sheet'),
    joined: 'on',
  },
  'jobPhoto.save': { entity: 'jobPhoto', fields: { caption: 'caption', tags: 'tags' }, what: always('this photo') },
  'jobStep.set': {
    entity: 'jobStep',
    fields: { ownerId: 'person', dueOn: 'day' },
    also: { projectId: 'the job', step: 'the task of the job', done: 'the tick, on or off in one press', by: WHO_DOES_IT },
    what: always('this task'),
    joined: 'on',
    idOf: (a) => (typeof a.projectId === 'string' && typeof a.step === 'string' ? stepId(a.projectId, a.step as JobStep) : undefined),
  },
  'task.save': {
    entity: 'task',
    removedBy: 'task.remove',
    fields: { title: 'words', note: 'note', jobId: 'job', ownerId: 'person', dueOn: 'day', minutes: 'time it takes', repeat: 'repeat' },
    also: { by: WHO_DOES_IT },
    what: titled('task'),
    joined: 'on',
  },
  'task.give': {
    entity: 'task',
    fields: { ownerId: 'person' },
    also: { said: 'what the app calls a task it worked out, for the bell', by: WHO_DOES_IT },
    what: titled('task'),
    joined: 'on',
  },
  'task.plan': {
    entity: 'task',
    fields: { planOn: 'planned day', ownerId: 'person' },
    also: { said: 'what the app calls a task it worked out, for the bell', by: WHO_DOES_IT },
    what: titled('task'),
    joined: 'on',
  },
  'task.time': { entity: 'task', fields: { minutes: 'time it takes' }, also: { by: WHO_DOES_IT }, what: titled('task'), joined: 'on' },
  'task.answer': { entity: 'task', fields: { answer: 'answer' }, also: { by: WHO_DOES_IT }, what: titled('question'), joined: 'to' },
} satisfies { [N in CommandName]?: Checked<N> }

const NEW = 'Adds something that was not there, so nobody else has changed it.'
const PRESS = 'One press, on or off: two people press it the same way or the later one is what is wanted, and nothing typed is in it.'
const MOVED_ON = 'Moves something on, and the server turns it down or lets it be when someone else has moved it on already.'
const HAPPENED = 'Writes down something that happened, beside what others wrote down.'
const GONE = 'Takes something away, and once is enough: a second one finds nothing to do or is turned down in words.'
const MANY = 'Changes many records at once, each looked at as it is when the change arrives.'

/** Every other command, with why it has nothing two people could save over each other. */
export const NOT_CHECKED: Record<Exclude<CommandName, keyof typeof CHECKED>, string> = {
  'person.skill': 'Adds one skill to those a person has, whatever they are by then.',
  'person.newLink': 'The newest link is the only one that works, whoever asked for it.',
  'person.archive': PRESS,
  'person.whatsapp': PRESS,
  'person.merge': MANY,
  'person.erase': MOVED_ON,
  'unavailability.add': 'Adds days off, joined to any they already have.',
  'unavailability.remove': GONE,
  'call.create': NEW,
  'call.cancel': MOVED_ON,
  'call.reopen': MOVED_ON,
  'call.department': 'One department picked for a list of calls in one press.',
  'offer.send': NEW,
  'offer.undo': MOVED_ON,
  'offer.respond': MOVED_ON,
  'offer.confirm': MOVED_ON,
  'offer.refuse': MOVED_ON,
  'offer.cancel': MOVED_ON,
  'offer.seen': MOVED_ON,
  'rms.fillMembers': MANY,
  'project.create': NEW,
  'project.undoStop': 'Puts a job back as the server kept it when it was stopped, once, while there is still time to.',
  'phase.add': NEW,
  'phase.remove': GONE,
  'project.merge': MANY,
  'model.create': NEW,
  'model.add': NEW,
  'model.fill': 'Fills in only what a product has nothing for when it arrives.',
  'model.checked': MOVED_ON,
  'model.finished': MOVED_ON,
  'model.remove': GONE,
  'model.mistake': GONE,
  'model.merge': MANY,
  'model.notSame': 'Says two products are two, which nobody says otherwise but by combining them.',
  'category.rename': MANY,
  'place.remove': GONE,
  'asset.add': NEW,
  'asset.move': 'Where an item was put last is where it is.',
  'asset.relabel': 'The label put on an item last is the one it wears, and one already in use is turned down.',
  'asset.retire': MOVED_ON,
  'asset.reinstate': MOVED_ON,
  'stock.move': 'Takes some from one place and puts them in another, whatever each holds by then.',
  'kit.add': NEW,
  'kit.remove': GONE,
  'kit.fromNotes': MANY,
  'labels.reserve': NEW,
  'labels.printed': 'Only ever counts up.',
  'labels.cancel': GONE,
  'move.record': HAPPENED,
  'fault.report': NEW,
  'fault.close': MOVED_ON,
  'inspection.record': HAPPENED,
  'itemCertificate.remove': GONE,
  'timesheet.send': "Someone's own hours for a booking, sent again as often as they like until the office approves them.",
  'timesheet.approve': 'Its own form says when a newer version has come in, and the server approves once.',
  'timesheet.reopen': MOVED_ON,
  'reading.heads': PRESS,
  'messages.prompt': PRESS,
  'assistant.use': PRESS,
  'links.check': PRESS,
  'links.signIn': PRESS,
  'logo.blackWhite': PRESS,
  'applications.use': PRESS,
  'applications.email': PRESS,
  'applications.ppsn': PRESS,
  'use.record': PRESS,
  'push.use': PRESS,
  'push.dayCards': PRESS,
  'leave.request': NEW,
  'leave.cancel': MOVED_ON,
  'leave.decide': MOVED_ON,
  'lieu.log': NEW,
  'lieu.cancel': MOVED_ON,
  'lieu.decide': MOVED_ON,
  'leave.open': MOVED_ON,
  'late.arrived': MOVED_ON,
  'late.seen': MOVED_ON,
  'document.remove': GONE,
  'count.begin': HAPPENED,
  'count.end': HAPPENED,
  'count.record': HAPPENED,
  'attachment.remove': GONE,
  'venueMark.remove': GONE,
  'layoutItem.remove': GONE,
  'venueSight.remove': GONE,
  'jobRoom.add': HAPPENED,
  'jobRoom.remove': GONE,
  'jobPhoto.remove': GONE,
  'quote.sent': MOVED_ON,
  'quote.delete': GONE,
  'quote.drop': GONE,
  'quote.stands': PRESS,
  'quoting.email': PRESS,
  'quoting.online': PRESS,
  'quoting.damageEmail': PRESS,
  'price.rulesFromRms': 'Turned down whoever sends it: every product is charged by one rule now (ADR 0222).',
  'price.fromRms': MANY,
  'package.remove': GONE,
  'damage.vat': PRESS,
  'damage.sentOtherwise': PRESS,
  'billing.said': PRESS,
  'ownCalendar.stop': GONE,
  'vehicle.archive': PRESS,
  'vehicleDocument.remove': GONE,
  'vehicleFault.report': NEW,
  'vehicleFault.close': PRESS,
  'vehicleBooking.add': NEW,
  'vehicleBooking.remove': GONE,
  'jobRank.set': 'An order moved by hand: the last move is the order, and only the jobs named take new places.',
  'rackSlot.remove': GONE,
  'purchase.ask': NEW,
  'purchase.remove': GONE,
  'purchase.vote': PRESS,
  'purchase.bringIn': NEW,
  'application.take': MOVED_ON,
  'application.drop': MOVED_ON,
  'trackers.use': PRESS,
  'tracker.archive': PRESS,
  'supplier.remove': GONE,
  'task.first': PRESS,
  'task.done': PRESS,
  'task.dismiss': PRESS,
  'task.remove': GONE,
  'task.raise': NEW,
  'loadOut.check': HAPPENED,
  'flySheet.issue': 'Says which save of the sheet was checked, and is turned down when it has been changed since.',
  'flySheet.remove': GONE,
  'flySheet.tick': PRESS,
  'flySheet.open': HAPPENED,
  'consumable.used': HAPPENED,
  'subhireOrder.create': NEW,
  'subhireOrder.remove': GONE,
}

type AnyChecked = Omit<Checked, 'fields'> & { fields: Record<string, string> }

/** What is checked of a command, as anything that has only its name asks; undefined when nothing is. */
export const checkedOf = (name: string): AnyChecked | undefined => (Object.hasOwn(CHECKED, name) ? (CHECKED[name as keyof typeof CHECKED] as unknown as AnyChecked) : undefined)

/**
 * A record from the change feed with its fields as the change sets them, or undefined for one that's gone. One that goes
 * when it's cleared (a price, a discount) reads as one with nothing in it, not as one taken away.
 */
export const readFor = (checked: AnyChecked, data: Data | null | undefined, args: Data): Data | undefined =>
  data || checked.clears ? (checked.read?.(data ?? {}, args) ?? data ?? {}) : undefined
