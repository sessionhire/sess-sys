/**
 * Who someone is, for travel and insurance (Colly, 30 November 2026, bringing in the crew form; ADR 0228): their date of
 * birth and passport number. Kept as payment details are (ADR 0193): locked on the server, never in the change feed, read
 * only by directors and the office, masked until a director asks to see them in full, which the history records; and
 * gone when they leave the crew list, are erased, or haven't been booked or asked for in a year.
 */

export interface IdentityDetails {
  /** Their date of birth, as 1998-08-18; '' for none. */
  dateOfBirth: string
  /** Their passport number as written in it, in capitals, without spaces; '' for none. */
  passport: string
}

export type IdentityField = keyof IdentityDetails

export const NO_IDENTITY_DETAILS: IdentityDetails = { dateOfBirth: '', passport: '' }

export interface IdentityDetailsShown {
  kept: boolean
  details: IdentityDetails
  full: boolean
  changedAt?: string
  changedBy?: string
}

/** The youngest and oldest a date of birth can make someone, so a typing slip is caught. */
const YOUNGEST = 14
const OLDEST = 90

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * A date of birth as people type it, day first as Ireland writes it: 18-08-1998, 19/04/1991, 30/4/2002, 16.10.1981,
 * "24.12.1980.", 05041987, or 1998-08-18. Undefined when it can't be read, isn't a real day, or makes someone younger
 * than 14 or older than 90 on `today` (YYYY-MM-DD).
 */
export function readDateOfBirth(typed: string, today: string): string | undefined {
  const t = typed.trim().replace(/\.$/, '')
  let d: number, m: number, y: number
  let match: RegExpExecArray | null
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  else if ((match = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(t))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])]
  else if ((match = /^(\d{2})(\d{2})(\d{4})$/.exec(t))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])]
  else return undefined
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined
  const iso = `${y}-${pad(m)}-${pad(d)}`
  const year = Number(today.slice(0, 4))
  const birthday = `${year}${today.slice(4)}`
  const age = year - y - (iso.slice(4) > birthday.slice(4) ? 1 : 0)
  if (age < YOUNGEST || age > OLDEST) return undefined
  return iso
}

/** A passport number: letters and numbers, 6 to 12 of them, not a placeholder such as 0000000 or "N/A". */
export function readPassport(typed: string): string | undefined {
  const t = typed.replace(/[\s.-]+/g, '').toUpperCase()
  if (!/^[A-Z0-9]{6,12}$/.test(t)) return undefined
  if (/^(.)\1+$/.test(t) || /^(NA|NONE|TEST|NIL)/.test(t)) return undefined
  return t
}

/** The details as typed on the person's page, read: tidied, or what's wrong with each. Nothing at all is fine. */
export function readIdentityDetails(
  typed: Partial<IdentityDetails>,
  today: string
): { ok: true; details: IdentityDetails } | { ok: false; errors: Partial<Record<IdentityField, string>> } {
  const errors: Partial<Record<IdentityField, string>> = {}
  const dob = (typed.dateOfBirth ?? '').trim()
  const pass = (typed.passport ?? '').trim()
  const dateOfBirth = dob ? readDateOfBirth(dob, today) : ''
  const passport = pass ? readPassport(pass) : ''
  if (dateOfBirth === undefined) errors.dateOfBirth = 'Type the date of birth day first, such as 18/08/1998.'
  if (passport === undefined) errors.passport = 'A passport number is 6 to 12 letters and numbers, as printed on the photo page.'
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, details: { dateOfBirth: dateOfBirth!, passport: passport! } }
}

export const hasIdentityDetails = (d: IdentityDetails) => !!(d.dateOfBirth || d.passport)

/** Masked: the year they were born, and a passport number's last three. */
export function maskIdentityDetails(d: IdentityDetails): IdentityDetails {
  return {
    dateOfBirth: d.dateOfBirth ? `••/••/${d.dateOfBirth.slice(0, 4)}` : '',
    passport: d.passport ? `${'•'.repeat(Math.max(0, d.passport.length - 3))}${d.passport.slice(-3)}` : '',
  }
}

/** A date of birth as the page shows it in full: 18/08/1998. */
export const dateOfBirthShown = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso)
