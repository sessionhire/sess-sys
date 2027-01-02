import { checkedOf } from './checked.ts'
import type { CommandName } from './commands.ts'
import { dayLabel } from './crew-days.ts'
import { namesInWords } from './reach.ts'

/** Telling two people's changes to one record apart, on the device and on the server alike (ADR 0304). What each command sets is in checked.ts. */

type Data = Record<string, unknown>

/**
 * Whether two values are the same as anyone reads them: whatever order a record's keys came back in, and with nothing
 * said the same however it's kept (missing, null, empty text, an empty list, a contact with no name or number). A space
 * left at the end of a box isn't a change to it.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b)
}
function canonical(v: unknown): string {
  // Empty text too: the office's VAT number sent as "" is kept as none.
  if (v === undefined || v === null) return 'null'
  if (typeof v === 'string') return v.trim() === '' ? 'null' : JSON.stringify(v.trim())
  if (Array.isArray(v)) return v.length === 0 ? 'null' : `[${v.map(canonical).join(',')}]`
  if (typeof v === 'object') {
    const said = Object.keys(v)
      .sort()
      .map((k) => [k, canonical((v as Data)[k])] as const)
      .filter(([, x]) => x !== 'null')
    return said.length === 0 ? 'null' : `{${said.map(([k, x]) => `${JSON.stringify(k)}:${x}`).join(',')}}`
  }
  return JSON.stringify(v)
}

/** What someone has put in one of a form's boxes. */
export interface Touch<V> {
  /** What the box says now. */
  readonly typed: V
  /** What it said before they touched it, which is what the record said then. */
  readonly was: V
  /** What they've been told somebody else has changed it to since, so saving again goes ahead. */
  readonly told?: { readonly to: V }
}

/** A form's boxes that someone has typed in or picked from. One left alone isn't here: it says what the record says. */
export type Touches<F> = { readonly [K in keyof F]?: Touch<F[K]> }

type Box<F> = keyof F & string
const boxesIn = <F>(f: F) => Object.keys(f as object) as Box<F>[]

/** The same to the letter, a space at the end included: someone part way through a word has changed the box. */
const toTheLetter = (a: unknown, b: unknown) => Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b))

/** What a form shows: the record as the device has it now, with whatever has been typed over it. */
export function boxesOf<F extends object>(record: F, touches: Touches<F>): F {
  const out = { ...record }
  for (const k of boxesIn(touches as F)) out[k] = touches[k]!.typed
  return out
}

/** The touches once the form says `next`: a box that says what the record does is left alone again, and follows it. */
export function touch<F extends object>(record: F, touches: Touches<F>, next: F): Touches<F> {
  const shown = boxesOf(record, touches)
  const out: { [K in keyof F]?: Touch<F[K]> } = { ...touches }
  for (const k of boxesIn(next)) {
    if (toTheLetter(next[k], shown[k])) continue
    if (toTheLetter(next[k], record[k])) delete out[k]
    else out[k] = { ...(touches[k] ?? { was: record[k] }), typed: next[k] }
  }
  return out
}

/**
 * Typing kept from before (ADR 0380) as a form opens on it again: a box that now says what the record does follows the
 * record again, and one the form no longer has is dropped. The rest keep what the record said as the typing began, so a
 * change made by somebody else meanwhile is still said before it's written over.
 */
export function stillTyped<F extends object>(record: F, touches: Touches<F>): Touches<F> {
  const out: { [K in keyof F]?: Touch<F[K]> } = {}
  for (const k of boxesIn(touches as F)) {
    const t = touches[k]
    if (t && typeof t === 'object' && 'typed' in t && k in record && !toTheLetter(t.typed, record[k])) out[k] = t
  }
  return out
}

/**
 * The boxes somebody else has changed since the person began on them, to something other than what they've put there. One
 * they've been told of isn't here again, unless it's been changed since then too.
 */
export function clashesIn<F extends object>(touches: Touches<F>, record: F): Box<F>[] {
  return boxesIn(touches as F).filter((k) => {
    const { typed, was, told } = touches[k]!
    return !sameValue(record[k], told ? told.to : was) && !sameValue(record[k], typed)
  })
}

/** The touches once the person has been told what those boxes were changed to. */
export function nowTold<F extends object>(touches: Touches<F>, clash: readonly Box<F>[], record: F): Touches<F> {
  const out: { [K in keyof F]?: Touch<F[K]> } = { ...touches }
  for (const k of clash) if (out[k]) out[k] = { ...out[k]!, told: { to: record[k] } }
  return out
}

/**
 * Boxes people type words into that would hurt to lose, by what a form calls them: a change turned down after a sync
 * gives these back to copy (web/src/problems.tsx).
 */
export const TYPED: Record<string, string> = {
  name: 'Name',
  title: 'Title',
  knownAs: 'Goes by',
  role: 'Role',
  address: 'Address',
  homeAddress: 'Home address',
  registeredAddress: 'Registered office',
  notes: 'Notes',
  officeNotes: 'Office notes',
  setupNotes: 'Setting it up',
  details: 'Details for crew',
  note: 'Note',
  repair: 'Repair notes',
  hires: 'What we hire from them',
  dietary: 'Dietary needs',
  wrong: 'What went wrong',
  unused: "What wasn't used",
  venue: 'Venue',
  answer: 'Answer',
  caption: 'Caption',
  terms: 'Terms',
  bank: 'Bank details',
  link: 'Link',
  reason: 'Reason',
  design: 'The design it is from',
}
/** Typed too, in a word or two: quick to type again, so a form says them back and a change turned down doesn't list them. */
const SHORT = [
  'firstName', 'lastName', 'email', 'phone', 'category', 'supplier', 'supplierRef', 'serial', 'oldNumber', 'code', 'registration', 'website', 'manualLink', 'department',
  'colour', 'vatNumber', 'croNumber', 'tradingName', 'legalName', 'directors', 'label', 'group', 'project', 'phase', 'ref', 'forName', 'supply', 'source',
  // Found by its name as it's typed, or added.
  'client',
  // Which frame a hang is on, as its rigging plot has it.
  'frame',
] as const
const TYPED_IN: ReadonlySet<string> = new Set([...Object.keys(TYPED), ...SHORT])
/** Whether a box is one people type words into, rather than pick from. */
export const isTyped = (field: string) => TYPED_IN.has(field)

/** What was typed into a change, each piece under its name, to give back when the change is turned down. */
export function typedInto(name: string, args: Record<string, unknown>): { label: string; text: string }[] {
  // A person's role is picked from a list, so there is nothing to copy (audit, 5 November 2026, finding 11).
  if (name === 'person.role') return []
  const words = checkedOf(name)?.fields
  return Object.entries(TYPED).flatMap(([k, label]) => {
    const said = args[k]
    if (typeof said !== 'string' || !said.trim()) return []
    const own = words?.[k]
    return [{ label: own ? `${own[0]!.toUpperCase()}${own.slice(1)}` : label, text: said }]
  })
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
/** As a box for a number or an amount has it. */
const NUMBER = /^\d[\d,]*(\.\d+)?$/
/** As much of someone else's words as a line can hold, on one line of its own. */
const MOST_ALONE = 160
const MOST_OF_MORE = 60
const quoted = (s: string, most: number) => {
  const one = s.trim().replace(/\s+/g, ' ')
  return `“${one.length > most ? `${one.slice(0, most).trimEnd()}…` : one}”`
}

/** What a box holds, as it's said: a day or an amount as the app writes them, words in quotes. One picked from a list, or an id, isn't words anyone typed (`most` 0). */
function inTheBox(v: string, field: string, most: number): string | undefined {
  if (DAY.test(v)) return dayLabel(v)
  if (TIME.test(v)) return v
  if (NUMBER.test(v)) return /cents/i.test(field) ? `€${v}` : /pct$/i.test(field) ? `${v}%` : v
  return most ? quoted(v, most) : undefined
}

/** How a form's boxes are called, for one that isn't named as its command names it, and how one's value is said where only the form can: a client by its id, a status. */
export interface InWords<F> {
  /** The command's own name for a box that has another here, `{ client: 'clientId' }`, or what to call one it hasn't: `{ price: 'price to the client' }`. */
  as?: { readonly [K in keyof F]?: string }
  /** What a box's value is called. Nothing for one better left unsaid. */
  says?: { readonly [K in keyof F]?: (value: F[K]) => string | undefined }
}

/**
 * What a form says when somebody else has changed a box the person has typed in: what they changed it to, and that pressing
 * Save again puts the person's own there instead. Nothing typed is lost either way.
 */
export function clashLine<F extends object>(name: CommandName, clash: readonly Box<F>[], record: F, { as = {}, says = {} }: InWords<F> = {}): string {
  const words = checkedOf(name)?.fields ?? {}
  const most = clash.length > 1 ? MOST_OF_MORE : MOST_ALONE
  const parts = clash.map((k) => {
    const field = as[k] ?? k
    const the = `the ${words[field] ?? as[k] ?? 'details'}`
    const v = record[k]
    if (sameValue(v, undefined)) return { verb: 'cleared', what: the }
    const to = says[k] ? says[k]!(v) : typeof v === 'string' ? inTheBox(v, field, isTyped(field) || isTyped(k) ? most : 0) : undefined
    return { verb: 'changed', what: to ? `${the} to ${to}` : the }
  })
  const said = (verb: string) => parts.filter((p) => p.verb === verb).map((p) => p.what)
  const did = [said('changed').length ? `changed ${namesInWords(said('changed'))}` : '', said('cleared').length ? `cleared ${namesInWords(said('cleared'))}` : ''].filter(Boolean).join(' and ')
  return `Someone ${did} while you had this open. What you typed is still here: save again to use yours instead.`
}
