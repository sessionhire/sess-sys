import type { Model, PanelFacts } from './stock.ts'

/**
 * LED panels in the stock list (ADR 0207). A product is a panel once it has a panel's size (stock.ts, `panel`), which
 * the screen builder on a quote asks for once. Until then a panel can only be guessed at from its name, so that the
 * builder can offer the likely ones first with "size not given yet" rather than a search of the whole list.
 *
 * The receiving card inside a panel is here too (ADR 0210): the cards a panel is asked for, and which of them
 * NovaStar's MX range drives. The builder and the panel's product page both pick from that list, and the history reads
 * a card back from it.
 *
 * The screen's own sums (how many panels, what hangs or stands it, which processors drive it) are in led-screen.ts,
 * which only the builder loads.
 */

type Named = Pick<Model, 'name' | 'department' | 'category'> & { aliases?: readonly string[]; panel?: PanelFacts | null }

/** "LED panel", "led 1m x 0.5m led panel", "LED wall tile", "video wall". */
const PANEL_WORDS = /\bled\b[^,;]*\b(panels?|walls?|screens?|tiles?|cabinets?)\b|\b(panels?|tiles?|cabinets?)\b[^,;]*\bled\b|\bvideo ?walls?\b/i
/** The makers whose panels are hired out, for a name that's only the maker and the series: "Absen NT 3.9". */
const PANEL_MAKERS = /\b(absen|gloshine|roe|unilumin|infiled|leyard|desay|aoto|digiled|esdlumen|yes ?tech|lightlink|glux|liantronics|dicolor|vanguard|pixelflex)\b/i
/** A pixel pitch as panels are named by it: "3.9", "P2.6", "4.81". Not a length, a weight or a screen size in inches. */
const PITCH = /(?:^|[^\d.,])p?\s?\d{1,2}[.,]\d{1,2}(?![\d.,])(?!\s*(?:m|mm|cm|kg|k|w|kw|a|v|inch|in)\b)/i
/** What goes with panels and isn't one: the bar they hang from, what drives them, what carries them. */
const NOT_A_PANEL =
  /\b(fly ?bars?|bars?|bumpers?|processors?|controllers?|control|scalers?|switchers?|mixers?|cases?|doll(?:y|ies)|cables?|looms?|leads?|distros?|tvs?|televisions?|monitors?|projectors?|brackets?|stands?|truss|motors?|frames?|spares?|psu|receiving cards?|sending (?:cards?|box(?:es)?))\b/i

/**
 * Whether a product reads like an LED panel that hasn't been given its size yet: video kit named as a panel, or by a
 * panel maker with a pixel pitch. A guess, used only to put likely panels first in the builder's list; anything it
 * misses is still found there under Another product.
 */
export function looksLikePanel(m: Named): boolean {
  if (m.department !== 'video') return false
  const said = [m.name, ...(m.aliases ?? [])].join(', ')
  if (NOT_A_PANEL.test(m.name)) return false
  return PANEL_WORDS.test(said) || PANEL_WORDS.test(m.category) || (PANEL_MAKERS.test(said) && PITCH.test(said))
}

const n = (x: number) => x.toLocaleString('en-IE')

/** A panel's size as it's read back: "500 × 500 mm", and "128 × 128 pixels" where they're given. */
export function panelWords(p: PanelFacts): string {
  const size = `${n(p.widthMm)} × ${n(p.heightMm)} mm`
  return p.pixelsW && p.pixelsH ? `${size}, ${n(p.pixelsW)} × ${n(p.pixelsH)} pixels` : size
}

/** The pixel pitch a panel's size and pixels come to, in mm to one decimal place, as panels are called by it: 3.9. */
export function panelPitch(p: PanelFacts): number | null {
  if (!p.pixelsW) return null
  return Math.round((p.widthMm / p.pixelsW) * 10) / 10
}

// The receiving card inside a panel (ADR 0210).

/** Whose receiving card a panel has, and so whose processors drive it: a processor only talks to its own maker's card. */
export const CARD_MAKES = ['NovaStar', 'Brompton', 'Colorlight', 'Linsn', 'Megapixel'] as const
export type CardMake = (typeof CARD_MAKES)[number]

export interface ReceivingCard {
  /** As it's kept on the panel's product: its maker's name for it ("A5s Plus"), or the make where that is all that's known. */
  name: string
  /** Its maker. Null for a make that isn't one of these. */
  make: CardMake | null
  /** One of NovaStar's: whether its MX and KU processors, the range it calls COEX, drive it. Left out where that isn't known. */
  coex?: boolean
  /** The card of its own family that those processors do drive: the A5s Plus for an A5s. */
  plus?: string
  /**
   * One of NovaStar's that takes 10-bit colour from those processors in 32 bits a pixel, where its other cards take 48
   * (ADR 0213): a data line to it then carries half as many pixels again.
   */
  deep?: true
  /** How it's offered in the list, where its name alone wouldn't say: "Another NovaStar card". */
  label?: string
}

/**
 * The receiving cards a panel is asked for, by maker. NovaStar's are named one by one, since which of its processors drives
 * a panel turns on the card: its MX and KU range drives the A5s Plus, A7s Plus, the A8s and its series, the A10s Plus-N, the
 * A10s Pro and the B6s (its wiki, coex.wiki, and the MX40 Pro's own sheet, V1.5.1 of April 2026, table 4-2), and not the
 * older MRV and DH cards, nor an Armor card that isn't on that list. Its VX, NovaPro and MCTRL processors drive every
 * NovaStar card. Another maker's cards are told by the make alone, which is all that decides it. The wiki's loading
 * tables name the A10s Pro, and the MX40 Pro's page the A8s Pro with it, as the cards that carry 10-bit colour lighter.
 */
export const RECEIVING_CARDS: readonly ReceivingCard[] = [
  { name: 'A4s', make: 'NovaStar', coex: false },
  { name: 'A5s', make: 'NovaStar', coex: false, plus: 'A5s Plus' },
  { name: 'A5s Plus', make: 'NovaStar', coex: true },
  { name: 'A7s', make: 'NovaStar', coex: false, plus: 'A7s Plus' },
  { name: 'A7s Plus', make: 'NovaStar', coex: true },
  { name: 'A8s', make: 'NovaStar', coex: true },
  { name: 'A8s-N', make: 'NovaStar', coex: true },
  { name: 'A8s Pro', make: 'NovaStar', coex: true, deep: true },
  { name: 'A9s', make: 'NovaStar', coex: false },
  { name: 'A10s Plus', make: 'NovaStar', coex: false, plus: 'A10s Plus-N' },
  { name: 'A10s Plus-N', make: 'NovaStar', coex: true },
  { name: 'A10s Pro', make: 'NovaStar', coex: true, deep: true },
  { name: 'B6s', make: 'NovaStar', coex: true },
  { name: 'MRV or DH', make: 'NovaStar', coex: false, label: 'MRV or DH series' },
  { name: 'NovaStar', make: 'NovaStar', label: 'Another NovaStar card' },
  { name: 'Brompton', make: 'Brompton' },
  { name: 'Colorlight', make: 'Colorlight' },
  { name: 'Linsn', make: 'Linsn' },
  { name: 'Megapixel', make: 'Megapixel' },
  { name: 'Another make', make: null },
]

/** The cards NovaStar's MX and KU processors drive, as they're said in a sentence: the three A8s cards as one. */
export const COEX_CARDS_SAID = 'the A5s Plus, the A7s Plus, any A8s, the A10s Plus-N, the A10s Pro and the B6s'

/** A card's name as it's matched: its letters and digits only, so "a5s plus" and "A5s-Plus" are one card. */
const cardKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The card a panel's product names, where it's one known here: null for none given, and for a name this version doesn't know. */
export function cardOf(name: string | null | undefined): ReceivingCard | null {
  const key = name ? cardKey(name) : ''
  return key ? (RECEIVING_CARDS.find((c) => cardKey(c.name) === key) ?? null) : null
}

/** A panel's receiving card as it's read back: "A5s Plus receiving card", "Brompton receiving card". */
export function cardWords(name: string): string {
  const card = cardOf(name)
  return card && card.make === null ? 'receiving card of another make' : `${card?.name ?? name.trim()} receiving card`
}
