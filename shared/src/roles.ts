import type { CommandName } from './commands.ts'

/**
 * Roles and what each may change (ADR 0034). A role says what someone
 * signed in can change, on the
 * server, where it counts, and on the device, so a button that can't work
 * isn't offered. Everyone signed in reads the company's work, but money:
 * prices, quotes and what's owed reach only the roles that can see them
 * (ADR 0042), crew rates and private links only the roles that need
 * them (ADR 0046, reading.ts), and other people's details, documents and
 * notes on their time off the office's and heads' (ADR 0062).
 *
 * A role belongs to a staff person on the Crew tab, found by the email
 * their Google account signs in with, as leave already finds "me" (ADR
 * 0024). Roles start off: until someone is made a director, everyone
 * signed in can do everything, as before. Naming the first director
 * switches them on, and there is always at least one after that.
 */

/**
 * The freelancer took the warehouse's place in the list (ADR 0051): the
 * warehouse is a department, run by its head, and a freelancer is who the
 * company books most. A freelancer's own offers, bookings, timesheets and
 * days off go through their private link; signed in, they can look and
 * report a fault, and read nobody's pay or link but their own.
 */
/**
 * The warehouse is a role again (ADR 0351): the people who pick, scan and check kit back change kit and stock without a
 * head of department's role, which also books crew and can be let see rates. In everything else it is staff crew's.
 */
export const ROLES = ['director', 'office', 'head', 'warehouse', 'crew', 'freelancer'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  director: 'Director',
  office: 'Office and production',
  head: 'Head of department',
  warehouse: 'Warehouse',
  crew: 'Staff crew',
  freelancer: 'Freelancer',
}

/** What each role is for, in a line, where a role is chosen. */
export const ROLE_LINES: Record<Role, string> = {
  director: 'Everything, and the things only a director does: roles, erasing a person, deleting a quote, starting fresh.',
  office: 'Jobs, crew, kit and stock, money, and the settings: calendar, office details, bringing lists in, downloads.',
  head: "Crew and their bookings, kit on jobs, stock and the warehouse, the purchase list, and jobs' steps. Not jobs themselves, nor settings.",
  warehouse: "Kit on jobs, stock and the warehouse: pick lists, scanning out and back, labels, counts and faults. Everything else as staff crew: their own leave, offers and tasks, and nobody else's pay, link, email, notes or documents.",
  crew: "Their own leave and days in lieu, answering their own offers, the job steps given to them, putting photos on jobs, saying how a job went, adding new products to the stock list, asking for kit to be bought and voting for it, and reporting a fault. They can look at the rest, but nobody else's pay, link, email, notes or documents.",
  freelancer: "Reporting a fault, adding new products to the stock list, and asking for kit to be bought and voting for it. Their offers, bookings, timesheets, days off and photos of the jobs they're on go through their private link; they can look at the rest, but nobody else's pay, link, phone, email, notes or documents.",
}

/** The kinds of change a role can make. Each command needs exactly one. */
export const ABILITIES = ['jobs', 'crew', 'kit', 'stock', 'fault', 'leave', 'steps', 'ask', 'answer', 'photos', 'debrief', 'products', 'money', 'settings', 'company'] as const
export type Ability = (typeof ABILITIES)[number]

/** Each kind of change, as "Only … can ___". */
const ABILITY_WORDS: Record<Ability, string> = {
  jobs: 'change jobs, clients and venues',
  crew: 'change crew and their bookings',
  kit: 'change the kit on a job',
  stock: 'change stock and the warehouse',
  fault: 'report a fault',
  leave: 'ask for leave',
  steps: "tick off and give out a job's steps",
  ask: 'ask for kit to be bought, or vote for it',
  answer: 'answer their own offers in the app',
  photos: 'put photos on a job and say what they show',
  debrief: 'say how a job went',
  products: 'add new products to the stock list',
  money: 'see and change prices, quotes and what is owed',
  settings: 'change settings, bring lists in or download everything',
  company: 'change roles, erase a person, delete a quote or start fresh',
}

/** What each role can change. A director can change everything. */
export const ROLE_CAN: Record<Role, readonly Ability[]> = {
  director: ABILITIES,
  office: ['jobs', 'crew', 'kit', 'stock', 'fault', 'leave', 'steps', 'ask', 'answer', 'photos', 'debrief', 'products', 'money', 'settings'],
  head: ['crew', 'kit', 'stock', 'fault', 'leave', 'steps', 'ask', 'answer', 'photos', 'debrief', 'products'],
  // The warehouse is staff crew who also change kit on jobs and stock (ADR 0351); held to their own steps and tasks as crew are.
  warehouse: ['kit', 'stock', 'fault', 'leave', 'steps', 'ask', 'answer', 'photos', 'debrief', 'products'],
  // Staff crew tick or hand on their own steps only (ADR 0073), which the step's handler checks on top.
  // and answer their own offers in the app (ADR 0111), which offer.respond's handler checks on top.
  // Every member of staff puts photos on a job (ADR 0182); taking down someone else's needs jobs, which jobPhoto.remove checks on top.
  // Everyone adds new products to the stock list (ADR 0203): only adding, marked "to check" for whoever runs the stock; changing
  // or taking one off stays with stock.
  // Every member of staff says how a job went (ADR 0257): their own debrief, which debrief.save checks on top.
  crew: ['fault', 'leave', 'steps', 'ask', 'answer', 'photos', 'debrief', 'products'],
  // Anyone signed in can ask for kit to be bought and vote for it (ADR 0077); changing someone else's request needs stock, checked by the handler.
  freelancer: ['fault', 'ask', 'products'],
}

/**
 * The ability each command needs. Typed against every command, so a new
 * one doesn't compile until it says which. Deciding leave stays with
 * "Can approve time off" (ADR 0024), checked by the leave handlers on top.
 */
export const COMMAND_NEEDS: Record<CommandName, Ability> = {
  'project.create': 'jobs',
  'project.update': 'jobs',
  'project.undoStop': 'jobs',
  'phase.add': 'jobs',
  'phase.update': 'jobs',
  'phase.remove': 'jobs',
  'project.merge': 'jobs',
  'venue.upsert': 'jobs',
  'venue.pin': 'jobs',
  'client.upsert': 'jobs',
  'rms.fillMembers': 'jobs',
  'attachment.save': 'jobs',
  'attachment.remove': 'jobs',
  // Marks on a venue's 3D plan (ADR 0325) go with its documents.
  'venueMark.save': 'jobs',
  'venueMark.remove': 'jobs',
  // What a venue looks like, on its 3D plan (ADR 0337).
  'venueSight.save': 'jobs',
  'venueSight.remove': 'jobs',
  // A job laid out in its venue (ADR 0335).
  'layoutItem.save': 'jobs',
  'layoutItem.remove': 'jobs',
  'jobRoom.add': 'jobs',
  'jobRoom.remove': 'jobs',
  'jobPhoto.save': 'photos',
  'jobPhoto.remove': 'photos',
  'debrief.save': 'debrief',
  // The shared to-do list (ADR 0286): every member of staff adds, takes and ticks; the handlers hold staff crew to their own.
  'task.save': 'steps',
  'task.give': 'steps',
  'task.first': 'steps',
  'task.done': 'steps',
  'task.remove': 'steps',
  'task.dismiss': 'steps',
  // Claude's own (ADR 0287): raised from the mailbox and the morning's look, never from a device, which the handler checks on top.
  'task.raise': 'money',
  'task.answer': 'steps',
  'task.time': 'steps',
  'task.plan': 'steps',
  // Hours on site (ADR 0284): staff say their own, which siteTime.set checks on top; the office and heads anyone's.
  'siteTime.set': 'steps',
  // A job's load-out check (ADR 0302) reports what wasn't on the van, so it asks what a report does.
  'loadOut.check': 'fault',
  // A job's fly sheets (ADR 0390): made and issued by whoever changes the job; ticked and opened by anyone working from one.
  'flySheet.save': 'jobs',
  'flySheet.issue': 'jobs',
  'flySheet.remove': 'jobs',
  'flySheet.tick': 'fault',
  'flySheet.open': 'fault',
  // Consumables (ADR 0285): whoever runs the stock marks them and settles what a job used.
  'consumable.set': 'stock',
  'consumable.used': 'stock',

  'person.upsert': 'crew',
  'person.level': 'crew',
  'person.grade': 'crew',
  'person.skill': 'crew',
  'person.newLink': 'crew',
  'person.archive': 'crew',
  'person.contact': 'crew',
  // Offers on WhatsApp, for one person (ADR 0125): the office can only turn them off, and their link either way.
  'person.whatsapp': 'crew',
  // Combining people brought in twice (ADR 0055): the crew's records, like an edit. One who signs in with a role needs settings too, on the server.
  'person.merge': 'crew',
  // Which of their addresses is the main one (ADR 0064): an edit of their details. For someone with a role, settings too, on the server.
  'person.mainEmail': 'crew',
  // Applications to join (ADR 0190): taking someone on, or turning them down, is the crew's records, like adding a person.
  'application.take': 'crew',
  'application.drop': 'crew',
  'unavailability.add': 'crew',
  'unavailability.remove': 'crew',
  // Their own calendar (ADR 0044): stopping it is the office's, like their days off. Adding one is a server route that needs crew too.
  'ownCalendar.stop': 'crew',
  'call.create': 'crew',
  'call.update': 'crew',
  'call.cancel': 'crew',
  // Asking for a call again once its job is going again is the office's, as asking for it was (ADR 0164).
  'call.reopen': 'crew',
  'call.department': 'crew',
  'offer.send': 'crew',
  // Taking back an offer just made is the office's, as making it is (ADR 0162).
  'offer.undo': 'crew',
  // Anyone with a role but a freelancer answers their own offers in the app (ADR 0111); the crew ability answers for anyone, as the link and the office always could.
  'offer.respond': 'answer',
  'offer.confirm': 'crew',
  // Saying no to a rate keeps the offer at the rate offered (ADR 0152): it names no rate, so it isn't only for those who read them.
  'offer.refuse': 'crew',
  'offer.cancel': 'crew',
  'offer.seen': 'crew',
  'timesheet.send': 'crew',
  'timesheet.approve': 'crew',
  'timesheet.reopen': 'crew',
  'late.say': 'crew',
  'late.arrived': 'crew',
  'late.seen': 'crew',
  'document.save': 'crew',
  'document.check': 'crew',
  'document.remove': 'crew',

  'kit.add': 'kit',
  'kit.update': 'kit',
  'kit.remove': 'kit',
  // Kit read from jobs' notes (ADR 0043): kit on jobs, with the names it remembers for the next job's notes.
  'kit.fromNotes': 'kit',
  // A vehicle on a job, and who drives it (ADR 0047): kit on a job's people, as vans go out with the kit.
  'vehicleBooking.add': 'kit',
  'vehicleBooking.update': 'kit',
  'vehicleBooking.remove': 'kit',

  'model.create': 'stock',
  // Adding a product on Stock › Add products (ADR 0203): anyone may; it waits to be checked unless they run the stock.
  'model.add': 'products',
  // Filling in what a product on the list is missing from a photo of it (ADR 0219): anyone who adds products; nothing is overwritten.
  'model.fill': 'products',
  'model.checked': 'stock',
  'model.finished': 'stock',
  'model.update': 'stock',
  'model.remove': 'stock',
  'model.mistake': 'stock',
  // Combining products (ADR 0231) changes stock, jobs, quotes and prices at once and can't be undone: the office's and directors'.
  'model.merge': 'settings',
  'model.notSame': 'settings',
  // Renaming a category (ADR 0265) changes the products in it, as changing a product does.
  'category.rename': 'stock',
  'asset.add': 'stock',
  'asset.update': 'stock',
  'asset.move': 'stock',
  'asset.relabel': 'stock',
  'asset.retire': 'stock',
  'asset.reinstate': 'stock',
  'stock.set': 'stock',
  'stock.move': 'stock',
  // Racks' layouts (ADR 0074) are the stock list's.
  'rackSlot.set': 'stock',
  'rackSlot.remove': 'stock',
  // Suppliers (ADR 0253) are whoever sub-hires: those who change a job's kit.
  'supplier.upsert': 'kit',
  'supplier.remove': 'kit',
  // Orders to suppliers (ADR 0254) too; saying a price on one needs money as well, which the handler checks.
  'subhireOrder.create': 'kit',
  'subhireOrder.update': 'kit',
  'subhireOrder.remove': 'kit',
  'subhireOrder.count': 'stock',
  'move.record': 'stock',
  'labels.reserve': 'stock',
  'labels.update': 'stock',
  'labels.cancel': 'stock',
  'labels.printed': 'stock',
  'place.upsert': 'stock',
  'place.remove': 'stock',
  'fault.update': 'stock',
  'fault.close': 'stock',
  'inspection.record': 'stock',
  // Certificates on items (ADR 0094), as the tests they're for.
  'itemCertificate.save': 'stock',
  'itemCertificate.remove': 'stock',
  'count.record': 'stock',
  'count.begin': 'stock',
  'count.end': 'stock',
  // The vehicles themselves and their checks (ADR 0047), kept by whoever keeps the stock.
  'vehicle.save': 'stock',
  'vehicle.offRoad': 'stock',
  'vehicle.archive': 'stock',
  // Their documents, and a fault fixed (ADR 0353); anyone who drives one can say what's wrong with it.
  'vehicleDocument.save': 'stock',
  'vehicleDocument.remove': 'stock',
  'vehicleFault.close': 'stock',
  'vehicleFault.report': 'fault',

  'fault.report': 'fault',

  'leave.request': 'leave',
  'leave.cancel': 'leave',
  'leave.decide': 'leave',
  'leave.allowance': 'leave',
  'leave.open': 'leave',
  'lieu.log': 'leave',
  'lieu.cancel': 'leave',
  'lieu.decide': 'leave',

  // A job's steps (ADR 0073): every member of staff ticks their own; staff crew only theirs, checked by the handler.
  'jobStep.set': 'steps',
  // The Board's order (ADR 0143): the office and the heads, who give out the steps; not staff crew, checked by the handler.
  'jobRank.set': 'steps',

  // The purchase list (ADR 0077): anyone asks and votes, and changes or takes back their own (the handler checks whose);
  // saying where a request is at is stock's, and bringing a list in is settings', like every list.
  'purchase.ask': 'ask',
  'purchase.update': 'ask',
  'purchase.remove': 'ask',
  'purchase.vote': 'ask',
  'purchase.status': 'stock',
  'purchase.bringIn': 'settings',

  // Money (ADR 0042): prices, quotes and what's owed are the office's and the directors'. A role without it isn't sent them either.
  'quote.save': 'money',
  'quote.sent': 'money',
  'quote.answer': 'money',
  // Deleting a quote is an admin's (ADR 0135): a director or a system admin, as erasing a person is. Putting it back is a server route that needs company too.
  'quote.delete': 'company',
  // Dropping an amendment never sent is the office's (ADR 0173): the version the client has stays, so nothing they saw goes.
  'quote.drop': 'money',
  'quote.shows': 'money',
  'quote.stands': 'money',
  'quote.invoiced': 'money',
  'quote.paid': 'money',
  'quoting.update': 'money',
  'quoting.travel': 'money',
  'quoting.email': 'money',
  'quoting.quoteCc': 'money',
  'quoting.online': 'money',
  'quoting.ownKit': 'money',
  'quoting.marginTarget': 'money',
  'quoting.delivery': 'money',
  'quoting.reducedDays': 'money',
  'price.product': 'money',
  'price.rulesFromRms': 'money',
  'price.fromRms': 'money',
  'package.save': 'money',
  'package.remove': 'money',
  'price.role': 'money',
  'role.defaults': 'money',
  'price.client': 'money',
  'cost.paid': 'money',
  // What a damage statement asks the client for (ADR 0252).
  'damage.charge': 'money',
  'damage.vat': 'money',
  'damage.sentOtherwise': 'money',
  'quoting.damageEmail': 'money',
  // A job that's over with no invoice here: billed elsewhere, or nothing to charge (ADR 0306).
  'billing.said': 'money',

  'office.update': 'settings',
  'company.details': 'settings',
  // Whether heads of department see crew rates (ADR 0046): what a role reads is a director's to decide, like the role.
  'reading.heads': 'company',
  // Whether the app prompts messages to crew (ADR 0048): a setting, so the office's as much as a director's.
  'messages.prompt': 'settings',
  // Whether the company uses timesheets (ADR 0090): a setting like messages to crew.
  'timesheets.use': 'settings',
  // Whether Claude is offered inside the app (ADR 0096): a setting like timesheets.
  'assistant.use': 'settings',
  'links.check': 'settings',
  'links.signIn': 'settings',
  // Offers on WhatsApp (ADR 0125): a setting like messages to crew.
  'whatsapp.use': 'settings',
  'cables.colours': 'settings',
  'todo.times': 'settings',
  'todo.hours': 'settings',
  'cables.printer': 'stock',
  'logo.blackWhite': 'settings',
  // Whether the public Apply page takes applications (ADR 0190): a setting like checking links.
  'applications.use': 'settings',
  'applications.email': 'settings',
  'applications.ppsn': 'settings',
  'use.record': 'company',
  'push.use': 'settings',
  'push.dayCards': 'settings',
  // Trackers (ADR 0107): using them, and where the warehouse is, are settings; which item each is on is stock's.
  'trackers.use': 'settings',
  'trackers.home': 'settings',
  'tracker.attach': 'stock',
  'tracker.name': 'stock',
  'tracker.archive': 'stock',

  'person.role': 'company',
  'person.erase': 'company',
}

export const roleCan = (role: Role, ability: Ability) => ROLE_CAN[role].includes(ability)

/** Said to someone answering another person's offer without the crew ability (ADR 0111). */
export const OFFER_NOT_YOURS = 'You can only answer your own offers. The office answers for someone else.'

/** Whether a role sees money at all (ADR 0042): without it, its devices are sent no prices or quotes. None is held to nothing. */
export const roleSeesMoney = (role: Role | null | undefined) => !role || roleCan(role, 'money')

/**
 * The changes that are money's news (audit of 3 December 2026, S1): every command that needs money, and the server's
 * own changes to a quote, the price list or what quoting is set to (a quote emailed, accepted online, deleted or put
 * back). A role that isn't sent money's records isn't told about these either, in the history or its notifications:
 * "Marked the quote for Harbour Lights invoiced, as INV-204" says nothing in euro, but it is the office's business.
 */
export const MONEY_COMMANDS: readonly string[] = (Object.keys(COMMAND_NEEDS) as CommandName[]).filter((name) => COMMAND_NEEDS[name] === 'money')
/** The same, for the changes that aren't a device's commands, as a pattern Postgres and JavaScript both read. */
export const MONEY_CHANGE_PATTERN = '^(quote|quoting|price|package|cost|damage)\\.'
export const isMoneyChange = (name: string) => MONEY_COMMANDS.includes(name) || new RegExp(MONEY_CHANGE_PATTERN).test(name)
export const roleMayRun = (role: Role, name: CommandName) => {
  const needs = COMMAND_NEEDS[name]
  return needs !== undefined && roleCan(role, needs)
}

/** "the office and directors", the roles that can, in the order of the list. */
export function whoCan(ability: Ability): string {
  const names = ROLES.filter((r) => roleCan(r, ability)).map((r) => (r === 'director' ? 'directors' : r === 'crew' ? 'staff crew' : r === 'office' ? 'the office' : r === 'head' ? 'heads of department' : r === 'warehouse' ? 'warehouse staff' : 'freelancers'))
  // Directors last: "the office and directors".
  const ordered = [...names.filter((n) => n !== 'directors'), ...names.filter((n) => n === 'directors')]
  return ordered.length < 2 ? (ordered[0] ?? 'directors') : `${ordered.slice(0, -1).join(', ')} and ${ordered.at(-1)}`
}

/** Why a role can't do something, and what to do about it, in a sentence a person can act on. */
export function refusalFor(role: Role, ability: Ability): string {
  return `Only ${whoCan(ability)} can ${ABILITY_WORDS[ability]}. Your role is ${ROLE_LABELS[role]}; a director can change it on your person on the Crew tab.`
}

/** A person as far as roles need them; a device's copy and the server's rows both fit. */
export interface RolePerson {
  id: string
  kind: 'staff' | 'freelancer'
  email: string | null
  /** The addresses they had as someone they were combined with (ADR 0055), which find them too. Missing on older copies. */
  otherEmails?: readonly string[]
  archived: boolean
  role: Role | null
}

/** Whether an account's address is one of this person's: their own, or one they had as someone they were combined with. */
export const hasEmail = (p: Pick<RolePerson, 'email' | 'otherEmails'>, email: string | null | undefined) => {
  const wanted = (email ?? '').trim().toLowerCase()
  return !!wanted && ((p.email ?? '').trim().toLowerCase() === wanted || (p.otherEmails ?? []).includes(wanted))
}

/** A staff person's role as it stands, as picked on their page: none set is staff crew. A freelancer has none to pick. */
export const roleOfPerson = (p: Pick<RolePerson, 'kind' | 'role'>): Role | null => (p.kind === 'staff' ? (p.role ?? 'crew') : null)

/** Whether roles are on: someone, not archived, is a director. */
export const rolesOn = (people: readonly Pick<RolePerson, 'kind' | 'archived' | 'role'>[]) =>
  people.some((p) => !p.archived && p.kind === 'staff' && p.role === 'director')

/** Who an account is on the Crew tab: the first, by id, not archived, with its email (as the server's personByEmail). */
export function personForEmail<P extends RolePerson>(people: readonly P[], email: string): P | undefined {
  const wanted = email.trim().toLowerCase()
  if (!wanted) return undefined
  return people.filter((p) => !p.archived && hasEmail(p, wanted)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]
}

/**
 * The role a signed-in account acts with. While roles are off, everyone is
 * treated as a director. An account matched to a freelancer is a freelancer
 * (ADR 0051); one matched to nobody is staff crew: it can look, report a
 * fault, and nothing that needs a person of its own.
 */
export function roleForEmail(people: readonly RolePerson[], email: string, admin = false): { role: Role; on: boolean; personId?: string } {
  if (!rolesOn(people)) return { role: 'director', on: false }
  const me = personForEmail(people, email)
  const role: Role = admin ? 'director' : !me ? 'crew' : me.kind === 'freelancer' ? 'freelancer' : (roleOfPerson(me) ?? 'crew')
  return { role, on: true, ...(me ? { personId: me.id } : {}) }
}

/**
 * A system admin (ADR 0060) is an account the
 * server's settings name, not anyone on the Crew tab: whoever builds and
 * sets the app up. They act as a director whatever their person's role says,
 * but aren't one: they don't switch roles on, and don't count as the
 * director who must always be left.
 */
export const isSystemAdmin = (admins: readonly string[] | undefined, email: string | null | undefined) => {
  const wanted = (email ?? '').trim().toLowerCase()
  return !!wanted && (admins ?? []).includes(wanted)
}

/** Two emails as an account is matched to a person: trimmed, in any case. */
export const sameEmail = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/**
 * Whether a person's email and kind decide a role above staff crew (audit
 * finding 12): the email is how their account finds them, and a freelancer
 * has none. Read from the role as kept, so a freelancer who was one counts.
 */
/**
 * Staff held to what is theirs: their own steps and tasks, never the Board's order or giving work out (ADR 0073). Staff
 * crew, and the warehouse (ADR 0351), whose role adds kit and stock and nothing else.
 */
export const ownWorkOnly = (role: string | null | undefined) => role === 'crew' || role === 'warehouse'

export const holdsARole = (p: Pick<RolePerson, 'role'>) => p.role !== null && p.role !== 'crew' && p.role !== 'freelancer'

/**
 * What changing the email, kind or addresses of someone holding a role
 * needs: a director's needs a director (audit, 20 October 2026, finding 10),
 * so the office can't make a director's account its own; anyone else's,
 * a role that changes settings.
 */
export const signInAbility = (held: Role | null | undefined): Ability => (held === 'director' ? 'company' : 'settings')

/** Who can change the email or kind of someone who holds `held`: a role with the ability it needs, or anyone while roles are off. */
export const mayChangeWhoSignsIn = (role: Role | null | undefined, held?: Role | null) => !role || roleCan(role, signInAbility(held))

/** Why someone can't change the email or kind of a person who holds a role. */
export function whoSignsInRefusal(name: string, held: Role, role?: Role): string {
  return `Only ${whoCan(signInAbility(held))} can change ${name}'s email or type: it's how they sign in as ${ROLE_LABELS[held]}.${role ? ` Your role is ${ROLE_LABELS[role]}.` : ''}`
}

/**
 * Who may archive someone: a member of staff who holds a role leaves by the hands that could change how they sign in, a
 * director by a director and anyone else above staff crew by the office or a director (ADR 0356). Archiving ends their
 * sessions and deletes their payment details, so it's no smaller a step than moving their account. Everyone else, by anyone
 * who changes crew.
 */
export const mayArchive = (role: Role | null | undefined, p: Pick<RolePerson, 'kind' | 'role'>) => p.kind !== 'staff' || !holdsARole(p) || mayChangeWhoSignsIn(role, p.role)

/** Why someone can't archive a person who holds a role. */
export function archiveRefusal(name: string, held: Role, role?: Role): string {
  return `Only ${whoCan(signInAbility(held))} can archive ${name}, who signs in as ${ROLE_LABELS[held]}.${role ? ` Your role is ${ROLE_LABELS[role]}.` : ''}`
}

/**
 * Said beside a row of a list being brought in, where the file has another address for someone who holds a role and
 * whoever brings it in couldn't change theirs on the Crew tab: the rest of the row still goes in.
 */
export function signInAddressKept(held: Role, theirs: string | null, files: string): string {
  const who = whoCan(signInAbility(held))
  return theirs?.trim()
    ? `Keeps ${theirs.trim()} as their email: it's how they sign in as ${ROLE_LABELS[held]}, and only ${who} can change it. ${files} isn't added.`
    : `${files} isn't added: an email is how they'd sign in as ${ROLE_LABELS[held]}, and only ${who} can give them one.`
}

/**
 * Why someone can't change a staff person's addresses or type, or put
 * someone on Crew as staff with an address (ADR 0226): any staff address
 * signs in to the app, a personal Gmail as well as a company one, so it's
 * for the office and directors, as anything about who gets in is.
 */
export function staffAddressRefusal(name: string, role?: Role): string {
  return `Only ${whoCan('settings')} can change the email or type of staff such as ${name}: staff sign in to the app with their addresses.${role ? ` Your role is ${ROLE_LABELS[role]}.` : ''}`
}

/** Why the address someone signs in with can't be given to another person: their account would become that person (audit, 20 October 2026, finding 10). */
export const ownAddressRefusal = (email: string) => `${email} is the address you sign in with, so it can't be given to someone else. Sign in with another address first, or ask a director.`

/** Why an email someone else on the Crew tab has can't be given to another person: the account would find the wrong one. */
export const emailInUseRefusal = (other: string) => `${other} already has that email. Each person needs their own, as it's how the app knows who signs in.`
export const emailBackRefusal = (name: string, other: string) =>
  `${other} now has ${name}'s email, so ${name} can't be brought back until one of them has another. Each person needs their own, as it's how the app knows who signs in.`

/** Someone else, not archived, with this email, as the server checks it before keeping one. */
export function emailTakenBy<P extends Pick<RolePerson, 'id' | 'email' | 'otherEmails' | 'archived'>>(people: readonly P[], id: string, email: string | null | undefined): P | undefined {
  if (!email?.trim()) return undefined
  return people.find((p) => p.id !== id && !p.archived && hasEmail(p, email))
}
