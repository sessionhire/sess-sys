/**
 * The company's Google accounts beside the app's staff (ADR 0221): every
 * @sessionhire.com address Google Workspace holds, when it was last used,
 * and whether the person is still on Crew, so a director can see who has
 * left but still holds an address. The app only reads the list; accounts
 * are suspended or deleted in Google Admin.
 */

/** Why an account is worth a look, the strongest first. */
export type AccountFlag = 'archived' | 'idle' | 'not-on-crew'

export interface CompanyAccount {
  /** Google's id for the account, for its page in Google Admin. */
  id: string
  email: string
  name: string
  /** Can't sign in, but still counted by Google until it's deleted or archived. */
  suspended: boolean
  /** Archived in Google: kept, with no licence. */
  archived: boolean
  admin: boolean
  /** Its last sign-in to Google, or null for never. */
  lastSignIn: string | null
  created: string | null
  /** Its last sign-in to this app, or null for never. */
  appSignIn: string | null
  /** The person on Crew with this address, if there is one. */
  person: { id: string; name: string; kind: 'staff' | 'freelancer'; archived: boolean } | null
  flag: AccountFlag | null
}

export interface CompanyAccountsStatus {
  /** The server has the Google key, so the list can be connected. */
  available: boolean
  state: 'off' | 'on' | 'reconnect'
  /** Who connected it, and when. */
  account: string | null
  connectedAt: string | null
  /** Why it needs connecting again, or why the list couldn't be read just now. */
  problem: string | null
  /** The list, read from Google just now; null when it couldn't be. */
  accounts: CompanyAccount[] | null
  /** Staff on Crew, not archived, with a company address Google no longer has. */
  noAccount: { id: string; name: string; email: string }[]
  /** How many days without a sign-in an account is flagged after. */
  idleDays: number
}

export const IDLE_DAYS = 60

/** Never signed in reads as Google's start of time. */
const NEVER = Date.UTC(1971, 0, 1)

/** Why an account is worth a look, or null when it looks in use. */
export function accountFlag(a: Pick<CompanyAccount, 'suspended' | 'archived' | 'lastSignIn' | 'created' | 'person'>, now: Date, idleDays = IDLE_DAYS): AccountFlag | null {
  if (a.suspended || a.archived) return null
  if (a.person?.archived) return 'archived'
  const since = now.getTime() - idleDays * 86_400_000
  const last = a.lastSignIn ? Date.parse(a.lastSignIn) : NaN
  const made = a.created ? Date.parse(a.created) : NaN
  const used = Number.isFinite(last) && last > NEVER
  if ((used && last < since) || (!used && Number.isFinite(made) && made < since)) return 'idle'
  if (!a.person) return 'not-on-crew'
  return null
}

/**
 * A staff person's address that signs in from outside the company's
 * Workspace (ADR 0226): a personal Gmail, say, on their page on Crew. With
 * when that account last signed in to the app, if it has.
 */
export interface OutsideSignIn {
  personId: string
  name: string
  email: string
  lastSignIn?: string
}

/** Admin › Connections' list of them: `available` is false while Google sign-in is off. */
export interface OutsideSignInsStatus {
  available: boolean
  /** The company's own domains, whose addresses sign in only through the Workspace. */
  domains: string[]
  people: OutsideSignIn[]
}
