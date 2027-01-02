import { z } from 'zod'
import { lengthFromName, nameWithoutLength } from './cable-colours.ts'

/**
 * A product's own colour (Colly, 7 December 2026; ADR 0247): the same thing
 * held in more than one colour, black drape and white drape, a black and a
 * silver truss, is a product for each colour, as a 5 m and a 10 m XLR are a
 * product for each length (ADR 0202). Each keeps its own counts, items,
 * price and photos, so what's free on a day is right for each colour, and a
 * quote, kit list or pick list says which colour without asking. The colour
 * has its own field, shown after the name everywhere, rather than being
 * typed into the name, so it's spelt one way and can be read.
 *
 * Not the colour a cable's length is marked with (ADR 0106,
 * cable-colours.ts): that's tape on the ends, this is the thing itself.
 */

/** Colours the forms offer to start with, as kit comes; anything else can be typed. */
export const COLOUR_IDEAS = ['Black', 'White', 'Silver', 'Chrome', 'Grey', 'Red', 'Blue', 'Green', 'Yellow', 'Orange', 'Pink', 'Purple', 'Gold', 'Brown', 'Clear'] as const

export const MOST_COLOUR_LETTERS = 30

/** "black" and " BLACK " are "Black"; "matt black" is "Matt black"; blank is none. */
export function tidyColour(s: string | null | undefined): string | null {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.charAt(0).toLocaleUpperCase('en-IE') + (t === t.toLocaleUpperCase('en-IE') && t.length > 3 ? t.slice(1).toLocaleLowerCase('en-IE') : t.slice(1))
}

/** A colour as a product keeps it: tidied, none when blank. */
export const colourText = z
  .string()
  .max(MOST_COLOUR_LETTERS, `A colour can be up to ${MOST_COLOUR_LETTERS} letters.`)
  .nullable()
  .transform((s) => tidyColour(s))

/** The words a name says a colour with, as the live list writes them: "Pipe & Drape Black", "black a type truss", "e 609 Silver". */
const COLOUR_WORD = /(?<![\p{L}\p{N}])(black|white|silver|chrome|grey|gray|red|blue|green|yellow|orange|pink|purple|gold|brown|clear)(?![\p{L}\p{N}])/giu

/**
 * Names in this trade that hold a colour word and aren't that colour (audit of 1 January 2027, finding 27): a maker, a
 * range or what the thing is called. The word stays in the name.
 */
const NAMES_WITH_A_COLOUR = /(?<![\p{L}\p{N}])(clear[\s-]?com|black\s+pearl|black\s+magic|green[\s-]?go|gold\s+mount|yellow\s+jacket|(?:green|blue)\s+screen|black\s+wrap|red\s+head)(?![\p{L}\p{N}])/giu

/** One spelling a colour, so "Grey" and "gray" are one, and "Black" and "black". */
export const colourKey = (c: string | null | undefined) => (c ?? '').trim().toLowerCase().replace(/\bgray\b/g, 'grey')

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c)
/** A word of a name as makers write one: a capital first, letters only after it, as Pearl, Streak or ROE. */
const isNameWord = (w: string | undefined) => !!w && /^\p{Lu}\p{L}+$/u.test(w)

/**
 * The colour a name says, with where: the first colour word in it that is a colour. A word joined to the next or the last
 * by a hyphen is part of a longer name ("Clear-Com", "Infra-Red"), and so is one inside a name the trade knows ("ROE
 * Black Pearl", "Gold Mount"): neither is a colour. `named` says the word sits between capitalised name words, as in
 * "Martin Blue Whale": it may be the thing's name, so a tidy doesn't pick it to start with.
 */
export function colourIn(name: string): { colour: string; start: number; end: number; bracketed: boolean; named: boolean } | null {
  const known = [...name.matchAll(NAMES_WITH_A_COLOUR)].map((k) => [k.index, k.index + k[0].length] as const)
  for (const m of name.matchAll(COLOUR_WORD)) {
    const start = m.index
    const end = start + m[0].length
    if (known.some(([from, to]) => start >= from && end <= to)) continue
    if ((name[end] === '-' && isWordChar(name[end + 1])) || (name[start - 1] === '-' && isWordChar(name[start - 2]))) continue
    const before = name.slice(0, start)
    const bracketed = (before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0)
    const last = /(\S+) $/.exec(before)?.[1]
    const next = /^ (\S+)/.exec(name.slice(end))?.[1]
    const named = /^\p{Lu}/u.test(m[0]) && isNameWord(last) && isNameWord(next)
    return { colour: tidyColour(m[0].toLowerCase() === 'gray' ? 'grey' : m[0].toLowerCase())!, start, end, bracketed, named }
  }
  return null
}

/** The colour a name says, or null. */
export const colourFromName = (name: string) => colourIn(name)?.colour ?? null

/**
 * A name with its colour word taken out, for the colour to live in its own
 * field: "Pipe & Drape Black" is "Pipe & Drape", "black a type truss" is
 * "a type truss". Only `colour` is taken out when given; a name that's only
 * a colour stays as it is.
 */
export function nameWithoutColour(name: string, colour?: string | null): string {
  const at = colourIn(name)
  if (!at || (colour != null && colourKey(at.colour) !== colourKey(colour))) return name.trim()
  const left = (name.slice(0, at.start) + ' ' + name.slice(at.end))
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+([,;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([-–—/|·,])(\s*[-–—/|·,])+/g, '$1')
    .replace(/^[\s\-–—,;:/|·]+|[\s\-–—,;:/|·]+$/g, '')
  return left || name.trim()
}

/** Whether a name already says this colour, so it isn't said twice: "Pipe & Drape Black" in Black. */
export const nameSaysColour = (name: string, colour: string) => {
  const k = colourKey(colour)
  if (!k) return true
  const words = name.toLowerCase().replace(/\bgray\b/g, 'grey')
  const at = words.indexOf(k)
  if (at < 0) return false
  const before = words.charAt(at - 1)
  const after = words.charAt(at + k.length)
  return !/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)
}

type Coloured = { id: string; name: string; colour?: string | null; category?: string }

/** A product whose name holds a colour, and what tidying it would make it (ADR 0247). */
export interface ColourTidy {
  id: string
  name: string
  /** The name without the colour. */
  to: string
  colour: string
  /** Its own Colour already says something else: left for a person to sort out. */
  differs: boolean
  /** The colour word is in brackets, as in "DI box (blue rubber housing)": more likely a description, so not picked to start with. */
  bracketed: boolean
  /** The colour word sits between capitalised name words, as in "Martin Blue Whale": it may be the thing's name, so not picked to start with. */
  named: boolean
}

/**
 * Every product with a colour in its name, for the one-off tidy (ADR 0247):
 * what its name and colour would be with the colour taken out. Nothing is
 * changed here; a person picks which to change. Two products can't then
 * clash, as the name and colour together say what the name said before.
 */
export function colourTidies(models: readonly Coloured[]): ColourTidy[] {
  const out: ColourTidy[] = []
  for (const m of models) {
    const at = colourIn(m.name)
    if (!at) continue
    const to = nameWithoutColour(m.name)
    if (to === m.name.trim()) continue
    out.push({ id: m.id, name: m.name, to, colour: at.colour, differs: !!m.colour && colourKey(m.colour) !== colourKey(at.colour), bracketed: at.bracketed, named: at.named })
  }
  return out
}

/** Colours to offer in the Colour field: those in use first, then the usual ones. */
export function coloursToOffer(models: readonly { colour?: string | null }[]): string[] {
  const used = [...new Set(models.map((m) => tidyColour(m.colour)).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'en-IE'))
  return [...used, ...COLOUR_IDEAS.filter((c) => !used.some((u) => colourKey(u) === colourKey(c)))]
}

type Kin = { id: string; name: string; lengthM?: number | null; colour?: string | null; mistake?: boolean }

/** A product's name with neither its length nor its colour, as two colours of one thing share it. */
const plainName = (m: Kin) => {
  const colour = m.colour || colourFromName(m.name)
  return nameWithoutColour(nameWithoutLength(m.name), colour).toLowerCase()
}

/**
 * The same thing in its other colours (ADR 0247): the products of this name and length in another colour, or with none,
 * so a product page can say "Also in White". Each colour once, by name.
 */
export function otherColours<M extends Kin>(m: Kin, models: readonly M[]): M[] {
  const name = plainName(m)
  const length = m.lengthM ?? lengthFromName(m.name)
  const colour = colourKey(m.colour || colourFromName(m.name))
  return models
    .filter((x) => x.id !== m.id && !x.mistake && plainName(x) === name && (x.lengthM ?? lengthFromName(x.name)) === length && colourKey(x.colour || colourFromName(x.name)) !== colour)
    .sort((a, b) => (a.colour || colourFromName(a.name) || '').localeCompare(b.colour || colourFromName(b.name) || '', 'en-IE'))
}
