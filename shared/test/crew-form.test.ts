import { describe, expect, it } from 'vitest'
import { emailFromFile, keepsName, matchRows, nameCase, readCrewList, readTradesAs } from '../src/crew-import.ts'
import { dateOfBirthShown, maskIdentityDetails, readDateOfBirth, readIdentityDetails, readPassport } from '../src/identity.ts'

/**
 * Bringing in the crew form (ADR 0228): the form's own questions read as a person's fields, its second name and phone as
 * the emergency contact, a question asked down two branches read from whichever was filled, bank details, date of birth
 * and passport read when they make sense and left out with a word when they don't, and someone already here keeping the
 * name and sign-in address the office set. Every person here is made up.
 */

const q = (s: string) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
const line = (cells: string[]) => cells.map(q).join(',')

const HEADER = [
  'By continuing, you acknowledge that you agree',
  'First name',
  'Last name',
  'Phone number',
  'Email',
  'What is your date of birth?',
  'Passport Number',
  'House Number',
  'Address',
  'Address line 2',
  'City/Town',
  'State/Region/Province',
  'Zip/Post code',
  'Country',
  'First name',
  'Last name',
  'Phone number',
  'Are you a First Aider?',
  'Any dietary restrictions or allergies?',
  'Do you currently hold a Full Irish Driving License? ',
  'Are you currently invoicing Session Hire as :',
  'Which Department(s) do you specialise in?',
  'Video. Which specific areas do your proficiencies lie?',
  'Audio. Which specific areas do your proficiencies lie?',
  'What is your company name?',
  'What is your CRO number?',
  'What is your VAT number?',
  "Account Holder's Full Name",
  'Bank Name',
  'IBAN',
  'BIC/ Swift Code',
  'Do you currently hold a Manual Handling certificate?',
  'Score',
  'What is your company name?',
  'What is your VAT number?',
  'What is your CRO number?',
  'Submitted At',
]

const row = (o: Partial<Record<string, string>>) =>
  line([
    'TRUE',
    o.first ?? 'Aoife',
    o.last ?? 'Brennan',
    o.phone ?? '+353871234567',
    o.email ?? 'aoife.brennan@example.com',
    o.dob ?? '18-08-1998',
    o.passport ?? 'PA1234567',
    o.house ?? '12',
    o.street ?? 'Main Street',
    '',
    'Ballyconnell',
    'Co. Cavan',
    'H14 R925',
    'Ireland',
    o.ecFirst ?? 'Mary',
    o.ecLast ?? 'Brennan',
    o.ecPhone ?? '+353861234567',
    'FALSE',
    o.diet ?? 'None',
    'Yes',
    o.trades ?? 'Sole Trader',
    o.depts ?? 'Audio, Video',
    o.video ?? 'LED Screen Build',
    o.audio ?? 'Front of House, Monitors',
    o.co1 ?? '',
    o.cro1 ?? '',
    o.vat1 ?? '',
    o.holder ?? 'Aoife Brennan',
    'AIB',
    o.iban ?? 'IE29 AIBK 9311 5212 3456 78',
    o.bic ?? 'AIBKIE2D',
    'TRUE',
    '3',
    o.co2 ?? '',
    o.vat2 ?? '',
    o.cro2 ?? '',
    '2/12/2026 11:36:15',
  ])

const read = (...rows: string[]) => readCrewList([line(HEADER), ...rows].join('\n'), 'sessionhire.com', '2026-11-30').rows

describe('the crew form, read', () => {
  it('reads a row into a person, with the emergency contact from the second name and phone', () => {
    const [r] = read(row({}))
    expect(r).toMatchObject({
      name: 'Aoife Brennan',
      email: 'aoife.brennan@example.com',
      phone: '+353871234567',
      department: 'Audio',
      homeAddress: '12 Main Street\nBallyconnell\nCo. Cavan\nH14 R925\nIreland',
      emergencyContact: { name: 'Mary Brennan', phone: '+353861234567' },
      tradesAs: 'sole-trader',
      company: { as: 'sole-trader', name: '', vatNumber: null, croNumber: null },
      payment: { accountName: 'Aoife Brennan', iban: 'IE29AIBK93115212345678', bic: 'AIBKIE2D' },
      identity: { dateOfBirth: '1998-08-18', passport: 'PA1234567' },
      problems: [],
    })
    expect(r!.dietary).toBeUndefined()
    expect(r!.skills).toEqual(['Video', 'LED Screen Build', 'Front of House', 'Monitors'])
    expect(r!.certificates).toMatchObject({ 'first-aid': { held: false }, 'driving-licence': { held: true }, 'manual-handling': { held: true } })
    expect(r!.warnings).toBeUndefined()
  })

  it('reads a company from whichever of the two branches was filled', () => {
    const [r] = read(row({ trades: 'Limited Company', co2: 'Brennan Audio Ltd', vat2: 'IE1234567T', cro2: '654321' }))
    expect(r!.company).toEqual({ as: 'company', name: 'Brennan Audio Ltd', vatNumber: 'IE1234567T', croNumber: '654321' })
  })

  it('leaves out what makes no sense, and says so without stopping the row', () => {
    const [r] = read(row({ passport: '0000000000', dob: '31/02/1990', iban: 'NA', bic: 'NA', trades: 'Full time employee', ecPhone: '+353871234567', diet: 'Peanut allergy' }))
    expect(r!.problems).toEqual([])
    expect(r!.identity).toBeUndefined()
    expect(r!.payment).toBeUndefined()
    expect(r!.dietary).toBe('Peanut allergy')
    expect(r!.company).toBeNull()
    expect(r!.warnings).toEqual([
      `"Full time employee" isn't sole trader or company, so how they invoice is left as it was.`,
      "The emergency contact's phone is their own number.",
      'Bank details left out: there is no IBAN.',
      `Couldn't read the date of birth "31/02/1990", so it's left out.`,
    ])
    // A passport that isn't one is said; noughts are taken for none given.
    expect(read(row({ passport: 'NA TEST' }))[0]!.warnings).toEqual([`"NA TEST" doesn't look like a passport number, so it's left out.`])
  })

  it('says when an IBAN does not add up', () => {
    const [r] = read(row({ iban: 'IE48BOFI' }))
    expect(r!.payment).toBeUndefined()
    expect(r!.warnings?.[0]).toMatch(/^Bank details left out: That IBAN doesn't add up/)
  })

  it('writes a name typed all in one case as names are written', () => {
    const [r] = read(row({ first: 'DANIEL PAUL', last: 'FITZGERALD' }))
    expect(r).toMatchObject({ name: 'Daniel Paul Fitzgerald', firstName: 'Daniel Paul', lastName: 'Fitzgerald' })
    expect(nameCase("michael o'brien-kelly")).toBe("Michael O'Brien-Kelly")
    expect(nameCase('John-Luke McKeown')).toBe('John-Luke McKeown')
  })

  it('marks the same email twice, as the form taken twice', () => {
    const rows = read(row({}), row({ depts: 'Lighting' }))
    expect(rows[1]!.problems).toContain('The same email as row 2.')
  })

  it('warns of someone of the same name found by neither email nor phone', () => {
    const [r] = matchRows(read(row({})), [{ id: 'p1', name: 'Aoife Brennan', email: 'aoife@old.example.com', phone: null, archived: false }])
    expect(r!.matched).toBeNull()
    expect(r!.warnings?.[0]).toMatch(/^Aoife Brennan is already on the Crew tab with the email aoife@old\.example\.com/)
    // Matched again on the device: said once.
    expect(matchRows([r!], [{ id: 'p1', name: 'Aoife Brennan', email: 'aoife@old.example.com', phone: null, archived: false }])[0]!.warnings).toHaveLength(1)
  })
})

describe('sole trader or company', () => {
  it('reads the answers people give', () => {
    expect(readTradesAs('Sole Trader')).toBe('sole-trader')
    expect(readTradesAs('Sole trader')).toBe('sole-trader')
    expect(readTradesAs('Limited Company')).toBe('company')
    expect(readTradesAs('Sole trader previously but incorporating at the moment to invoice as company')).toBeNull()
    expect(readTradesAs('FTE')).toBeNull()
    expect(readTradesAs('Self employed')).toBeNull()
  })
})

describe('someone already here', () => {
  it('keeps the name the office set, not one their address spelt', () => {
    expect(keepsName({ name: 'Joe O’Connor', email: 'joe@example.com', archived: false })).toBe(true)
    expect(keepsName({ name: 'Danpaulfitz', email: 'danpaulfitz@example.com', archived: false })).toBe(false)
    expect(keepsName({ name: 'Danpaulfitz', email: 'danpaulfitz@example.com', archived: false, nameChecked: true })).toBe(true)
  })

  it('keeps a sign-in address at the office, and one they are already found by, as their main email', () => {
    const staff = { email: 'aoife@sessionhire.com', otherEmails: ['aoife.brennan@example.com'] }
    expect(emailFromFile('aoife.brennan@example.com', staff, 'sessionhire.com')).toEqual({ email: 'aoife@sessionhire.com', kept: 'theirs' })
    expect(emailFromFile('aoife.home@example.com', staff, 'sessionhire.com')).toEqual({ email: 'aoife@sessionhire.com', kept: 'office' })
    expect(emailFromFile('New@Example.com', { email: 'old@example.com' }, 'sessionhire.com')).toEqual({ email: 'new@example.com', keepEmail: true })
    expect(emailFromFile(null, { email: 'old@example.com' }, 'sessionhire.com')).toEqual({ email: 'old@example.com' })
  })

  it('keeps the address of someone who holds a role where whoever brings the list in could not change it on the Crew tab', () => {
    const director = { email: 'colly@sessionhire.com', role: 'director' as const }
    // Whatever the office domain is, or isn't.
    for (const domain of ['sessionhire.com', null]) {
      expect(emailFromFile('other@example.com', director, domain, 'office')).toEqual({ email: 'colly@sessionhire.com', kept: 'role' })
      expect(emailFromFile('other@sessionhire.com', director, domain, 'office')).toEqual({ email: 'colly@sessionhire.com', kept: 'role' })
    }
    expect(emailFromFile('first@example.com', { email: null, role: 'director' }, null, 'office')).toEqual({ email: null, kept: 'role' })
    // A director changes a director's, the office a head's, and while roles are off nobody is held.
    expect(emailFromFile('other@example.com', director, null, 'director')).toEqual({ email: 'other@example.com', keepEmail: true })
    expect(emailFromFile('other@example.com', { email: 'head@example.com', role: 'head' }, null, 'office')).toEqual({ email: 'other@example.com', keepEmail: true })
    expect(emailFromFile('other@example.com', director, null, null)).toEqual({ email: 'other@example.com', keepEmail: true })
    expect(emailFromFile('other@example.com', director, null)).toEqual({ email: 'other@example.com', keepEmail: true })
  })
})

describe('a date of birth and a passport number', () => {
  const today = '2026-11-30'
  it('reads dates of birth as people type them, day first', () => {
    for (const typed of ['18-08-1998', '18/08/1998', '18.08.1998', '18.08.1998.', '18081998', '1998-08-18']) expect(readDateOfBirth(typed, today)).toBe('1998-08-18')
    expect(readDateOfBirth('30/4/2002', today)).toBe('2002-04-30')
    expect(readDateOfBirth('31/02/1990', today)).toBeUndefined()
    expect(readDateOfBirth('01/01/2020', today)).toBeUndefined()
    expect(readDateOfBirth('soon', today)).toBeUndefined()
  })

  it('reads passport numbers, and not placeholders', () => {
    expect(readPassport('pa 123 4567')).toBe('PA1234567')
    expect(readPassport('0000000000')).toBeUndefined()
    expect(readPassport('NA TEST')).toBeUndefined()
    expect(readPassport('N/A')).toBeUndefined()
  })

  it('says what is wrong as typed on the page, and masks them', () => {
    expect(readIdentityDetails({ dateOfBirth: '', passport: '' }, today)).toEqual({ ok: true, details: { dateOfBirth: '', passport: '' } })
    const bad = readIdentityDetails({ dateOfBirth: 'tomorrow', passport: 'x' }, today)
    expect(bad.ok).toBe(false)
    expect(maskIdentityDetails({ dateOfBirth: '1998-08-18', passport: 'PA1234567' })).toEqual({ dateOfBirth: '••/••/1998', passport: '••••••567' })
    expect(dateOfBirthShown('1998-08-18')).toBe('18/08/1998')
  })
})
