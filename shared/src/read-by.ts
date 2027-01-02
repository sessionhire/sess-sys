import type { EntityName } from './model.ts'

/**
 * Who is sent each kind of record (ADR 0388). A command can't be added without saying which roles may run it
 * (COMMAND_NEEDS); this is the same for reading. Every kind is here, so a new one doesn't build until it says:
 *
 * - `everyone`: every role is sent it as it is. Written down, because that is a decision too.
 * - `money`: only the roles that see money (ADR 0042). MONEY_ENTITY_NAMES is the list the feed goes by, and a test
 *   holds the two to each other.
 * - `rule`: cut down or left out by who is reading. The server's reading rules (server/src/reading.ts) don't build
 *   unless there is one for each of these.
 */
export const READ_BY = {
  // People and what is theirs: other people's details, rates, links, notes and documents are held back (ADR 0046, 0062).
  person: 'rule',
  crewCall: 'rule',
  offer: 'rule',
  timesheet: 'rule',
  document: 'rule',
  application: 'rule',
  siteTime: 'rule',
  // Time off: the days are everyone's, so a planner on any phone is right; what was written about them isn't (ADR 0062).
  unavailability: 'rule',
  leaveRequest: 'rule',
  lieuEntry: 'rule',
  leaveAllowance: 'rule',
  runningLate: 'rule',
  // A year opened for leave, and that someone was erased, with no details of theirs.
  leaveYear: 'everyone',
  erasure: 'everyone',
  // Busy times from a person's own calendar: when, never what, as the days of their time off are.
  ownCalendar: 'everyone',

  // Jobs: office notes, when a client pays, clients' documents, debriefs and other people's tasks are held back.
  project: 'rule',
  client: 'rule',
  attachment: 'rule',
  debrief: 'rule',
  task: 'rule',
  // A fly sheet still being typed, and who hasn't opened one (ADR 0390).
  flySheet: 'rule',
  // What is on a 3D plan goes with the plan (ADR 0330).
  venueMark: 'rule',
  layoutItem: 'rule',
  jobRoom: 'rule',
  venueSight: 'rule',
  // Where and when, and what crew do on the day.
  venue: 'everyone',
  phase: 'everyone',
  jobStep: 'everyone',
  jobRank: 'everyone',
  jobPhoto: 'everyone',
  loadOut: 'everyone',
  // The company calendar's connection and its days: the account is the company's own.
  calendarLink: 'everyone',
  calendarDay: 'everyone',

  // Stock and kit: what the warehouse and crew work from. A product's value and what a supplier charges a day are on
  // the product, and go with it (ADR 0388, left).
  model: 'everyone',
  asset: 'everyone',
  place: 'everyone',
  stock: 'everyone',
  kitLine: 'everyone',
  kitName: 'everyone',
  notesRead: 'everyone',
  labelRun: 'everyone',
  movement: 'everyone',
  fault: 'everyone',
  inspection: 'everyone',
  itemCertificate: 'everyone',
  count: 'everyone',
  countStart: 'everyone',
  rackSlot: 'everyone',
  consumable: 'everyone',
  consumableUse: 'everyone',
  supplier: 'everyone',
  // A supplier order without what it costs, which is money's (subhireOrderCost).
  subhireOrder: 'everyone',
  purchaseRequest: 'everyone',
  purchaseVote: 'everyone',

  // Vehicles: a document that doesn't show in the vehicle is for whoever looks after them (ADR 0353).
  vehicle: 'everyone',
  vehicleBooking: 'everyone',
  vehicleFault: 'everyone',
  vehicleDocument: 'rule',

  // Where tracked kit is right now is for the office, directors and heads (ADR 0107).
  tracker: 'rule',
  trackerSettings: 'rule',

  // What the app is set to: which switches are on, the company's own details.
  setting: 'everyone',

  // Money (ADR 0042).
  quote: 'money',
  package: 'money',
  productPrice: 'money',
  rolePrice: 'money',
  clientDiscount: 'money',
  costPaid: 'money',
  quoteSettings: 'money',
  quoteEmail: 'money',
  damageCharge: 'money',
  damageStatement: 'money',
  jobBilling: 'money',
  subhireOrderCost: 'money',
} as const satisfies Record<EntityName, 'everyone' | 'money' | 'rule'>

/** The kinds the server has a reading rule for. */
export type RuledEntity = { [E in EntityName]: (typeof READ_BY)[E] extends 'rule' ? E : never }[EntityName]

/** Whether this is a kind of record the app knows: one it doesn't is sent to nobody who isn't sent everything. */
export const isKnownEntity = (entity: string): entity is EntityName => Object.hasOwn(READ_BY, entity)
