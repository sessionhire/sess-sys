/**
 * What's typed in a form and not saved yet, kept on the device (audit of 1 January 2027, finding 24; ADR 0380). A job's
 * details, a person's, a product's, a new job and a quote's email lived only in the open form: Back, a press on the bar
 * at the foot, or the phone loading the page again closed the form and the words were gone, with nothing asked. The
 * quote's draft already kept its typing; now these do, for a day, on the device they were typed on and for the person
 * who typed them. The rules of that are here, apart from where a device keeps it (web/src/typed.ts).
 */

/** How long typing is kept: a day. Long enough for a shift, short enough that a form doesn't open on last week's slip. */
export const TYPING_KEPT_MS = 24 * 60 * 60 * 1000

/** How many forms' typing a device keeps at once: the latest, so it never fills the storage. */
export const TYPING_KEPT_FORMS = 30

export interface KeptTyping {
  /** Whose it is: the person signed in as it was typed, or nothing where nobody signs in. */
  who: string
  /** When it was last typed in. */
  at: number
  typed: unknown
}

export type KeptTypings = Readonly<Record<string, KeptTyping>>

const isKept = (k: unknown): k is KeptTyping =>
  !!k && typeof k === 'object' && typeof (k as KeptTyping).who === 'string' && typeof (k as KeptTyping).at === 'number' && 'typed' in k

/** What a device holds, read from its text: anything that isn't kept typing is nothing kept. */
export function keptTypingsOf(text: string | null | undefined): KeptTypings {
  if (!text) return {}
  try {
    const all = JSON.parse(text) as unknown
    if (!all || typeof all !== 'object' || Array.isArray(all)) return {}
    return Object.fromEntries(Object.entries(all).filter(([, k]) => isKept(k))) as KeptTypings
  } catch {
    return {}
  }
}

const stillKept = (k: KeptTyping, who: string, now: number) => k.who === who && now - k.at < TYPING_KEPT_MS && k.at <= now + 60_000

/** What's kept for a form, when it is this person's and not a day old. */
export function keptTyping(all: KeptTypings, form: string, who: string, now: number): KeptTyping | undefined {
  const k = all[form]
  return k && stillKept(k, who, now) ? k : undefined
}

/**
 * What the device holds once this is typed in a form, or once the form has nothing unsaved (`typed` left out): anyone
 * else's and anything a day old goes as it's written, and only the latest forms are kept.
 */
export function withKeptTyping(all: KeptTypings, form: string, typed: unknown, who: string, now: number): KeptTypings {
  const rest = Object.entries(all).filter(([f, k]) => f !== form && stillKept(k, who, now))
  const next: [string, KeptTyping][] = typed === undefined ? rest : [...rest, [form, { who, at: now, typed }]]
  next.sort(([, a], [, b]) => a.at - b.at)
  return Object.fromEntries(next.slice(-TYPING_KEPT_FORMS))
}
