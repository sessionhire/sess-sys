import { APPLICANT_LEVEL, DEFAULT_LEVEL, fullName, NOTES_LENGTH, tidyDepartment, type Certificates, type Company, type EmergencyContact, type Person, type TradesAs } from './crew.ts'
import { blankRecord, parseCsv } from './csv.ts'
import { irishToday } from './day.ts'
import { readDateOfBirth, readPassport, type IdentityDetails } from './identity.ts'
import { parseEuro } from './money.ts'
import { isPpsn, readPaymentDetails, type PaymentDetails } from './payment.ts'
import { nameKey } from './import.ts'
import { namedFromAddress } from './tidy.ts'
import { holdsARole, mayChangeWhoSignsIn, type Role } from './roles.ts'

/**
 * Bringing in the crew list (ADR 0025): a spreadsheet of staff, freelancers
 * and applicants, read into people for the office to check before any of
 * it is saved. Columns are found by their header names, so a file with
 * them in another order reads the same. Anything the reader isn't sure of
 * is marked as a problem and kept as typed, never guessed at: the office
 * fixes it in place or skips the row. The same checks and the same
 * matching run on the server for the preview, on the device as a row is
 * fixed, and on the server again as the rows go in.
 */

/** A person as the file gives them, before anything is saved. */
export interface CrewListPerson extends Pick<Person, 'name' | 'kind' | 'email' | 'phone' | 'department' | 'level' | 'knownAs' | 'skills' | 'notes'> {
  certificates: Certificates
  company: Company | null
  /** From the crew form (ADR 0228): where they live, who to ring, what they can't eat; null for none given. */
  homeAddress?: string | null
  emergencyContact?: EmergencyContact | null
  dietary?: string | null
  /** Sole trader or company, as the form's "invoicing as" says it; null for an answer that's neither. */
  tradesAs?: TradesAs | null
  /**
   * Their bank details, date of birth and passport number, when the file has them and they read (ADR 0228). Read by the
   * shared reader; the server locks them before the preview goes to the device (`sealed`), so the device never holds
   * them in the open, and drops these.
   */
  payment?: PaymentDetails
  identity?: IdentityDetails
  /** The same, locked by the server for the preview, and opened again by it as the rows go in. */
  sealed?: { payment?: string; identity?: string }
  /** What the reader noticed but needn't stop the row: left out, or worth a look. Never blocks bringing it in. */
  warnings?: string[]
  /** The day rate as the file has it, read into cents when the person goes in; kept as text so a cell that can't be read is shown as it is. */
  dayRate: string
  /**
   * The first and last name, when the file has them in columns of their own
   * (ADR 0066). They go in only while they still make the name: a name the
   * office retyped is split as any other is.
   */
  firstName?: string
  lastName?: string
}

export interface CrewListRow extends CrewListPerson {
  /** The row's line in the file, counting the header as 1, so the office can find it in the spreadsheet. */
  row: number
  /** What the reader couldn't make of the row, in plain words; empty when it read cleanly. */
  problems: string[]
}

/** Someone on the Crew tab a row could match. Archived people are known too, so a leaver is never revived from the file without a word. */
export interface KnownPerson {
  id: string
  name: string
  email: string | null
  /** The addresses they had as someone they were combined with (ADR 0055), which find them too. */
  otherEmails?: readonly string[]
  phone: string | null
  archived: boolean
  /** Their name was given or checked in Tidy up (ADR 0068), so it's theirs even where their address spells it. */
  nameChecked?: boolean
  /** The role they hold, which decides who may change the address they sign in with. */
  role?: Role | null
}

/** Someone already on the Crew tab that a row would update. */
export interface CrewListMatch {
  id: string
  name: string
  by: 'email' | 'phone'
}

export interface CrewListPreviewRow extends CrewListRow {
  matched: CrewListMatch | null
}

export interface CrewListCounts {
  rows: number
  /** Rows that would add a person. */
  new: number
  /** Rows that would update someone. */
  updates: number
  skipped: number
  /** Rows not skipped that still have a problem. */
  problems: number
}

/** What the preview answers with. */
export interface CrewListPreview {
  rows: CrewListPreviewRow[]
  counts: CrewListCounts
  /** The office email's domain, which makes a row staff; null while no office email is set, when everyone comes in as a freelancer. */
  officeDomain: string | null
  /** The role of whoever asked for the preview, once roles are on: a row keeps an address they couldn't change on the Crew tab. */
  asker?: Role | null
}


export interface CrewListResult {
  added: number
  updated: number
  /** Matched people the file would change nothing about, so nothing was sent for them. */
  unchanged: number
  skipped: number
  /** People whose bank details, or passport number and date of birth, were kept locked from the file (ADR 0228). */
  locked?: number
}

// Phones.

/** Country codes a bare foreign number may start with; Ireland's is handled on its own. */
const COUNTRY_CODES = ['44', '34', '385', '55', '86', '1', '33', '49', '39', '31', '48']

export const PHONE_HINT = "Couldn't read this phone number. Put it in international form, like +353 87 123 4567."

/** A phone in international form, or as typed with why it couldn't be read; null for nothing typed. */
export type PhoneRead = { phone: string | null; problem?: undefined } | { phone: string; problem: string }

/**
 * A phone number as the file or the office typed it, in international form:
 * spaces, dashes, brackets and dots go; "00" becomes "+"; a leading "+" is
 * kept; "0" and eight or nine digits is Irish, as is nine digits starting
 * with 8 where a spreadsheet ate the 0, and "353…" without its plus; a
 * bare foreign number of ten or more digits starting with a country code
 * from the short list gets its "+". Anything else is marked, never guessed:
 * a UK number typed locally (0 and ten digits), a 0 after the "+", or a
 * trunk 0 after the Irish or UK code, which no number has.
 */
export function normalisePhone(typed: string): PhoneRead {
  const kept = typed.trim()
  // "(0)" after a country code isn't dialled.
  const bare = kept.replace(/\(0\)/g, '').replace(/[\s\-().]/g, '')
  if (!bare) return { phone: null }
  let digits: string
  if (bare.startsWith('00')) digits = bare.slice(2)
  else if (bare.startsWith('+')) digits = bare.slice(1)
  else if (/^0\d{8,9}$/.test(bare)) digits = `353${bare.slice(1)}`
  else if (/^8\d{8}$/.test(bare)) digits = `353${bare}`
  else if (/^353\d{7,}$/.test(bare)) digits = bare
  else if (/^\d{10,}$/.test(bare) && COUNTRY_CODES.some((c) => bare.startsWith(c))) digits = bare
  else return { phone: kept, problem: PHONE_HINT }
  if (!/^\d{7,15}$/.test(digits) || /^(0|3530|440)/.test(digits)) return { phone: kept, problem: PHONE_HINT }
  return { phone: `+${digits}` }
}

/** The digits two phones are compared by: in international form where that can be read, else as typed. */
export function phoneDigits(typed: string | null | undefined): string {
  if (!typed) return ''
  const read = normalisePhone(typed)
  return (read.problem === undefined && read.phone ? read.phone : typed).replace(/\D/g, '')
}

// Emails.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const EMAIL_HINT = "That email address doesn't look right."

/** The domain of an email, lower-cased; null for none. */
export function domainOf(email: string | null | undefined): string | null {
  const at = email?.trim().toLowerCase().split('@')[1]
  return at || null
}

// The rest of a row's problems, said the same way everywhere.

export const NAME_HINT = 'The name can be up to 200 characters.'
export const NO_CONTACT_HINT = 'No email or phone, so there is no way to reach them.'
export const BAD_LETTERS_HINT = "Some letters didn't come through. Save the file as CSV UTF-8 and choose it again."
/** "Old Timer is archived. Skip this row, or bring them back on the Crew tab and choose the file again." */
export const archivedHint = (name: string) => `${name} is archived. Skip this row, or bring them back on the Crew tab and choose the file again.`

// The file.

/** What each field is headed in the file, lower-cased; the first found wins. */
const HEADERS = {
  firstName: ['first name', 'first', 'forename'],
  lastName: ['last name', 'last', 'surname'],
  name: ['name', 'full name'],
  department: ['department', 'dept', 'which department(s) do you specialise in?', 'departments'],
  phone: ['phone', 'mobile', 'phone number', 'mobile number'],
  email: ['email', 'email address', 'e-mail'],
  preferred: ['preferred'],
  onboarded: ['onboarded'],
  firstAid: ['first aider', 'first aid', 'are you a first aider?'],
  manualHandling: ['manual handling cert', 'manual handling', 'do you currently hold a manual handling certificate?'],
  drivingLicence: ['driving licence', 'driving license', 'do you currently hold a full irish driving license?', 'do you currently hold a full irish driving licence?'],
  // Safe Pass, working at height and IPAF (ADR 0028), under the names a spreadsheet might give them.
  safePass: ['safe pass', 'safepass', 'safe-pass', 'safe pass card'],
  workingAtHeight: ['working at height', 'working at heights', 'wah'],
  ipaf: ['ipaf', 'ipaf card', 'pal card', 'ipaf pal card'],
  dayRate: ['day rate (eur)', 'day rate', 'rate'],
  companyName: ['company name', 'company', 'what is your company name?'],
  vatNumber: ['vat number', 'vat', 'what is your vat number?', 'vat identification number'],
  croNumber: ['cro number', 'cro', 'what is your cro number?'],
  notes: ['notes', 'note'],
  skills: ['skillsets / tags', 'skillsets', 'skills', 'tags'],
  knownAs: ['known as', 'goes by'],
  // The crew form's own questions (ADR 0228), and the names a crew-planning spreadsheet gives the same things.
  dateOfBirth: ['what is your date of birth?', 'date of birth', 'birthdate', 'dob'],
  passport: ['passport number', 'passport'],
  dietary: ['any dietary restrictions or allergies?', 'dietary needs', 'dietary', 'allergies'],
  tradesAs: ['are you currently invoicing session hire as :', 'are you currently invoicing session hire as:', 'are you currently invoicing session hire as', 'invoicing as', 'trades as'],
  homeAddress: ['home address'],
  houseNumber: ['house number'],
  street: ['address', 'street', 'address line 1'],
  address2: ['address line 2', 'extra address line'],
  city: ['city/town', 'city', 'town'],
  county: ['state/region/province', 'state/province', 'county'],
  postcode: ['zip/post code', 'postal code', 'postcode', 'eircode'],
  country: ['country'],
  emergencyName: ['emergency contact name'],
  emergencyPhone: ['emergency contact phone', 'emergency contact', 'emergency phone'],
  accountName: ["account holder's full name", 'account holder', 'name on the account', 'account name'],
  iban: ['iban'],
  bic: ['bic/ swift code', 'bic/swift code', 'bic', 'swift', 'swift code'],
  ppsn: ['pps number', 'ppsn', 'pps'],
} as const
type Field = keyof typeof HEADERS

export const MOST_SKILLS = 30
export const SKILL_LENGTH = 60

const tidy = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * Which columns hold each field, by the header row: every column headed with the first of its names that the file
 * uses. A form that asks the same question down two branches (the crew form asks "What is your company name?" of a
 * sole trader and of a company) has it twice, and a row's answer is in whichever was filled.
 */
function columnsOf(header: readonly string[]): Partial<Record<Field, number[]>> {
  const at = new Map<string, number[]>()
  header.forEach((h, i) => at.set(tidy(h), [...(at.get(tidy(h)) ?? []), i]))
  const out: Partial<Record<Field, number[]>> = {}
  for (const field of Object.keys(HEADERS) as Field[]) {
    const cols = HEADERS[field].map((name) => at.get(name)).find((n) => n !== undefined)
    if (cols) out[field] = cols
  }
  return out
}

/** Every column the crew form asks a department's own skills in: "Audio. Which specific areas do your proficiencies lie?" */
const skillColumns = (header: readonly string[]) => header.flatMap((h, i) => (/which specific areas do your proficiencies lie/i.test(h) ? [i] : []))

/** The fields a form asks twice of the same person, where only the first is theirs: the crew form's second name and phone are the emergency contact's. */
const THEIRS_FIRST: readonly Field[] = ['firstName', 'lastName', 'name', 'phone', 'email']

/** A name typed all in capitals or all in small letters, written as names are: "SONG DU" is Song Du. One already mixed is left as typed. */
export function nameCase(typed: string): string {
  const t = typed.trim().replace(/\s+/g, ' ')
  if (!/\p{L}/u.test(t) || (t !== t.toUpperCase() && t !== t.toLowerCase())) return t
  return t.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_m, before: string, letter: string) => before + letter.toUpperCase())
}

/** Sole trader or company, as people answer "invoicing as"; null for anything else ("Full time", "Self employed"). */
export function readTradesAs(typed: string): TradesAs | null {
  const t = tidy(typed)
  if (/\bsole\s*trader\b/.test(t) && !/\bincorporat/.test(t)) return 'sole-trader'
  if (/\b(limited|ltd|company)\b/.test(t) && !/\bincorporat/.test(t)) return 'company'
  return null
}

/** Answers that mean nothing given: "None", "N/A", "X", "?", "Not applicable". */
const nothing = (typed: string) => /^(none|n\/?a|na|nil|no|x|\?|-|not applicable|0+)$/i.test(typed.trim())

/** Yes or no as a spreadsheet says it; null for blank or anything else. */
export function yesNo(cell: string): boolean | null {
  const s = tidy(cell)
  if (['yes', 'y', 'true', '1'].includes(s)) return true
  if (['no', 'n', 'false', '0'].includes(s)) return false
  return null
}

/** The level the file's flags make: preferred 3, onboarded 2, an applicant 0, else known. */
export function levelFrom(f: { preferred: boolean | null; onboarded: boolean | null; notes: string }): number {
  if (f.preferred) return 3
  if (f.onboarded) return 2
  if (/applicant/i.test(f.notes)) return APPLICANT_LEVEL
  return DEFAULT_LEVEL
}

/** Tags split on commas or semicolons, trimmed, each once, up to 30. */
export function readSkills(cell: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of cell.split(/[,;]/)) {
    const skill = raw.trim().slice(0, SKILL_LENGTH)
    if (!skill || seen.has(skill.toLowerCase())) continue
    seen.add(skill.toLowerCase())
    out.push(skill)
    if (out.length === MOST_SKILLS) break
  }
  return out
}

/** A row's first and last name as the person's change takes them: the file's own, while they still make the row's name; none otherwise, and the name is split. */
export function namesOfRow(r: Pick<CrewListPerson, 'name' | 'firstName' | 'lastName'>): { firstName: string; lastName: string } | Record<string, never> {
  if (!r.firstName?.trim()) return {}
  const parts = { firstName: r.firstName.trim(), lastName: r.lastName?.trim() ?? '' }
  return fullName(parts) === r.name.trim().replace(/\s+/g, ' ') ? parts : {}
}

/**
 * The rows of the file as people, with each row's problems, or why the file
 * can't be read at all. `officeDomain` is the office email's domain, which
 * makes a row staff.
 */
export function readCrewList(text: string, officeDomain: string | null, today = irishToday()): { rows: CrewListRow[]; problem?: string } {
  // A spreadsheet saved as plain CSV on Windows isn't UTF-8, and its accented letters arrive as the replacement mark.
  if (text.includes('�')) return { rows: [], problem: BAD_LETTERS_HINT }
  const lines = parseCsv(text)
  const header = lines[0]
  if (!header || blankRecord(header)) return { rows: [], problem: 'The file is empty.' }
  const col = columnsOf(header)
  if (col.firstName === undefined && col.lastName === undefined && col.name === undefined)
    return { rows: [], problem: 'No name column was found. The first row needs First Name and Last Name, or Name.' }
  // The crew form asks for the emergency contact as a second First name, Last name and Phone number.
  const second = (f: Field) => col[f]?.[1]
  const emergency = {
    first: col.emergencyName ? undefined : second('firstName'),
    last: col.emergencyName ? undefined : second('lastName'),
    phone: col.emergencyPhone ? undefined : second('phone'),
  }
  const skillCols = skillColumns(header)
  const rows: CrewListRow[] = []
  lines.forEach((line, i) => {
    if (i === 0 || blankRecord(line)) return
    const at = (c: number | undefined) => (c === undefined ? '' : (line[c] ?? '').trim())
    const cell = (f: Field) => {
      const cols = col[f] ?? []
      return THEIRS_FIRST.includes(f) ? at(cols[0]) : (cols.map(at).find(Boolean) ?? '')
    }
    const warnings: string[] = []
    const notes = cell('notes')
    const held = (f: Field) => yesNo(cell(f))
    const certificates: Certificates = {}
    for (const [kind, f] of [
      ['first-aid', 'firstAid'],
      ['manual-handling', 'manualHandling'],
      ['driving-licence', 'drivingLicence'],
      ['safe-pass', 'safePass'],
      ['working-at-height', 'workingAtHeight'],
      ['ipaf', 'ipaf'],
    ] as const) {
      const h = held(f)
      if (h !== null) certificates[kind] = { held: h, expires: null, note: '' }
    }
    const said = (f: Field) => (nothing(cell(f)) ? '' : cell(f))
    const companyName = said('companyName')
    const vatNumber = said('vatNumber')
    const croNumber = said('croNumber')
    const tradesAsTyped = cell('tradesAs')
    const tradesAs = tradesAsTyped ? readTradesAs(tradesAsTyped) : null
    if (tradesAsTyped && !tradesAs) warnings.push(`"${tradesAsTyped.slice(0, 60)}" isn't sole trader or company, so how they invoice is left as it was.`)
    const company: Company | null =
      companyName || vatNumber || croNumber || tradesAs
        ? { ...(tradesAs ? { as: tradesAs } : {}), name: companyName.slice(0, 200), vatNumber: vatNumber.slice(0, 40) || null, croNumber: croNumber.slice(0, 40) || null }
        : null
    // Departments, several to a cell on the form: the first is their department and the others are kept as skills, with
    // what they do in each.
    const departments = readSkills(cell('department')).map((d) => tidyDepartment(d.slice(0, 60))!)
    const skills = readSkills([cell('skills'), ...departments.slice(1), ...skillCols.map(at)].filter(Boolean).join(', '))
    const firstName = nameCase(cell('firstName'))
    const lastName = nameCase(cell('lastName'))
    // Where they live, from the form's lines, one to a line.
    const street = [said('houseNumber'), said('street')].filter(Boolean).join(' ')
    const homeAddress = (said('homeAddress') || [street, said('address2'), said('city'), said('county'), said('postcode'), said('country')].filter(Boolean).join('\n')).slice(0, 400) || null
    const emergencyName = [at(emergency.first), at(emergency.last)].filter(Boolean).join(' ') || said('emergencyName')
    const emergencyTyped = emergency.phone !== undefined ? at(emergency.phone) : said('emergencyPhone')
    const emergencyRead = normalisePhone(emergencyTyped)
    if (emergencyRead.problem) warnings.push(`Couldn't read the emergency contact's phone "${emergencyTyped.slice(0, 40)}", so it's left out.`)
    const emergencyPhone = emergencyRead.problem ? null : emergencyRead.phone
    const ownPhone = normalisePhone(cell('phone'))
    if (emergencyPhone && ownPhone.phone === emergencyPhone) warnings.push("The emergency contact's phone is their own number.")
    const emergencyContact = emergencyName || emergencyPhone ? { name: nameCase(emergencyName).slice(0, 100), phone: emergencyPhone } : null
    const dietary = said('dietary').slice(0, 200) || null
    // Bank details, date of birth and passport: kept locked (ADRs 0193, 0228), and only when they read; else left out, said.
    const bank = { accountName: said('accountName'), iban: said('iban'), bic: said('bic'), ppsn: said('ppsn') }
    let payment: PaymentDetails | undefined
    if (bank.iban || bank.ppsn) {
      const read = readPaymentDetails({ ...bank, vatNumber: '' })
      if (read.ok) payment = read.details
      else warnings.push(`Bank details left out: ${Object.values(read.errors)[0]}`)
    } else if (bank.accountName) warnings.push('Bank details left out: there is no IBAN.')
    const dobTyped = said('dateOfBirth')
    const dateOfBirth = dobTyped ? readDateOfBirth(dobTyped, today) : ''
    if (dateOfBirth === undefined) warnings.push(`Couldn't read the date of birth "${dobTyped.slice(0, 20)}", so it's left out.`)
    const passTyped = said('passport')
    const passport = passTyped ? readPassport(passTyped) : ''
    if (passport === undefined) warnings.push(`"${passTyped.slice(0, 20)}" doesn't look like a passport number, so it's left out.`)
    else if (passport && isPpsn(passport)) warnings.push('The passport number looks like a PPS number. Check it on their page.')
    const identity = dateOfBirth || passport ? { dateOfBirth: dateOfBirth ?? '', passport: passport ?? '' } : undefined
    rows.push({
      // The line in the file, so "row 4" is line 4 of the spreadsheet even after a blank line.
      row: i + 1,
      name: [firstName, lastName].filter(Boolean).join(' ') || nameCase(cell('name')),
      ...(firstName ? { firstName: firstName.slice(0, 100), lastName: lastName.slice(0, 100) } : {}),
      kind: 'freelancer',
      email: cell('email') || null,
      phone: cell('phone') || null,
      department: departments[0] ?? null,
      level: levelFrom({ preferred: held('preferred'), onboarded: held('onboarded'), notes }),
      knownAs: cell('knownAs').slice(0, 100) || null,
      skills,
      certificates,
      company,
      dayRate: cell('dayRate'),
      notes: notes.slice(0, NOTES_LENGTH),
      ...(homeAddress ? { homeAddress } : {}),
      ...(emergencyContact ? { emergencyContact } : {}),
      ...(dietary ? { dietary } : {}),
      ...(tradesAs ? { tradesAs } : {}),
      ...(payment ? { payment } : {}),
      ...(identity ? { identity } : {}),
      ...(warnings.length ? { warnings } : {}),
      problems: [],
    })
  })
  return { rows: checkRows(rows, officeDomain) }
}

/**
 * Every row checked again from its fields, as the reader does and as the
 * office fixes a row in place: the name and email tidied, the phone put in
 * international form or kept as typed with its problem, the day rate read,
 * the kind by the email's domain, and a row that repeats an earlier row's
 * email or phone marked, so nobody comes in twice from one file. Skipped
 * rows are out of the running, so a skipped double blocks nothing.
 */
export function checkRows<R extends CrewListRow & { skip?: boolean }>(rows: readonly R[], officeDomain: string | null): R[] {
  const emails = new Map<string, number>()
  const phones = new Map<string, number>()
  return rows.map((r) => {
    const problems: string[] = []
    const name = r.name.trim().replace(/\s+/g, ' ')
    if (!name) problems.push('No name.')
    else if (name.length > 200) problems.push(NAME_HINT)
    const email = r.email?.trim().toLowerCase() || null
    if (email && !EMAIL.test(email)) problems.push(EMAIL_HINT)
    const read = normalisePhone(r.phone ?? '')
    if (read.problem) problems.push(read.problem)
    if (!email && !read.phone) problems.push(NO_CONTACT_HINT)
    const rate = parseEuro(r.dayRate)
    if (rate.reason !== undefined) problems.push(`Couldn't read the day rate "${r.dayRate.trim()}". ${rate.reason} Fix it in the file, or skip the row.`)
    if (!r.skip) {
      if (email && EMAIL.test(email)) {
        const first = emails.get(email)
        if (first !== undefined) problems.push(`The same email as row ${first}.`)
        else emails.set(email, r.row)
      }
      const digits = read.problem === undefined ? phoneDigits(read.phone) : ''
      if (digits) {
        const first = phones.get(digits)
        if (first !== undefined) problems.push(`The same phone as row ${first}.`)
        else phones.set(digits, r.row)
      }
    }
    const kind = officeDomain !== null && domainOf(email) === officeDomain ? 'staff' : 'freelancer'
    return { ...r, name, email, phone: read.phone, kind, problems }
  })
}

/**
 * Who each row would update: by email first, case aside, then by phone,
 * digits compared after both are normalised. What the office must decide
 * is marked, never guessed at: a row whose email is one person's and
 * whose phone is another's, two rows that would update one person, and a
 * row for someone archived, who is never changed or brought back from the
 * file. Skipped rows don't count against the others.
 */
export function matchRows<R extends CrewListRow & { skip?: boolean }>(rows: readonly R[], known: readonly KnownPerson[]): (R & { matched: CrewListMatch | null })[] {
  const byEmail = new Map<string, KnownPerson>()
  const byPhone = new Map<string, KnownPerson>()
  for (const k of known) {
    for (const email of [k.email?.trim().toLowerCase(), ...(k.otherEmails ?? [])]) if (email && !byEmail.has(email)) byEmail.set(email, k)
    const digits = phoneDigits(k.phone)
    if (digits && !byPhone.has(digits)) byPhone.set(digits, k)
  }
  // Who each person is updated by, so a second row for them is marked.
  const taken = new Map<string, number>()
  return rows.map((r) => {
    const problems = [...r.problems]
    const byMail = r.email ? byEmail.get(r.email.trim().toLowerCase()) : undefined
    const byCall = r.phone ? byPhone.get(phoneDigits(r.phone)) : undefined
    const hit = byMail ?? byCall
    let matched: CrewListMatch | null = null
    const warnings = [...(r.warnings ?? [])]
    // Someone of the same name found by neither: most likely them under another address, which would make two of them.
    const namesake = !hit && r.name ? known.find((k) => !k.archived && nameKey(k.name) === nameKey(r.name)) : undefined
    const namesakeSaid = namesake
      ? `${namesake.name} is already on the Crew tab with ${namesake.email ? `the email ${namesake.email}` : 'other details'}. If it's them, skip this row and give them this email on their page first, then choose the file again.`
      : ''
    // Matched again on the device as rows are fixed: said once.
    if (namesakeSaid && !warnings.includes(namesakeSaid)) warnings.push(namesakeSaid)
    if (hit?.archived) problems.push(archivedHint(hit.name))
    else if (hit) {
      matched = { id: hit.id, name: hit.name, by: byMail ? 'email' : 'phone' }
      if (byMail && byCall && byCall.id !== byMail.id) problems.push(`This phone is ${byCall.name}'s.`)
      if (!r.skip) {
        const first = taken.get(hit.id)
        if (first !== undefined) problems.push(`Row ${first} also updates ${hit.name}.`)
        else taken.set(hit.id, r.row)
      }
    }
    return { ...r, matched, problems, ...(warnings.length ? { warnings } : {}) }
  })
}

/**
 * Whether someone already here keeps the name the app has for them, rather than the file's (ADR 0228): they do, unless
 * the app's is only what their email address spelt ("Danpaulfitz"). A form people filled in themselves writes names
 * every which way, and the office has usually set theirs right.
 */
export const keepsName = (was: Pick<Person, 'name' | 'email' | 'archived'> & Partial<Pick<Person, 'nameChecked'>>) => !!was.name.trim() && !namedFromAddress(was)

/**
 * The email someone already here ends up with when the file gives one (audit, 5 November 2026, finding 10; ADR 0228):
 * the file's becomes their main one and the old one still finds them, except where the file's is one they're already
 * found by, or theirs is at the office's own domain, which is how they sign in: then theirs stays main. So does the
 * address of someone who holds a role, where whoever brings the list in (`asker`, their role once roles are on) couldn't
 * change it on the Crew tab either: a list changes no more than its bringer may (audit, 1 January 2027, finding 2).
 */
export function emailFromFile(
  file: string | null,
  was: { email: string | null; otherEmails?: readonly string[]; role?: Role | null },
  officeDomain: string | null,
  asker?: Role | null
): { email: string | null; keepEmail?: true; kept?: 'theirs' | 'office' | 'role' } {
  const typed = file?.trim().toLowerCase() || null
  const theirs = was.email?.trim().toLowerCase() || null
  if (!typed || typed === theirs) return { email: was.email ?? typed }
  if ((was.otherEmails ?? []).includes(typed)) return { email: was.email, kept: 'theirs' }
  if (holdsARole({ role: was.role ?? null }) && !mayChangeWhoSignsIn(asker, was.role)) return { email: was.email, kept: 'role' }
  if (theirs && officeDomain && domainOf(theirs) === officeDomain && domainOf(typed) !== officeDomain) return { email: was.email, kept: 'office' }
  return { email: typed, ...(theirs ? { keepEmail: true as const } : {}) }
}

/** The rows as the preview shows them: checked, then matched. The device runs this again as the office fixes or skips a row, with the people it holds. */
export const previewRows = <R extends CrewListRow & { skip?: boolean }>(rows: readonly R[], officeDomain: string | null, known: readonly KnownPerson[]) =>
  matchRows(checkRows(rows, officeDomain), known)

/** The counts at the top of the preview, as the office fixes and skips rows. */
export function importCounts(rows: readonly (CrewListPreviewRow & { skip?: boolean })[]): CrewListCounts {
  const live = rows.filter((r) => !r.skip)
  return {
    rows: rows.length,
    new: live.filter((r) => !r.matched).length,
    updates: live.filter((r) => r.matched).length,
    skipped: rows.length - live.length,
    problems: live.filter((r) => r.problems.length > 0).length,
  }
}

/** "Bring in 24 people", "Bring in 1 person", or why not yet. */
export function bringInLabel(counts: CrewListCounts): string {
  const n = counts.rows - counts.skipped
  if (n === 0) return 'Nothing to bring in'
  return `Bring in ${n} ${n === 1 ? 'person' : 'people'}`
}
