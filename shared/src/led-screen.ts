import { lengthFromName, nameWithLength, nameWithoutLength } from './cable-colours.ts'
import { cardOf, cardWords, COEX_CARDS_SAID, looksLikePanel, type CardMake, type ReceivingCard } from './led-panel.ts'
import { CABLED_FROM, MOST_SCREEN_COLS, MOST_SCREEN_ROWS, SCREEN_BITS, SCREEN_HZ, USUAL_SCREEN_BITS, USUAL_SCREEN_HZ, type CabledFrom, type ScreenBits, type ScreenHz, type ScreenStands } from './quotes.ts'
import type { Model, PanelFacts } from './stock.ts'
import LedWall from './vendor/ledwall.js'

/**
 * The LED screen builder's sums (ADR 0207): from a panel, a size and whether the screen is hung or ground stacked,
 * the kit from the stock list that makes it, each part with the reason for its count.
 *
 * What it knows came from two of the company's own tools. The pixel map project gave the screen's totals, the
 * power circuits, how many processors and where the hang points go. The tipping point project gave how many truss
 * uprights a ground-stacked screen stands against and the wind it holds to: its solver is used as it is
 * (vendor/ledwall.js). And both gave the rules for saying it: the answer before the working, a blank is never read
 * as zero, and every count names the limit that decides it.
 *
 * The data lines are counted as a screen is cabled (ADR 0208): each a tidy block of whole panels, no more than a port
 * carries, with a data cable for every line or, by one tick, fibre converters and a fibre in their place. A backup on
 * every line (ADR 0209) is one more tick: a second port for each, and as much again of what carries them to the screen.
 * A processor is offered only where it drives the receiving card inside the panel (ADR 0210): one of the card's own make,
 * and of NovaStar's MX and KU range only for the cards that range drives. All of it is counted for 60 Hz in 8-bit colour
 * unless the screen is asked for at another frame rate or colour depth (ADR 0213): then each processor is taken as its
 * maker says it stands at that, or left out where it doesn't take it.
 *
 * It's a first pass to quote from, and says so: it is not a structural check.
 *
 * The crew's wiring plan (ADR 0212) is laid out here too, by the same figures: which panels each data line takes and the
 * port it leaves by, and which each power circuit feeds.
 *
 * Only the builder and the wiring plan read this file, by its own door (`@sh/shared/led-screen`): the server, which takes
 * the rest of the shared code whole, loads the solver only when somebody opens a wiring plan.
 */

/** A product as the builder reads it. */
export type ScreenProduct = Pick<Model, 'id' | 'name' | 'department' | 'category' | 'weightKg' | 'powerW' | 'lengthM' | 'dryHire'> & {
  aliases?: readonly string[]
  panel?: PanelFacts | null
  mistake?: boolean
  isCase?: boolean
}

/** No motor is asked to carry more than this much of its rating: a wall's weight is never shared evenly along a truss. */
export const MOTOR_SHARE = 0.75
/** Hang points and uprights are never further apart than this, in metres. */
export const MOST_SPACING_M = 3
/** The most wall an upright is asked to carry, in kilos. */
export const MOST_UPRIGHT_KG = 500
/** What a metre of 290 mm box truss weighs where its product doesn't say, in kilos. */
export const USUAL_TRUSS_KG_PER_M = 6.5
/** A base plate's size where its name doesn't say, in metres: the small end of what's usual, so nothing is flattered. */
export const USUAL_PLATE_M = 0.6
/** What a 16 A circuit is loaded to: four fifths of it, at 230 V. */
export const CIRCUIT_W = 230 * 16 * 0.8
/** What one Gigabit port carries at 60 Hz, 8 bit, in pixels: the planning figure NovaStar's older sheets size a processor by. */
export const PORT_PIXELS = 650_000
/** The same by the maker's own sum, which its COEX range (MX, KU) is held to: pixels × 24 bits × 60 Hz, under 95% of a gigabit. */
export const COEX_PORT_PIXELS = 659_722
/** The narrowest a panel is counted on a COEX line, in pixels: one narrower takes as much of the line as if it were this wide. */
export const COEX_THIN_PIXELS = 128
/** That sum's other side: the bits a second a COEX line is held to, 95% of a gigabit. */
const COEX_LINE_BITS = 950_000_000
/** What NovaStar's own tables take a COEX port to carry at 60 Hz: in 8-bit colour, in 10-bit on a card that takes it in 32 bits a pixel, and deeper than that. */
const COEX_NOMINAL = { plain: 650_000, light: 480_000, deep: 325_000 } as const
/** A Tessera port by Brompton's own sum: this many, over the frame rate times the bits a colour. */
const TESSERA_LINE_BITS = 252_000_000
/**
 * What a line of NovaStar's older ranges carries in colour deeper than 8-bit, of the 650,000 it carries in 8-bit: its
 * NovaPro UHD Jr's sheet gives it for 10-bit and 12-bit alike. The share is the rule of thumb for a processor whose own
 * sheet doesn't say.
 */
export const DEEP_PORT_PIXELS = 320_000
/** The longest data cable sent from a processor to a screen, in metres: as far as CAT5e carries a line. */
export const MOST_DATA_CABLE_M = 100
/** The data lines one fibre converter carries: ten on NovaStar's CVT10 Pro, the one whose sheet was read. */
export const CONVERTER_LINES = 10
/** The overturning safety factor a ground-stacked screen is held to. */
export const SAFETY = 1.5

const TRUSS_FACE_M = 0.29
const WALL_DEPTH_M = 0.1
const num = (x: number, places = 0) => x.toLocaleString('en-IE', { maximumFractionDigits: places })
/** Metres as they're said: "5 m", "4.5 m", "2.88 m". */
export const metresWords = (m: number) => `${num(m, 2)} m`
const kg = (x: number) => `${num(Math.round(x))} kg`
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
const listed = (words: readonly string[]) => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
const said = (m: ScreenProduct) => [m.name, ...(m.aliases ?? [])].join(', ')
const live = (models: readonly ScreenProduct[]) => models.filter((m) => !m.mistake && !m.isCase)
const lengthOf = (m: ScreenProduct) => m.lengthM ?? lengthFromName(m.name)

// The panel, and the screen it makes.

export interface PanelChoice {
  model: ScreenProduct
  /** It has its size, so a screen can be worked out from it at once. */
  sized: boolean
  /** Ours rather than hired in. */
  ours: boolean
}

/**
 * The panels to offer, the ones we hold first: products with a panel's size, and those that read like panels and
 * haven't been given one yet. Ours before hired in, sized before not, then by name.
 */
export function panelChoices(models: readonly ScreenProduct[]): PanelChoice[] {
  return live(models)
    .filter((m) => m.panel || looksLikePanel(m))
    .map((m) => ({ model: m, sized: !!m.panel, ours: !m.dryHire }))
    .sort((a, b) => Number(b.ours) - Number(a.ours) || Number(b.sized) - Number(a.sized) || a.model.name.localeCompare(b.model.name))
}

/** The whole panels nearest a size asked for, at least one each way: a screen is only ever built in whole panels. */
export function gridFor(panel: Pick<PanelFacts, 'widthMm' | 'heightMm'>, widthM: number, heightM: number): { cols: number; rows: number } {
  const whole = (m: number, mm: number, most: number) => Math.min(most, Math.max(1, Math.round((m * 1000) / mm)))
  return { cols: whole(widthM, panel.widthMm, MOST_SCREEN_COLS), rows: whole(heightM, panel.heightMm, MOST_SCREEN_ROWS) }
}

export interface ScreenFacts {
  cols: number
  rows: number
  /** Panels in one screen. */
  panels: number
  widthM: number
  heightM: number
  /** "16:9", or "1.67:1" where it isn't a tidy one. */
  ratio: string
  /** Null where the panel's pixels aren't given. */
  pixelsW: number | null
  pixelsH: number | null
  /** One screen's panels in kilos; null where the panel's weight isn't on its product. Never read as nothing. */
  weightKg: number | null
  /** What one screen draws at most, in watts; null where the panel's power isn't on its product. */
  powerW: number | null
  /** The 16 A circuits one screen takes, each loaded to four fifths; null without the power. */
  circuits: number | null
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

export function screenFacts(panel: PanelFacts, weightKg: number | null, powerW: number | null, cols: number, rows: number): ScreenFacts {
  const panels = cols * rows
  const w = cols * panel.widthMm
  const h = rows * panel.heightMm
  const g = gcd(w, h)
  const perCircuit = powerW ? Math.max(1, Math.floor(CIRCUIT_W / powerW)) : null
  return {
    cols,
    rows,
    panels,
    widthM: w / 1000,
    heightM: h / 1000,
    ratio: w / g <= 40 && h / g <= 40 ? `${w / g}:${h / g}` : `${(w / h).toFixed(2)}:1`,
    pixelsW: panel.pixelsW ? cols * panel.pixelsW : null,
    pixelsH: panel.pixelsH ? rows * panel.pixelsH : null,
    weightKg: weightKg ? Math.round(panels * weightKg * 10) / 10 : null,
    powerW: powerW ? panels * powerW : null,
    circuits: perCircuit ? Math.ceil(panels / perCircuit) : null,
  }
}

/** What the screen is called on the quote: "LED screen 5 × 3 m, hung". */
export function screenWhat(f: Pick<ScreenFacts, 'widthM' | 'heightM'>, stands: ScreenStands): string {
  return `LED screen ${num(f.widthM, 2)} × ${num(f.heightM, 2)} m, ${stands === 'hung' ? 'hung' : 'ground stacked'}`
}

/**
 * What's printed under it: "10 panels wide by 6 high · 1,280 × 768 pixels", "each" for more than one, that its data lines
 * have a backup where they do, and its frame rate and colour depth where either isn't the usual one.
 */
export function screenIncludes(f: ScreenFacts, count: number, backup = false, show: ScreenShow = USUAL_SHOW): string {
  const grid = `${count > 1 ? 'Each ' : ''}${plural(f.cols, 'panel')} wide by ${num(f.rows)} high`
  const shown = showSaid(show)
  return [grid, ...(f.pixelsW && f.pixelsH ? [`${num(f.pixelsW)} × ${num(f.pixelsH)} pixels`] : []), ...(backup ? ['a backup on every data line'] : []), ...(shown ? [shown] : [])].join(' · ')
}

/** What a screen's processor sends (ADR 0213): so many pictures a second, each colour in so many bits. */
export interface ScreenShow {
  hz: ScreenHz
  bits: ScreenBits
}
/** What every maker sizes a processor by, and what a screen is counted for unless it's asked for otherwise. */
export const USUAL_SHOW: ScreenShow = { hz: USUAL_SCREEN_HZ, bits: USUAL_SCREEN_BITS }
export const usualShow = (s: ScreenShow) => s.hz === USUAL_SCREEN_HZ && s.bits === USUAL_SCREEN_BITS
/** As a screen's line keeps it: each only where it isn't the usual one, so a screen kept before there was a choice reads the same. */
export const showKept = (s: ScreenShow): { hz?: ScreenHz; bits?: ScreenBits } => ({ ...(s.hz !== USUAL_SCREEN_HZ ? { hz: s.hz } : {}), ...(s.bits !== USUAL_SCREEN_BITS ? { bits: s.bits } : {}) })
/** And as it's read back from one: the usual for whatever isn't kept, or isn't one a screen is counted for. */
export const showOf = (kept: { hz?: number | undefined; bits?: number | undefined } | null | undefined): ScreenShow => ({
  hz: SCREEN_HZ.find((x) => x === kept?.hz) ?? USUAL_SCREEN_HZ,
  bits: SCREEN_BITS.find((x) => x === kept?.bits) ?? USUAL_SCREEN_BITS,
})
/** In full, for whoever counts or cables by it: "50 Hz in 10-bit colour". */
export const showWords = (s: ScreenShow) => `${s.hz} Hz in ${s.bits}-bit colour`
/** Only what isn't usual about it, for the quote: "50 Hz", "10-bit colour", "120 Hz, 12-bit colour". Nothing for the usual. */
export const showSaid = (s: ScreenShow) => [...(s.hz !== USUAL_SCREEN_HZ ? [`${s.hz} Hz`] : []), ...(s.bits !== USUAL_SCREEN_BITS ? [`${s.bits}-bit colour`] : [])].join(', ')

// The kit that goes with panels, found in the stock list by what it's called.

const BAR = /\b(fly(?:ing)? ?bars?|hanging (?:bars?|beams?)|rigging bars?|header bars?|bumpers?)\b/i
const TRUSS = /\btruss(?:ing)?\b/i
/** Truss that isn't a straight length, and things with truss in their name that aren't truss. */
const NOT_STRAIGHT = /\b(circles?|circular|curved?|corners?|blocks?|box(?:es)?|bases?|plates?|hinges?|clamps?|couplers?|pins?|doll(?:y|ies)|carts?|adapt[eo]rs?|sleeves?|towers?|rings?|arcs?|angles?|junctions?|tees?|cross(?:es)?|covers?|cases?|bags?|motors?)\b/i
const MOTOR = /\b(motors?|hoists?)\b/i
const CONTROL = /\bcon(?:tr|t)ol(?:ler)?s?\b/i
const NOT_A_MOTOR = /\b(cables?|looms?|links?|cases?|bags?|covers?|remotes?|distros?|truss|faders?)\b/i
const PLATE = /\bbase ?plates?\b/i
const NOT_A_TRUSS_PLATE = /\b(pipe|drape|stack|adapt[eo]rs?|speakers?|mics?|stands?)\b|d&b/i
const DISTRO = /\bdistro(?:s|bution)?\b/i
const FOR_SCREENS = /\b(video|led|screens?|soca|socapex)\b/i
const LED_PROCESSOR = /\bnova ?star|\bnovapro|\bvx ?\d|\bmctrl|\bbrompton|\btessera|\bcolorlight|\blinsn|\bled (?:wall |screen |video )?(?:processor|controller)s?\b|\bsending (?:box|card)/i
/** The box that puts a processor's data lines on one fibre and takes them off it at the screen: NovaStar's CVT10 Pro, or anything said to be one. */
const FIBRE_CONVERTER = /\bcvt(?![a-z])|\b(?:fib(?:er|re)|optical|media) ?conver(?:ter|tor)s?\b/i
/** What a processor's maker also makes that drives nothing, with that converter: the card inside a panel. */
const RECEIVING_CARD = /\breceiving cards?\b/i
/** A fibre to run between two converters: a length or a drum of it, by its own name or its connector's, not the patch leads, modules and sockets that go with it. */
const FIBRE_RUN = /\bfib(?:er|re)s?\b|\boptical\b|\bopti(?:cal)? ?con\b/i
const NOT_A_FIBRE_RUN =
  /\b(?:conver(?:ter|tor)s?|patch(?:es)?|modules?|sfps?|couplers?|barrels?|connectors?|cleaners?|testers?|tools?|adapt[eo]rs?|attenuators?|sockets?|panels?|plates?|tails?|pigtails?|breakouts?|cases?|kits?|switch(?:es)?|multiplexers?)\b/i
/** A cable that takes one data line from a processor to the screen, by what it's called, whichever department holds it. */
const DATA_CABLE = /\bcat ?[5-8][ae]?\b|\bether ?con\b|\b(?:data|network|ethernet|lan) (?:cables?|leads?)\b|\brj ?45 (?:cables?|leads?)\b/i
/** What has one of those words in its name and isn't a cable for one line: a multicore, the short link between two panels, a box, an adapter. */
const NOT_A_DATA_CABLE =
  /\b(?:multi ?cores?|looms?|snakes?|adapt[eo]rs?|couplers?|barrels?|joiners?|connectors?|plugs?|crimp(?:er|ing)?s?|tools?|testers?|splitters?|switch(?:es)?|patch ?(?:bays?|panels?)|panel mounts?|stage ?box(?:es)?|links?|dmx|nodes?|box(?:es)?|extenders?|senders?|receivers?|hdmi|sdi|baluns?|kvm|usb|dante|racks?|sockets?|plates?|cases?|bags?|conver(?:ter|tor)s?)\b/i

/** What a processor drives, from its maker's spec sheet. */
export interface Drives {
  /** The pixels one loads in all. */
  pixels: number
  /** Its Gigabit ports. */
  ports: number
  /** The pixels one of those ports carries, where its maker gives another figure than `PORT_PIXELS`. */
  line?: number
  /** The widest and tallest picture it sends, in pixels. Left out where its sheet doesn't say, and then not checked. */
  widest?: number
  tallest?: number
  /** The narrowest a panel is counted on a line, in pixels: one narrower takes as much of the line as if it were this wide. */
  thin?: number
  /** A line needn't be a tidy block of panels: it's counted by its panels' own pixels, so it can carry on from one column into part of the next. */
  runsOn?: boolean
  /** More ports, on top of `ports`, that only leave by fibre, and what its maker says the mode that opens them wants. */
  byFibre?: number
  byFibreWants?: string
  /** It has fibre outputs of its own, each carrying this many of its data lines: a converter is then only wanted at the screen. */
  fibre?: number
  /** Its maker's sheet doesn't say it backs up one port with another: asked to be checked where a backup is wanted. */
  backupUnsaid?: true
  /** One of NovaStar's COEX range, which drives only some of its receiving cards (led-panel.ts). */
  coex?: true
  /** Whose it is, where it isn't NovaStar's: a processor drives only its own maker's receiving cards (ADR 0210). */
  make?: CardMake
  /**
   * The biggest picture it takes in at 60 Hz, in pixels, where it makes the picture the screen's size itself and its sheet
   * says: a screen bigger than that is shown a picture scaled up. Left out for one that only sends what it's given.
   */
  takes?: readonly [wide: number, tall: number]
  /**
   * Its data lines leave by its maker's boxes, on fibre from the processor: so many lines a box, and `ports` is every line it
   * sends that way. Where a box of another kind sits between, one of those feeds so many of the first.
   */
  box?: { name: string; lines: number; via?: { name: string; feeds: number } }
  /** The pixels it's licensed to send, in its maker's steps, where it's sold that way. */
  licences?: readonly number[]
  /**
   * The deepest colour it takes, in bits, where its maker says (ADR 0213). Left out where the sheet wasn't read for it:
   * deeper than 8-bit is then counted by the rule of thumb, and asks for a look.
   */
  deepest?: ScreenBits
  /** The fastest frame rate it takes, in Hz, where its maker says. Left out, faster than 60 Hz asks for a look. */
  fastest?: number
  /** The most it loads at a frame rate slower than 60 Hz, where that is more than `pixels`: an MX40 Pro's 18 million. */
  most?: number
  /** The pixels it sends in a second at most, where that is more than `pixels` sixty times over: a Tessera S8's 540 million, which is no less at 120 Hz. */
  rate?: number
  /** What a line of it carries in colour deeper than 8-bit, where it's none of a range with a sum of its own and its sheet says. */
  deepLine?: number
}

/** A processor known by its name. */
interface Known extends Drives {
  is: RegExp
  /** A second thing its name has to say, where the model alone is too short to go by: "S8" is Brompton's only beside its maker's name. */
  of?: RegExp
  /**
   * What it's hired as, and named in the stock list, where it's one to suggest when nothing in the list drives a screen
   * (ADR 0211): its maker's all-in-ones, which make the picture the screen's size themselves.
   */
  name?: string
}

/** What NovaStar's COEX range (MX, KU) has in common, from its own wiki: what a port carries, how a line is counted, and that it drives only some cards. */
const COEX = { line: COEX_PORT_PIXELS, thin: COEX_THIN_PIXELS, runsOn: true, coex: true } as const

/** The biggest picture a processor takes in at 60 Hz, as its sheet gives it: HD, 1920 by 1200, or 4K. */
const TAKES_HD = [1_920, 1_080] as const
const TAKES_1200 = [1_920, 1_200] as const
const TAKES_4K = [3_840, 2_160] as const
/** Brompton's Tessera range by its maker's name, and what a line of it carries at 60 Hz in 8-bit colour. */
const BROMPTON = /\bbrompton|\btessera/i
const TESSERA = { make: 'Brompton', line: 525_000 } as const
/**
 * The Tessera processors in Brompton's own capacity calculator, which takes each in 8, 10 or 12-bit colour: a T1 and an S4
 * at 60 Hz or slower, an S8 and an SX40 by the pixels they send a second. An SQ200 isn't in it.
 */
const TESSERA_60 = { deepest: 12, fastest: 60 } as const
const TESSERA_FAST = { deepest: 12, fastest: 120, rate: 540_000_000 } as const
/** The box an SX40's and an SQ200's lines leave by: ten to a box. */
const XD = { name: 'XD', lines: 10 } as const
const COLORLIGHT = /\bcolou?rlight/i
/** What a line of Colorlight's carries. */
const COLORLIGHT_LINE = { make: 'Colorlight', line: 655_360 } as const

/**
 * What the processors we're likely to meet drive, each from its maker's own sheet (the research and its sources are in
 * docs/research/led-processors.md). Told by the model in the name, the longer name before the one it starts with: a VX400s is
 * not a VX400, nor an MCTRL660 PRO an MCTRL660. A processor not here is still offered, with its capacity to be checked.
 * One with a name of its own is one to hire where nothing in the stock list drives a screen.
 */
const PROCESSORS: readonly Known[] = [
  { is: /\bvx ?2000/i, name: 'NovaStar VX2000 Pro', pixels: 13_000_000, ports: 20, widest: 16_384, tallest: 8_192, takes: TAKES_4K },
  // A Pro takes a 4K picture where the plain one takes HD, and drives the same. A plain VX1000 takes 4K at 30 Hz only, and
  // what it takes at 60 isn't on its sheet: nothing is said of it.
  { is: /\bvx ?1000 ?pro/i, name: 'NovaStar VX1000 Pro', pixels: 6_500_000, ports: 10, widest: 10_240, tallest: 8_192, takes: TAKES_4K },
  { is: /\bvx ?1000/i, pixels: 6_500_000, ports: 10, widest: 10_240, tallest: 8_192 },
  { is: /\bvx ?600 ?pro/i, name: 'NovaStar VX600 Pro', pixels: 3_900_000, ports: 6, widest: 10_240, tallest: 8_192, takes: TAKES_4K },
  { is: /\bvx ?600/i, pixels: 3_900_000, ports: 6, widest: 10_240, tallest: 8_192, takes: TAKES_1200 },
  { is: /\bvx ?400 ?pro/i, name: 'NovaStar VX400 Pro', pixels: 2_600_000, ports: 4, widest: 10_240, tallest: 8_192, takes: TAKES_4K },
  { is: /\bvx ?400s/i, pixels: 2_300_000, ports: 4, takes: TAKES_HD },
  { is: /\bvx ?400/i, pixels: 2_600_000, ports: 4, widest: 10_240, tallest: 8_192, takes: TAKES_1200 },
  { is: /\bvx ?16s/i, name: 'NovaStar VX16s', pixels: 10_400_000, ports: 16, widest: 16_384, tallest: 8_192, takes: TAKES_4K },
  { is: /\bvx ?6s/i, pixels: 3_900_000, ports: 6, widest: 4_096, tallest: 4_096, takes: TAKES_1200 },
  // Its sheet takes a 10-bit picture in and gives no figure for a line of one; nothing it takes in is faster than 60 Hz.
  { is: /\bvx ?4[su]?\b/i, pixels: 2_300_000, ports: 4, widest: 3_840, tallest: 1_920, backupUnsaid: true, takes: TAKES_1200, deepest: 10, fastest: 60 },
  // NovaStar's COEX range, from its own wiki (coex.wiki) rather than the first sheets: what each loads at 60 Hz, what a port
  // carries, and the widest and tallest screen each sends. Each sends all its ports down one fibre. An MX40 Pro sends ten
  // down each of four in its 40-port mode, where ports 21 to 40 only leave by fibre: still 9 million pixels in all.
  // The wiki's loading tables give each at other frame rates and depths: an MX40 Pro loads up to 18 million at 30 Hz and
  // takes 12-bit colour, an MX30 and an MX20 take 10-bit and no deeper, a KU20 8-bit only.
  { is: /\bmx ?40(?!\d)/i, name: 'NovaStar MX40 Pro', pixels: 9_000_000, ports: 20, ...COEX, widest: 16_384, tallest: 16_384, byFibre: 20, byFibreWants: 'VMP and its firmware at 1.4.0 or later', fibre: 10, takes: TAKES_4K, deepest: 12, fastest: 240, most: 18_000_000 },
  { is: /\bmx ?30(?!\d)/i, name: 'NovaStar MX30', pixels: 6_500_000, ports: 10, ...COEX, widest: 16_384, tallest: 16_384, fibre: 10, takes: TAKES_4K, deepest: 10, fastest: 240 },
  { is: /\bmx ?20(?!\d)/i, name: 'NovaStar MX20', pixels: 3_900_000, ports: 6, ...COEX, widest: 4_096, tallest: 4_096, fibre: 6, deepest: 10, fastest: 144 },
  { is: /\bku ?20(?!\d)/i, pixels: 3_900_000, ports: 6, ...COEX, widest: 4_096, tallest: 4_096, fibre: 6, deepest: 8, fastest: 120 },
  // 3840 by 2160 on its own sheet; the maker's 2021 catalogue says 4096 by 2160, and the sheet is the one kept to.
  { is: /\bmctrl ?4k/i, pixels: 3_840 * 2_160, ports: 16, widest: 3_840, tallest: 3_840 },
  { is: /\bmctrl ?660 ?pro/i, pixels: 2_300_000, ports: 6, widest: 3_840, tallest: 3_840 },
  { is: /\bmctrl ?660/i, pixels: 2_300_000, ports: 4, widest: 3_840, tallest: 3_840 },
  { is: /\bmctrl ?600/i, pixels: 2_300_000, ports: 4, widest: 3_840, tallest: 2_560 },
  { is: /\bmctrl ?300/i, pixels: 1_300_000, ports: 2, widest: 2_048, tallest: 1_200 },
  // As they're said as well as as they're sold: "UHD Junior", "UHD Jnr", "NovaPro UHD Jr", "Nova star pro UHD". A UHD Jr
  // sends eight lines down each of its two fibres. Its sheet gives a line 320,000 pixels in 10-bit or 12-bit colour, and
  // lists frame rates up to 120 Hz without what it loads at them.
  { is: /uhd[ -]?j(?:r|nr|unior)/i, name: 'NovaStar NovaPro UHD Jr', pixels: 10_400_000, ports: 16, widest: 16_384, tallest: 8_192, fibre: 8, takes: TAKES_4K, deepest: 12, deepLine: DEEP_PORT_PIXELS, fastest: 120 },
  { is: /\bnova ?(?:star)? ?pro[ -]?uhd/i, name: 'NovaStar NovaPro UHD', pixels: 8_800_000, ports: 16, widest: 8_192, tallest: 8_192, takes: TAKES_4K },
  // Its sheet takes a picture of up to 12 bits a colour in, none faster than 60 Hz, and gives no figure for a line of one.
  { is: /\bnova ?(?:star)? ?pro[ -]?hd/i, pixels: 2_300_000, ports: 4, widest: 3_840, tallest: 1_920, takes: TAKES_HD, deepest: 12, fastest: 60 },
  // Brompton's Tessera range, each from its own data sheet. The screen has to fit the canvas its panels are laid on: HD for
  // an S4, 4K for an S8 and an SX40, 8K for an SQ200; a T1's is HD, or as wide or as tall as 2,880 from a picture made
  // that shape. An SX40 sends no line itself: each of its four fibre trunks feeds an XD box of ten. An SQ200's two trunks
  // each feed a QD-S box, and that up to twelve XD boxes; it's sold licensed for 9, 18, 27 or 36 million pixels.
  { is: /\bsq ?200\b/i, of: BROMPTON, name: 'Brompton Tessera SQ200', ...TESSERA, pixels: 36_000_000, ports: 240, widest: 8_192, tallest: 4_320, box: { ...XD, via: { name: 'QD-S', feeds: 12 } }, licences: [9_000_000, 18_000_000, 27_000_000, 36_000_000] },
  { is: /\bsx ?40\b/i, of: BROMPTON, name: 'Brompton Tessera SX40', ...TESSERA, ...TESSERA_FAST, pixels: 9_000_000, ports: 40, widest: 4_096, tallest: 2_160, box: XD },
  { is: /\bs ?8\b/i, of: BROMPTON, name: 'Brompton Tessera S8', ...TESSERA, ...TESSERA_FAST, pixels: 4_500_000, ports: 8, widest: 4_096, tallest: 2_160 },
  { is: /\bs ?4\b/i, of: BROMPTON, name: 'Brompton Tessera S4', ...TESSERA, ...TESSERA_60, pixels: 2_100_000, ports: 4, widest: 1_920, tallest: 1_080 },
  { is: /\bt ?1\b/i, of: BROMPTON, name: 'Brompton Tessera T1', ...TESSERA, ...TESSERA_60, pixels: 525_000, ports: 1, widest: 2_880, tallest: 2_880 },
  // Colorlight's, from its sheets as a distributor publishes them.
  { is: /\bx ?16\b/i, of: COLORLIGHT, name: 'Colorlight X16', ...COLORLIGHT_LINE, pixels: 8_880_000, ports: 16, widest: 8_192, tallest: 8_192 },
  { is: /\bx ?8\b/i, of: COLORLIGHT, name: 'Colorlight X8', ...COLORLIGHT_LINE, pixels: 5_000_000, ports: 8, widest: 8_192, tallest: 8_192 },
]

/** The processor known here that a product is, by what it's called. */
const processorOf = (name: string): Known | undefined => PROCESSORS.find((p) => p.is.test(name) && (!p.of || p.of.test(name)))

/** A processor at a frame rate and colour depth: what it drives then, or why it isn't one for it. */
interface AtShow {
  can: Drives
  /** Why it isn't offered for it, said after its name: "takes 8-bit colour only". */
  no?: string
  /** Its figures there are the rule of thumb and not its maker's: said under it, to be checked. */
  thumb?: true
}

/**
 * What a line is counted at where there's no processor known to go by: the planning figure, by the rule of thumb. In colour
 * deeper than 8-bit a line carries the share NovaStar gives its older ranges; at a frame rate faster than 60 Hz as much less as
 * it is faster; at a slower one no more, since only some makers say it then carries more.
 */
const thumbLine = (line: number, show: ScreenShow) => Math.floor(((show.bits > 8 ? (line * DEEP_PORT_PIXELS) / PORT_PIXELS : line) * 60) / Math.max(60, show.hz))

/**
 * A processor as it stands at a frame rate and colour depth (ADR 0213), by its maker's own figures where they were read.
 * NovaStar's COEX range by its wiki: a line by the sum it's held to, at 24 bits a pixel in 8-bit colour, 32 in 10-bit on
 * the cards that take it so and 48 otherwise; and a unit no more than its picture has room for at that frame rate, nor
 * than its ports' worth as the wiki's tables count them. Brompton's Tessera range by its capacity calculator: a line by
 * its own sum, a unit by the pixels it sends a second. Any other by the rule of thumb, which wants a look, save for a
 * line whose sheet gives it in deeper colour. None drives more than its ports carry between them, which is how Brompton's
 * calculator counts a unit too: so what is said of one there is what it does. At 60 Hz in 8-bit colour it is the
 * processor as it's listed, untouched.
 */
function atShow(can: Drives, show: ScreenShow, card: ReceivingCard | null): AtShow {
  if (usualShow(show)) return { can }
  if (can.deepest !== undefined && show.bits > can.deepest) return { can, no: can.deepest === 8 ? 'takes 8-bit colour only' : `takes ${can.deepest}-bit colour at most` }
  if (can.fastest !== undefined && show.hz > can.fastest) return { can, no: `takes ${num(can.fastest)} Hz at most` }
  const deep = show.bits > 8
  const fast = show.hz > 60
  const tessera = can.make === 'Brompton'
  /** A 10-bit picture that this panel's card takes in 32 bits a pixel. */
  const light = show.bits === 10 && !!card?.deep
  const slowed = 60 / Math.max(60, show.hz)
  const line = can.coex
    ? Math.floor(COEX_LINE_BITS / ((show.bits === 8 ? 24 : light ? 32 : 48) * show.hz))
    : tessera
      ? Math.floor(TESSERA_LINE_BITS / (show.hz * show.bits))
      : deep && can.deepLine
        ? Math.floor(can.deepLine * slowed)
        : thumbLine(can.line ?? PORT_PIXELS, show)
  const room = Math.min(can.most ?? can.pixels, (can.rate ?? can.pixels * 60) / show.hz)
  const nominal = show.bits === 8 ? COEX_NOMINAL.plain : light ? COEX_NOMINAL.light : COEX_NOMINAL.deep
  const pixels = Math.floor(Math.min(room, (can.ports + (can.byFibre ?? 0)) * (can.coex ? nominal * slowed : line)))
  // Its maker's own: a range with a sum of its own, for a unit whose sheet says it takes that; or a line its sheet gives.
  const sure = (deep ? (can.coex || tessera ? can.deepest !== undefined : can.deepLine !== undefined) : true) && (fast ? (!!can.coex || tessera) && can.fastest !== undefined : true)
  return { can: { ...can, line, pixels }, ...(sure ? {} : { thumb: true }) }
}

/**
 * What a processor drives at a frame rate and colour depth, by a name it goes by, into a panel on the card named: the
 * pixels a line and in all, and whether those are a rule of thumb; why it isn't one for it; nothing for one not known
 * here. For the tests, which hold each to its maker's own tables.
 */
export function processorAt(name: string, show: ScreenShow, card?: string): { line: number; pixels: number; thumb: boolean } | { no: string } | null {
  const known = processorOf(name)
  if (!known) return null
  const at = atShow(known, show, cardOf(card))
  return at.no ? { no: at.no } : { line: at.can.line ?? PORT_PIXELS, pixels: at.can.pixels, thumb: !!at.thumb }
}

/** The processors suggested for hire, by the name each is listed under and its maker: for the tests, which hold each name to its own figures. */
export const PROCESSORS_TO_HIRE: readonly { name: string; make: CardMake }[] = PROCESSORS.flatMap((p) => (p.name ? [{ name: p.name, make: p.make ?? 'NovaStar' }] : []))

/** A box a processor's data lines leave by, which is no processor itself: Brompton's XD and QD-S. */
const PROCESSOR_BOX = /\b[xq]d(?:-s)?\b/i

/**
 * Whose a processor is, by its name, for one that isn't in the list above, which says whose each of its own is. A
 * processor drives only its own maker's receiving cards (ADR 0210).
 */
const PROCESSOR_MAKES: readonly { make: CardMake; is: RegExp }[] = [
  { make: 'NovaStar', is: /\bnova ?star|\bnovapro|\bvx ?\d|\bmctrl|\b(?:mx|ku|cx) ?\d\d/i },
  { make: 'Brompton', is: /\bbrompton|\btessera/i },
  { make: 'Colorlight', is: /\bcolou?rlight/i },
  { make: 'Linsn', is: /\blinsn/i },
  { make: 'Megapixel', is: /\bmegapixel|\bhelios\b/i },
]
/** NovaStar's COEX range by its models' names, for the ones not in the list above: an MX2000 Pro, a CX40 Pro. */
const COEX_RANGE = /\b(?:mx|ku|cx) ?\d\d/i

/** Whether a processor drives a panel's receiving card: it does, it doesn't, or that isn't known and wants a look. */
type Fit = 'drives' | 'check' | 'no'

/**
 * A name as the two readers below take it: in lower case, with each run of spaces as one. Their patterns then ask for
 * one space at most and a number no longer than a real one, so none of them can be slow on a long name, whatever is
 * typed into it: a pattern that takes any run of digits or spaces goes over the same run again from each place in it.
 */
const plainName = (name: string) => name.toLowerCase().replace(/\s+/g, ' ')

/** What a motor lifts, from its name: "1/2 tonne", "1 tonne", "CM 1000 kg", "250kg", "half tonne". */
export function liftFromName(name: string): number | null {
  const s = plainName(name).replace(/½/g, '1/2').replace(/¼/g, '1/4')
  const part = /(\d{1,3}) ?\/ ?(\d{1,3}) ?-? ?(?:tonnes?|tons?|t)\b/.exec(s)
  if (part && Number(part[2]) > 0) return Math.round((Number(part[1]) / Number(part[2])) * 1000)
  if (/\bhalf(?: a)?[ -]?(?:ton|tonne)\b/.test(s)) return 500
  if (/\bquarter(?: of a)?[ -]?(?:ton|tonne)\b/.test(s)) return 250
  const tonnes = /(\d{1,3}(?:[.,]\d{1,3})?) ?-? ?(?:tonnes?|tons?|t)\b/.exec(s)
  if (tonnes) return Math.round(Number(tonnes[1]!.replace(',', '.')) * 1000)
  const kilos = /(\d{2,5}) ?(?:kg|kgs|kilos?)\b/.exec(s)
  return kilos ? Number(kilos[1]) : null
}

/** How many ways a distro has, or how many motors a control runs, from its name: "18 way", "12way", "LV12 ch". */
export function waysFromName(name: string): number | null {
  const found = /(\d{1,3}) ?-? ?(?:ways?|ch|chan|channels?)\b/.exec(plainName(name))
  return found ? Number(found[1]) : null
}

/** A truss as its lengths: "H30V truss" in 1, 2 and 3 m. */
export interface TrussFamily {
  /** What picks it. */
  key: string
  name: string
  pieces: { model: ScreenProduct; lengthM: number }[]
  /** What a metre weighs, from the pieces that say; null where none does. */
  kgPerM: number | null
}

const familyKey = (m: ScreenProduct) =>
  nameWithoutLength(m.name)
    .toLowerCase()
    .replace(/\btruss(?:ing)?\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** The straight truss in the stock list, by family: lengths of the same truss, told by the name without its length. */
export function trussFamilies(models: readonly ScreenProduct[]): TrussFamily[] {
  const straight = (m: ScreenProduct) => {
    const l = lengthOf(m)
    return !NOT_STRAIGHT.test(m.name) && l !== null && l >= 0.25 && l <= 6
  }
  const all = live(models)
  const named = all.filter((m) => (TRUSS.test(m.name) || TRUSS.test(m.category)) && straight(m))
  const keys = new Set(named.map(familyKey).filter(Boolean))
  // A length of the same truss whose name leaves the word out: "3m Black a type" beside "1m black a type truss".
  const more = all.filter((m) => !named.includes(m) && straight(m) && keys.has(familyKey(m)) && ['rigging', 'staging', 'lighting', 'other'].includes(m.department))
  const out = new Map<string, TrussFamily>()
  for (const m of [...named, ...more]) {
    const key = familyKey(m)
    if (!key) continue
    let f = out.get(key)
    if (!f) out.set(key, (f = { key, name: TRUSS.test(m.name) ? nameWithoutLength(m.name) : `${nameWithoutLength(m.name)} truss`, pieces: [], kgPerM: null }))
    const lengthM = lengthOf(m)!
    // One product a length: the first by name stands for it.
    if (!f.pieces.some((p) => p.lengthM === lengthM)) f.pieces.push({ model: m, lengthM })
  }
  for (const f of out.values()) {
    f.pieces.sort((a, b) => a.lengthM - b.lengthM)
    const weighed = f.pieces.filter((p) => p.model.weightKg)
    f.kgPerM = weighed.length ? Math.round((weighed.reduce((n, p) => n + p.model.weightKg! / p.lengthM, 0) / weighed.length) * 10) / 10 : null
  }
  return [...out.values()].sort((a, b) => b.pieces.length - a.pieces.length || a.name.localeCompare(b.name))
}

/**
 * The fewest lengths that reach at least `needM`, with the least over: [3, 2] for 5 m from 1, 2 and 3 m lengths.
 * Longer lengths are taken first where the count is the same.
 */
export function lengthsFor(lengths: readonly number[], needM: number): number[] {
  const tenths = [...new Set(lengths.map((l) => Math.round(l * 10)).filter((l) => l > 0))].sort((a, b) => b - a)
  const need = Math.max(1, Math.round(needM * 10 - 1e-6))
  if (!tenths.length) return []
  const top = need + tenths[0]!
  const fewest = new Array<number>(top + 1).fill(Infinity)
  const last = new Array<number>(top + 1).fill(0)
  fewest[0] = 0
  for (let t = 1; t <= top; t++)
    for (const l of tenths)
      if (l <= t && fewest[t - l]! + 1 < fewest[t]!) {
        fewest[t] = fewest[t - l]! + 1
        last[t] = l
      }
  let at = need
  while (at <= top && !Number.isFinite(fewest[at]!)) at++
  if (at > top) return []
  const out: number[] = []
  for (let t = at; t > 0; t -= last[t]!) out.push(last[t]! / 10)
  return out.sort((a, b) => b - a)
}

// The plan.

export const SCREEN_PARTS = ['panels', 'bars', 'truss', 'motors', 'control', 'plates', 'processor', 'data', 'fibre', 'backup', 'distro'] as const
export type ScreenPart = (typeof SCREEN_PARTS)[number]

export interface PlanItem {
  modelId: string
  qty: number
}

export interface PlanRow {
  part: ScreenPart
  /** "Fly bars". */
  label: string
  /** What goes on the quote for it; none when nothing in the stock list fits. */
  items: PlanItem[]
  /** Why this many: the limit that decides it. */
  why: string
  /** What couldn't be worked out, and so wants a look. */
  check?: string
  /** The products, or truss, that could do it. More than one is a choice. */
  choices: { id: string; name: string }[]
  chosen: string | null
  /** Said in place of products when nothing in the stock list fits. */
  none?: string
  /**
   * Products that do this part and aren't offered for this screen, and why: a processor that doesn't drive the panel's
   * receiving card. One of them already on the quote was the screen's, not a part left off.
   */
  left?: { ids: string[]; why: string }
  /**
   * Processors to hire that aren't in the stock list (ADR 0211): where nothing in it drives the panel's receiving card, or
   * what does takes more of them than one hired in would. One or two, the fewest first.
   */
  hire?: PlanHire[]
}

/** A processor to hire that isn't in the stock list. */
export interface PlanHire {
  /** As it's hired, and as it's named when it's added to the stock list: "Brompton Tessera SX40". */
  name: string
  qty: number
  /** The whole of it as it's said: how many of what, the boxes its lines leave by, and the limit that decides how many. */
  says: string
}

export interface ScreenAsk {
  /** The panel's product, with its size and whatever else is known of it: as typed in the builder, before it's saved. */
  panel: ScreenProduct
  facts: PanelFacts
  cols: number
  rows: number
  /** How many screens like it. */
  count: number
  stands: ScreenStands
  /** The data lines go to the screen by fibre: asked for only where the stock list holds a fibre converter, and left out otherwise. */
  fibre?: boolean
  /** Every data line has a backup: it runs through its panels and back into a second port, which takes over if the first feed fails. */
  backup?: boolean
  /** The frame rate and colour depth it's counted for (ADR 0213): 60 Hz and 8-bit where left out. */
  hz?: ScreenHz | undefined
  bits?: ScreenBits | undefined
}

/** What picks between products that could each do a part, by part: a product's id, or a truss family's key. */
export type ScreenPicks = Partial<Record<ScreenPart, string>>

export interface PlanLookups {
  /** A product's day price in cents, undefined for none: one that's charged for is offered before one that isn't. */
  price?: (modelId: string) => number | undefined
  /** How many are free on the job's days, undefined where it can't run short or isn't known: enough free comes first. */
  free?: (modelId: string) => number | undefined
  /**
   * What was chosen last time, by part: taken again where it does the job with no more than the plan's own choice
   * would, so the office's usual truss comes back but a half-tonne motor isn't sent to a wall that wants a tonne.
   */
  usual?: ScreenPicks
}

export interface ScreenPlan {
  facts: ScreenFacts
  /** The data lines one screen takes, as it's cabled; null where the panel's pixels aren't given. */
  lines: number | null
  rows: PlanRow[]
  /** How it hangs or stands, in a sentence or two: read out above the list. */
  stands: string[]
  /** What wants a look before it's built, said in the warning's tone: ballast it needs, or a stack that doesn't stand as worked out. */
  warns: string[]
  /** What it took as read and what it couldn't work out, for whoever checks it. */
  working: string[]
  /** What the crew's wiring plan is drawn from (ADR 0212): `screenWiring` lays it out. */
  wires: PlanWires
}

/**
 * What a wiring plan is drawn from: kept on the plan, so the lines are laid by the very figures that counted them.
 * Cabled the way the builder counted, the drawing has the quote's own numbers; cabled another way (ADR 0214) it says
 * how many more or fewer that takes.
 */
export interface PlanWires {
  cols: number
  rows: number
  /** How many screens like it. */
  count: number
  stands: ScreenStands
  /** One screen's pixels; none where the panel's aren't given, and then no data line is drawn. */
  picture: { pixelsW: number; pixelsH: number } | null
  /** What the lines are counted by, as it stands at `show`; none where there's no processor known to go by, and they're laid by the planning figure. */
  can: Drives | null
  /** The frame rate and colour depth the lines are counted for, and the pixels one is counted at: the processor's, or the planning figure. */
  show: ScreenShow
  perLine: number
  /** The processor as it's named: the product chosen, or the first to hire. */
  processor: string | null
  /** The lines go to the screen by fibre, and through which converter. */
  byFibre: boolean
  converter: string | null
  /** Every line has a backup. */
  backed: boolean
  /** What one panel draws at most, in watts; none where it isn't on its product, and then no circuit is drawn. */
  panelW: number | null
  /** The power distro chosen, how many of it, and its ways where its name says. */
  distro: { name: string; qty: number; ways: number | null } | null
}

/** A panel's place in a screen: its column from the audience's left and its row from the top, each counted from 0. */
export type PanelAt = readonly [col: number, row: number]

/**
 * The way a screen's data lines, or its power circuits, are cabled (ADR 0214): from one of its four edges, where every
 * run then starts, or in the fewest runs whichever way those go. Left and right are as the plan is drawn, from behind:
 * the left is the audience's right. The five are named beside the screen's other words (quotes.ts), where a job that
 * keeps one (ADR 0217) reads them without these sums.
 */
export { CABLED_FROM, type CabledFrom }

/** The ways asked for on a plan, the data lines' and the power circuits' apart. Left out, the plan takes its own. */
export interface WiringAsk {
  data?: CabledFrom | undefined
  power?: CabledFrom | undefined
}

/** How a screen's data lines, or its power circuits, are cabled on a plan. */
export interface Cabled {
  /** The way they're drawn, and the way the plan takes where nobody asks for another. */
  from: CabledFrom
  suggested: CabledFrom
  /** One screen's runs that way, and what the quote counts it: its data lines as the builder counted them, its circuits at the fewest. */
  runs: number
  counted: number
  /** Every run is whole columns of the screen, or whole rows. */
  whole: 'columns' | 'rows' | null
  /** One screen's runs that start or end off its edge, and those that start further in than the edge they're cabled from. */
  off: number
  startsIn: number
  /** A way that was asked for and can't be cabled, with the runs one screen would take that way: it's drawn the suggested way. */
  cant?: { from: CabledFrom; runs: number }
}

/** A box at the screen a line leaves by, and which of its outputs: a fibre converter, or the processor's maker's own box. */
export interface WiredBox {
  n: number
  out: number
}

export interface WiredLine {
  /** The port it leaves its processor by, counted on that processor from 1. */
  port: number
  /** With a backup, the port its last panel goes back to. */
  back?: number
  box?: WiredBox
  /** The backup's box: by fibre one of a second set, so that losing a converter or a fibre leaves every line fed. */
  backBox?: WiredBox
  /** Its panels, in the order the cable runs through them. */
  panels: PanelAt[]
}

/** The part of a screen one processor drives: all of it, unless the screen is more than one drives. */
export interface WiredPart {
  /** Which processor, counted over every screen from 1. */
  unit: number
  col: number
  row: number
  cols: number
  rows: number
  lines: WiredLine[]
}

export interface WiredCircuit {
  /** Counted over every screen from 1. */
  n: number
  /** Where it plugs in: which distro and which of its ways. None where the distro's ways aren't known. */
  way?: { distro: number; way: number }
  panels: PanelAt[]
  /** What it draws at most, in watts. */
  watts: number
}

export interface WiredScreen {
  parts: WiredPart[]
  circuits: WiredCircuit[]
}

export interface ScreenWiring {
  /** How the data lines and the power circuits are cabled, each its own way; none where none is drawn. */
  data: Cabled | null
  power: Cabled | null
  /** Each screen in turn. */
  screens: WiredScreen[]
  /** The processors the lines leave, over every screen; none where no line is drawn. */
  units: number
  /** The most panels on any one line, and on any one circuit. */
  mostOnLine: number
  mostOnCircuit: number
  /** How many more circuits a screen takes than the fewest the plan counted, so that each is whole columns or rows; none where it's drawn in the fewest. */
  circuitsOver: number
  /** The circuits, over every screen, that the distro on the quote has no way for: then none is given a way. */
  waysShort: number
}

/** In order of preference: the lowest of each key first, the keys in turn. */
function preferred<T>(list: readonly T[], ...keys: ((x: T) => number)[]): T[] {
  return [...list].sort((a, b) => {
    for (const k of keys) {
      const d = k(a) - k(b)
      if (d) return d
    }
    return 0
  })
}

/**
 * Everything a screen takes, part by part, from what the stock list holds. `picks` chooses between products that could
 * each do a part; left out, the plan takes the one that does it with the fewest, has a price and is free.
 */
export function screenPlan(ask: ScreenAsk, models: readonly ScreenProduct[], picks: ScreenPicks = {}, look: PlanLookups = {}): ScreenPlan {
  const { panel, stands } = ask
  const count = Math.max(1, Math.round(ask.count))
  const show = showOf(ask)
  /** What a data line is counted at where there's no processor known to go by. */
  const plain = thumbLine(PORT_PIXELS, show)
  const f = screenFacts(ask.facts, panel.weightKg, panel.powerW, ask.cols, ask.rows)
  const all = live(models).filter((m) => m.id !== panel.id && !m.panel)
  const priced = (id: string) => ((look.price?.(id) ?? 0) > 0 ? 0 : 1)
  const enough = (id: string, qty: number) => {
    const free = look.free?.(id)
    return free !== undefined && free < qty ? 1 : 0
  }
  /** The one asked for; else the usual one where it takes no more than the first would; else the first. */
  const pick = <T,>(part: ScreenPart, options: readonly T[], idOf: (x: T) => string, takes: (x: T) => number = () => 0): T | undefined => {
    const asked = options.find((o) => idOf(o) === picks[part])
    if (asked) return asked
    const first = options[0]
    const usual = options.find((o) => idOf(o) === look.usual?.[part])
    return usual && first && takes(usual) <= takes(first) ? usual : first
  }
  const rows: PlanRow[] = []
  const working: string[] = []
  const how: string[] = []
  const warns: string[] = []
  const twice = count > 1 ? `, for ${num(count)} screens` : ''

  rows.push({
    part: 'panels',
    label: 'Panels',
    items: [{ modelId: panel.id, qty: f.panels * count }],
    why: `${num(f.cols)} across by ${num(f.rows)} down${twice}`,
    choices: [{ id: panel.id, name: nameWithLength(panel) }],
    chosen: panel.id,
  })

  // Fly bars: the panel maker's own first. One a column, unless the bar's length says it spans more.
  const maker = panel.name.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const sameMaker = (m: ScreenProduct) => (maker.length >= 3 && said(m).toLowerCase().includes(maker) ? 0 : 1)
  const bars = preferred(
    all.filter((m) => BAR.test(m.name) && (m.department === 'video' || sameMaker(m) === 0)),
    sameMaker,
    (m) => priced(m.id),
    (m) => (m.dryHire ? 1 : 0)
  )
  const spans = (m: ScreenProduct) => {
    const l = lengthOf(m)
    return l ? Math.max(1, Math.floor((l * 1000) / ask.facts.widthMm + 1e-9)) : 1
  }
  const bar = pick('bars', bars, (m) => m.id, (m) => Math.ceil(f.cols / spans(m)))
  const perBar = bar ? spans(bar) : 1
  const barsEach = Math.ceil(f.cols / perBar)
  rows.push({
    part: 'bars',
    label: 'Fly bars',
    items: bar ? [{ modelId: bar.id, qty: barsEach * count }] : [],
    why:
      (stands === 'hung' ? (perBar > 1 ? `One for every ${num(perBar)} columns of panels, to hang them from` : 'One for each column of panels, to hang them from') : perBar > 1 ? `One for every ${num(perBar)} columns, to stand the bottom row on` : 'One for each column, to stand the bottom row on') +
      twice,
    ...(stands === 'ground' ? { check: 'Take these off if your bars only hang.' } : {}),
    choices: bars.map((m) => ({ id: m.id, name: nameWithLength(m) })),
    chosen: bar?.id ?? null,
    ...(bar ? {} : { none: 'No fly bar found in the stock list.' }),
  })
  const barsKg = bar?.weightKg ? barsEach * bar.weightKg : null

  const families = trussFamilies(all)
  const picture = f.pixelsW && f.pixelsH ? { cols: f.cols, rows: f.rows, pixelsW: f.pixelsW, pixelsH: f.pixelsH } : null
  // The receiving card inside the panel, where its product names one known here (ADR 0210): a processor is offered only
  // where it drives it.
  const cardGiven = (ask.facts.card ?? '').trim()
  const card = cardOf(cardGiven)
  const cardSaid = cardGiven ? cardWords(cardGiven) : ''
  /** The panel is on another maker's card than NovaStar's: its data lines go by that maker's own kit. */
  const theirs = !!card?.make && card.make !== 'NovaStar'
  // What takes the data lines to the screen by fibre. It's only asked about where the stock list holds a converter, and
  // not for a panel on another maker's card: a converter found here is taken as NovaStar's, which carries its lines.
  const convertersHeld = preferred(
    all.filter((m) => FIBRE_CONVERTER.test(said(m))),
    (m) => priced(m.id),
    (m) => (m.dryHire ? 1 : 0)
  )
  const converters = theirs ? [] : convertersHeld
  const byFibre = !!ask.fibre && converters.length > 0
  const cables = all.filter((m) => DATA_CABLE.test(m.name) && !NOT_A_DATA_CABLE.test(m.name) && (lengthOf(m) ?? 0) <= MOST_DATA_CABLE_M)
  // A backup is asked for only where there's something to run it with: a data cable, or the converters.
  const backed = !!ask.backup && (byFibre || cables.length > 0)
  /** Whether a processor of this make, and of NovaStar's COEX range or not, drives that card. */
  const fits = (make: CardMake | null, coex: boolean): Fit => {
    // No card to go by: every processor is offered, and one that drives only some cards asks for a look.
    if (!card) return coex ? 'check' : 'drives'
    // A card of a make not known here: nothing whose make is known drives it.
    if (!card.make) return make ? 'no' : 'check'
    if (!make) return 'check'
    if (make !== card.make) return 'no'
    return !coex || card.coex ? 'drives' : card.coex === false ? 'no' : 'check'
  }
  /** Every LED processor in the stock list, with whose it is and whether it drives the panel's card. */
  const every = all
    .map((m) => ({ m, known: processorOf(said(m)) }))
    // Named as one, filed as one ("LED Processor"), or video kit with a model we know in its name: "MX30" says neither
    // NovaStar nor processor. A box its lines leave by is named and filed as its processor is, and is none.
    .filter(
      (p) =>
        !FIBRE_CONVERTER.test(said(p.m)) &&
        !RECEIVING_CARD.test(p.m.name) &&
        !(PROCESSOR_BOX.test(said(p.m)) && !p.known) &&
        (LED_PROCESSOR.test(said(p.m)) || LED_PROCESSOR.test(p.m.category) || (p.m.department === 'video' && (!!p.known || /\bprocessors?\b/i.test(p.m.name))))
    )
    .map((p) => {
      const make: CardMake | null = p.known ? (p.known.make ?? 'NovaStar') : (PROCESSOR_MAKES.find((x) => x.is.test(said(p.m)))?.make ?? null)
      const coex = p.known ? !!p.known.coex : make === 'NovaStar' && COEX_RANGE.test(said(p.m))
      // As it stands at the frame rate and colour depth asked for (ADR 0213): what it drives then, or why it's not one for it.
      const at = p.known ? atShow(p.known, show, card) : null
      return { ...p, can: at?.can, no: at?.no, thumb: !!at?.thumb, make, fit: fits(make, coex) }
    })
  // The ones that don't drive the card are never offered: the processor's row names them and says why.
  const left = every.filter((p) => p.fit === 'no')
  const leftNames = left.length > 3 ? `${num(left.length)} processors` : listed(left.map((p) => nameWithLength(p.m)))
  // Nor are the ones that drive it and don't take the frame rate or the colour depth: said by what each takes.
  const slow = every.filter((p) => p.fit !== 'no' && p.no)
  const slowWhy = [...new Set(slow.map((p) => p.no!))]
    .map((why) => {
      const names = slow.filter((p) => p.no === why).map((p) => nameWithLength(p.m))
      return `${names.length > 3 ? `${num(names.length)} processors` : listed(names)} ${names.length === 1 ? "isn't" : "aren't"} offered for ${showWords(show)}: ${names.length === 1 ? 'it' : 'each'} ${why}.`
    })
    .join(' ')
  // Left out for their range alone, where the card has a sister that range drives: said, since it's the thing to look for on the card.
  const sister = card?.plus && left.length > 0 && left.every((p) => p.make === card.make) ? card.plus : ''
  /**
   * What to hire (ADR 0211): the processors known here that aren't in the stock list, drive the panel's card, and drive the
   * screen with fewer than the list's own take; with any number where the list has none that drives it. The fewest
   * first, and of those the smallest. Where that is one, the smallest of which two do it is said too: two of a maker's
   * common processor are easier to find than one of its biggest. Where the card isn't given, the make is the one chosen's.
   */
  const toHire = (ours: { make: CardMake | null; units: number } | null, backup: boolean): { hire: PlanHire[]; first?: { c: Drives; d: Driven } } => {
    const make = card ? card.make : (ours?.make ?? null)
    if (!picture || !make) return { hire: [] }
    // One with a single port can't take a line and its backup, so it's never what to hire for a screen that has them. Nor is
    // one that doesn't take the frame rate or the colour depth; each is counted as it stands at them.
    const fewer = PROCESSORS.filter((c) => c.name && (c.make ?? 'NovaStar') === make && fits(make, !!c.coex) === 'drives' && !every.some((p) => p.known === c) && !(backup && onePort(c)))
      .map((known) => ({ name: known.name!, ...atShow(known, show, card) }))
      .filter((x) => !x.no)
      .map((x) => ({ name: x.name, thumb: !!x.thumb, c: x.can, d: drivenBy(x.can, picture, count, byFibre, backup) }))
      .filter((x) => !ours || x.d.units < ours.units)
    // Of those that take the fewest, one whose figures at this frame rate and depth are its maker's before one counted by
    // the rule of thumb, then the smallest.
    const first = preferred(
      fewer,
      (x) => x.d.units,
      (x) => (x.thumb ? 1 : 0),
      (x) => x.c.pixels
    )[0]
    if (!first) return { hire: [] }
    const second = first.d.units === 1 ? preferred(fewer.filter((x) => x.d.units === 2), (x) => (x.thumb ? 1 : 0), (x) => x.c.pixels)[0] : undefined
    const lead = ours ? 'Hired in, fewer would drive it: ' : 'To hire for it: '
    const says = ({ name, thumb, c, d }: (typeof fewer)[number], at: number) => {
      const boxes = boxWords(c, d)
      const licence = licenceFor(c, d, picture, count)
      return `${at ? 'Or ' : lead}${num(d.units)} × ${name}${boxes ? ` with ${boxes}` : ''}${licence ? `, licensed for ${millions(licence)} pixels or more` : ''}. ${drivenWords(c, d, picture, count)}.${thumb ? ` ${thumbWords(c, show)}` : ''}`
    }
    return { hire: [first, ...(second ? [second] : [])].map((x, at) => ({ name: x.name, qty: x.d.units, says: says(x, at) })), first }
  }
  /** The processor, and how it takes the screen's data lines: each with a backup, or without. */
  const processors = (backup: boolean) => {
    const found = preferred(
      every
        .filter((p) => p.fit !== 'no' && !p.no)
        // Worked out once for each: the lines are a search, and putting them in order asks for them many times over.
        .map((p) => ({ ...p, d: p.can && picture ? drivenBy(p.can, picture, count, byFibre, backup) : null })),
      (p) => (p.can ? 0 : 1),
      // One with a single port can't take a line and its backup: it comes after every one that can.
      (p) => (backup && p.can && onePort(p.can) ? 1 : 0),
      // The fewest that drive it, ours before one hired in, one known to drive the panel's card before one to check, one that
      // takes its lines as they're cabled before one that has to carry them on, then the smallest that does: a big processor
      // isn't sent to a small screen.
      (p) => p.d?.units ?? 1,
      (p) => (p.m.dryHire ? 1 : 0),
      (p) => (p.fit === 'drives' ? 0 : 1),
      // One whose figures at this frame rate and colour depth are its maker's before one counted by the rule of thumb.
      (p) => (p.thumb ? 1 : 0),
      (p) => (p.d?.runsOn ? 1 : 0),
      (p) => priced(p.m.id),
      (p) => p.can?.pixels ?? 0,
      (p) => enough(p.m.id, 1)
    )
    const p = pick('processor', found, (x) => x.m.id, (x) => x.d?.units ?? 1)
    const d = p?.d ?? null
    const checks: string[] = []
    // Whether it drives the panel's card comes first: where it doesn't, nothing else about it matters. One whose make isn't
    // known is one whose load isn't either, and where the pixels are given the two are asked for as one.
    const strange = p?.fit === 'check' && !p.make
    if (p?.fit === 'check' && !(strange && picture))
      checks.push(
        strange
          ? `Check it drives the ${cardSaid} in this panel: this processor's maker isn't known here.`
          : card
            ? `Check it drives the panel's receiving card: it drives only ${COEX_CARDS_SAID}.`
            : `Check the panel's receiving card, which ${cardGiven ? "isn't one known here" : "isn't given"}: this drives only ${COEX_CARDS_SAID}.`
      )
    if (backup && p?.can && onePort(p.can)) checks.push('It has one port, so it can\'t take a backup on its data line: choose one with a second port.')
    // Its figures at this frame rate or colour depth aren't its maker's: said before what follows from them.
    if (p?.can && p.thumb) checks.push(thumbWords(p.can, show))
    if (p && !picture) checks.push("The panel's pixels aren't given, so check it drives this screen.")
    else if (p && !p.can)
      checks.push(
        `Check it drives ${num(picture!.pixelsW * picture!.pixelsH * count)} pixels${usualShow(show) ? '' : ` at ${showWords(show)}`}${backup ? ', with a second port for every data line' : ''}${
          strange ? `, and the ${cardSaid} in this panel: what it loads and who makes it aren't known here.` : ": what it loads isn't known here."
        }`
      )
    else if (p?.can && picture && d) {
      const kind = tidyKind(d.laid)
      if (d.runsOn)
        checks.push(
          `Fits the ${num(d.ports)} ports ${d.units === 1 ? 'it has' : 'each has'}${backup ? ', with a backup on every line,' : ''} only if a data line ${kind ? `carries on from one ${kind} into part of the next` : "isn't kept to a tidy block of panels"}: in ${kind ? `whole ${kind}s` : 'tidy blocks'} ${d.each ? (count > 1 ? 'each screen' : 'this screen') : 'the biggest part'} takes ${plural(d.tidy, 'line')}.`
        )
      // An MX40 Pro past its own 20 ports is in its 40-port mode, which not every one of them has.
      const each = backup ? 2 : 1
      if (d.ports > p.can.ports && d.loads.some((x) => x.lines * each > p.can!.ports))
        checks.push(`More than ${num(Math.floor(p.can.ports / each))} lines${backup ? ' with a backup on each' : ''} takes its ${num(d.ports)}-port mode${p.can.byFibreWants ? `, which wants ${p.can.byFibreWants}` : ''}.`)
      // Its other 20 ports: said where they'd do it with fewer of them, or keep every line as it's cabled.
      if (!byFibre && p.can.byFibre && converters.length) {
        const more = drivenBy(p.can, picture, count, true, backup)
        const has = `It has ${num(p.can.byFibre)} more ports that only leave by fibre: with Fibre to the screen ticked, `
        if (more.units < d.units) checks.push(`${has}${more.units === 1 ? 'one drives' : `${num(more.units)} drive`} ${count > 1 ? 'these screens' : 'this screen'}.`)
        else if (!more.runsOn && more.laid?.down === 1 && (d.runsOn || d.laid?.down !== 1)) checks.push(`${has}every line keeps to whole columns.`)
      }
      if (backup && p.can.backupUnsaid) checks.push("Check it backs up one port with another: its maker's sheet doesn't say.")
      // One that takes in no more than an HD picture and makes it the screen's size: said where what it drives is bigger than
      // that, with the one of ours that takes a picture as big as the screen.
      const takes = p.can.takes
      const partW = Math.ceil(picture.cols / d.across) * (picture.pixelsW / picture.cols)
      const partH = Math.ceil(picture.rows / d.down) * (picture.pixelsH / picture.rows)
      if (takes && takes[0] < TAKES_4K[0] && (partW > takes[0] || partH > takes[1])) {
        const sharp = preferred(
          found.filter((x) => x.m.id !== p.m.id && !!x.d && x.d.across * x.d.down === 1 && !!x.can?.takes && x.can.takes[0] >= picture.pixelsW && x.can.takes[1] >= picture.pixelsH),
          (x) => (x.m.dryHire ? 1 : 0)
        )[0]
        const part = d.across * d.down > 1 ? 'its part of the screen' : count > 1 ? 'each screen' : 'this screen'
        checks.push(
          `It takes in a picture of ${num(takes[0])} × ${num(takes[1])} pixels at most, and scales that up to fill ${part}, which is ${num(partW)} × ${num(partH)}.${
            sharp ? ` ${nameWithLength(sharp.m)} takes one of ${num(sharp.can!.takes![0])} × ${num(sharp.can!.takes![1])}, enough to show it pixel for pixel.` : ''
          }`
        )
      }
      // Its lines leave by its maker's boxes, which the stock list isn't searched for.
      const boxes = boxWords(p.can, d)
      if (boxes) checks.push(`Its data lines leave by ${boxes} on fibre, ${num(p.can.box!.lines)} lines to a box. ${boxes.startsWith('1 ') && !p.can.box!.via ? "That isn't counted here: add it where it's" : "Those aren't counted here: add them where they're"} priced apart from the processor.`)
      const licence = licenceFor(p.can, d, picture, count)
      if (licence) checks.push(`Check it's licensed for ${millions(licence)} pixels or more: its maker sells it by the pixels it sends.`)
    }
    // Where the list has none that drives the card, or what it has takes more than one: what to hire that does it with fewer.
    const hired = !p ? toHire(null, backup) : d && d.units > 1 ? toHire({ make: p.can ? (p.can.make ?? 'NovaStar') : null, units: d.units }, backup) : { hire: [] }
    // A card none known here drives is one whose processor comes with the screen: listed as dry hire, it's offered to check.
    const listIt = card && !hired.hire.length ? ' List the one hired with it as a dry hire product in the LED Processor category, and it is offered here.' : ''
    const row: PlanRow = {
      part: 'processor',
      label: 'Processor',
      items: p ? [{ modelId: p.m.id, qty: d?.units ?? 1 }] : [],
      why: !p ? '' : p.can && picture && d ? drivenWords(p.can, d, picture, count) : 'One to drive it',
      ...(checks.length ? { check: checks.join(' ') } : {}),
      choices: found.map((x) => ({ id: x.m.id, name: nameWithLength(x.m) })),
      chosen: p?.m.id ?? null,
      ...(p
        ? {}
        : {
            none:
              (slow.length
                ? `No processor in the stock list drives this screen at ${showWords(show)}.`
                : !left.length
                  ? 'No LED processor found in the stock list.'
                  : card?.make
                    ? `No processor in the stock list drives the ${cardSaid} in this panel${sister ? `: ${leftNames} ${left.length === 1 ? 'drives' : 'drive'} only the ${sister}` : ''}.`
                    : 'No processor in the stock list drives this panel: its receiving card is of another make.') + listIt,
          }),
      ...(left.length || slow.length
        ? {
            left: {
              ids: [...left, ...slow].map((x) => x.m.id),
              why: [
                ...(left.length ? [`${leftNames} ${left.length === 1 ? "isn't" : "aren't"} offered: ${left.length === 1 ? "it doesn't" : "they don't"} drive the ${cardSaid} in this panel${sister ? `, only the ${sister}` : ''}.`] : []),
                ...(slowWhy ? [slowWhy] : []),
              ].join(' '),
            },
          }
        : {}),
      ...(hired.hire.length ? { hire: hired.hire } : {}),
    }
    // With none in the stock list, the lines are counted as the first to hire carries them.
    return { row, can: p ? p.can : hired.first?.c, driven: p ? d : (hired.first?.d ?? null) }
  }
  const drive = processors(backed)
  // As it would be with a backup on every line, for saying what that tick adds while it's off.
  const backedDrive = backed ? drive : processors(true)
  // How a screen's lines are laid: by the processor chosen, or by the planning figures where there's none we know.
  const lined: Lined | null = drive.driven ?? (picture ? plainLines(picture, count, plain) : null)
  /** Every screen's data lines; one a screen where they can't be counted. */
  const lines = lined ? lined.lines * count : count
  /** How far a data cable goes from a converter at one corner of the screen to a line that starts at the far one, in metres. */
  const reachM = f.widthM + f.heightM
  const dataRow = (): PlanRow => {
    // By fibre the cable is the short one from a converter to the first panel of its line, and a second one at the
    // processor where that has no fibre output of its own.
    const each = byFibre && !drive.can?.fibre ? 2 : 1
    const need = lines * each
    const reaches = (m: ScreenProduct) => (lengthOf(m) ?? 0) >= reachM
    const found = preferred(
      cables,
      // One whose length is known and that there are enough of, then the longest, to reach from the processor. Where the
      // fibre does the reaching, one that crosses the screen comes before one that doesn't, and the shortest of those. A
      // price only parts two of one length: a cable is picked for how far it goes.
      (m) => (lengthOf(m) === null ? 1 : 0),
      (m) => (byFibre && !reaches(m) ? 1 : 0),
      // The backups run on the same cable, so there have to be enough for both.
      (m) => enough(m.id, need * (backed ? 2 : 1)),
      (m) => (byFibre && reaches(m) ? 1 : -1) * (lengthOf(m) ?? 0),
      (m) => priced(m.id)
    )
    // The length used last time comes back for the long run only: by fibre it's the short one, whatever was used then.
    const cable = byFibre ? (found.find((m) => m.id === picks.data) ?? found[0]) : pick('data', found, (m) => m.id)
    const run = lined && picture ? laidWords(lined, picture, count) : ''
    const at = count > 1 ? 'at the screens' : 'at the screen'
    const from = !byFibre ? (drive.can?.box ? `from its ${drive.can.box.name} box to the screen` : 'from the processor to the screen') : each === 1 ? `from the converter ${at} to its first panel` : `from the processor to its converter, and from the converter ${at} to the first panel`
    const counted =
      lines === 1 ? `${each === 1 ? 'One data line,' : 'Two for the one data line:'} ${from}` : `${each === 1 ? 'One' : 'Two'} for each of the ${num(lines)} data lines${each === 1 ? ',' : ':'} ${from}${twice}`
    const checks = [
      !lined ? "The panel's pixels aren't given, so its data lines aren't counted: check how many it takes." : '',
      cable && lengthOf(cable) === null ? "Check it reaches: its length isn't on its product." : cable && byFibre && !reaches(cable) ? `Check it reaches every line from the converter: the screen is ${metresWords(f.widthM)} wide and ${metresWords(f.heightM)} tall.` : '',
    ].filter(Boolean)
    return {
      part: 'data',
      label: 'Data cables',
      items: cable ? [{ modelId: cable.id, qty: need }] : [],
      why: !lined ? (!byFibre ? 'One for each screen, from the processor.' : each === 1 ? 'One for each screen, from its converter at the screen.' : 'Two for each screen, one at each converter.') : `${counted}.${run ? ` ${run}` : ''}`,
      ...(cable && checks.length ? { check: checks.join(' ') } : {}),
      choices: found.map((m) => ({ id: m.id, name: nameWithLength(m) })),
      chosen: cable?.id ?? null,
      ...(cable ? {} : { none: 'No data cable found in the stock list.' }),
    }
  }
  /**
   * The converters and the fibre that take a processor's lines to the screen, as they would be with the lines on fibre,
   * ticked or not. With a backup the same again carries the backups, so there have to be enough of the fibre for both.
   */
  const fibreKit = (of: Pick<typeof drive, 'can' | 'driven'>, backup: boolean) => {
    const converter = pick('fibre', converters, (m) => m.id)!
    const loads = of.can && picture ? drivenBy(of.can, picture, count, true, backup).loads : ((of.driven ?? (picture ? plainLines(picture, count, plain) : null))?.loads ?? [{ units: 1, lines: count }])
    const own = of.can?.fibre
    const perFibre = Math.min(own ?? CONVERTER_LINES, CONVERTER_LINES)
    const atScreen = own ? loads.reduce((n, x) => n + x.units * Math.ceil(x.lines / perFibre), 0) : Math.ceil(loads.reduce((n, x) => n + x.units * x.lines, 0) / CONVERTER_LINES)
    const run = preferred(
      all.filter((m) => FIBRE_RUN.test(m.name) && !NOT_A_FIBRE_RUN.test(m.name) && !FIBRE_CONVERTER.test(said(m))),
      (m) => enough(m.id, atScreen * (backup ? 2 : 1)),
      (m) => -(lengthOf(m) ?? 0),
      (m) => priced(m.id)
    )[0]
    return { converter, own, perFibre, atScreen, run }
  }
  const fibreRow = (): PlanRow => {
    // The row says what ticking it adds.
    const { converter, own, perFibre, atScreen, run } = fibreKit(drive, backed)
    const checks = [
      run ? '' : 'No fibre found in the stock list to run between them: add what carries it.',
      // The converters are counted by the lines, not by the screens: one may feed more than one of them.
      count > 1 ? 'One converter may feed more than one screen: where they stand apart, check its data cables reach each, or add a converter.' : '',
    ].filter(Boolean)
    return {
      part: 'fibre',
      label: 'Fibre to the screen',
      items: [{ modelId: converter.id, qty: atScreen * (own ? 1 : 2) }, ...(run ? [{ modelId: run.id, qty: atScreen }] : [])],
      why: `In place of a long data cable for every line: ${own ? `a converter at the screen${count > 1 ? 's' : ''} for every ${num(perFibre)} data lines, each on a fibre from the processor` : `a converter at each end for every ${num(CONVERTER_LINES)} data lines, and a fibre between each pair`}${twice}.`,
      ...(checks.length ? { check: checks.join(' ') } : {}),
      choices: converters.map((m) => ({ id: m.id, name: nameWithLength(m) })),
      chosen: converter.id,
    }
  }
  /**
   * A backup on every data line: as much again of what takes the lines to the screen. It carries what it adds whether it's
   * ticked or not, counted as the screen would be with it, so the row says what ticking it adds.
   */
  const backupRow = (data: PlanRow): PlanRow => {
    const of = backedDrive
    const run: Lined | null = of.driven ?? (picture ? plainLines(picture, count, plain) : null)
    const backups = run ? run.lines * count : count
    const kit = byFibre ? fibreKit(of, true) : null
    // By fibre a second cable at the screen for every line, and one more at the processor where that has no fibre output of its own.
    const each = byFibre && !of.can?.fibre ? 2 : 1
    const items: PlanItem[] = [
      ...(data.chosen ? [{ modelId: data.chosen, qty: backups * each }] : []),
      ...(kit ? [{ modelId: kit.converter.id, qty: kit.atScreen * (kit.own ? 1 : 2) }, ...(kit.run ? [{ modelId: kit.run.id, qty: kit.atScreen }] : [])] : []),
    ]
    const to = !run ? 'each screen' : backups === 1 ? 'the data line' : `each of the ${num(backups)} data lines${count > 1 ? ` of the ${num(count)} screens` : ''}`
    // Where it's off and ticking it would change the processor, that's part of what it adds.
    const p = of.row.items[0]
    const was = drive.row.items[0]
    const changes = !backed && p && (p.modelId !== was?.modelId || p.qty !== was?.qty)
    const name = (id: string) => nameWithLength(all.find((m) => m.id === id) ?? { name: 'a processor' })
    return {
      part: 'backup',
      label: 'Backup on every data line',
      items,
      why:
        (kit
          ? `A second way to ${to}, which takes over if the first fails: from its last panel back to a second port on the processor, through ${kit.own ? 'converters' : 'converters at each end'} and fibre of its own`
          : `A second data cable for ${to}, from its last panel back to a second port on the processor, which takes over if the first feed fails`) +
        '.' +
        (changes ? ` With it the processor is ${num(p.qty)} × ${name(p.modelId)}: each line takes two of its ports.` : ''),
      choices: [],
      chosen: null,
      ...(items.length ? {} : { none: 'No data cable found in the stock list to run a backup with.' }),
    }
  }
  const distroRow = () => {
    const circuits = f.circuits === null ? null : f.circuits * count
    const found = preferred(
      all.filter((m) => DISTRO.test(m.name) && FOR_SCREENS.test(said(m))).map((m) => ({ m, ways: waysFromName(m.name) })),
      (d) => (circuits && d.ways ? Math.ceil(circuits / d.ways) : 1),
      (d) => priced(d.m.id),
      (d) => enough(d.m.id, 1),
      (d) => (d.ways ? 0 : 1)
    )
    const d = pick('distro', found, (x) => x.m.id, (x) => (circuits && x.ways ? Math.ceil(circuits / x.ways) : 1))
    const need = d?.ways && circuits ? Math.ceil(circuits / d.ways) : 1
    const row: PlanRow = {
      part: 'distro',
      label: 'Power distro',
      items: d ? [{ modelId: d.m.id, qty: need }] : [],
      why: !d ? '' : circuits && d.ways ? `${num(d.ways)} ways; ${count > 1 ? 'these screens take' : 'this screen takes'} ${plural(circuits, 'circuit')} of 16 A` : circuits ? `${plural(circuits, 'circuit')} of 16 A to feed` : 'One to feed it',
      ...(d && !circuits ? { check: "The panel's power isn't on its product, so check one is enough." } : d && !d.ways ? { check: `Check it has ${plural(circuits!, 'way')}: its name doesn't say.` } : {}),
      choices: found.map((x) => ({ id: x.m.id, name: nameWithLength(x.m) })),
      chosen: d?.m.id ?? null,
      ...(d ? {} : { none: 'No video power distro found in the stock list.' }),
    }
    return row
  }

  if (stands === 'hung') {
    // Truss across the top, the fewest lengths that reach the screen's width.
    const runOf = (x: TrussFamily) => lengthsFor(x.pieces.map((p) => p.lengthM), f.widthM)
    const across = preferred(
      families,
      (x) => (piecesOf(x, runOf(x), count).some((i) => enough(i.modelId, i.qty)) ? 1 : 0),
      (x) => (x.pieces.some((p) => priced(p.model.id)) ? 1 : 0),
      (x) => runOf(x).length
    )
    const family = pick('truss', across, (x) => x.key, (x) => runOf(x).length)
    const run = family ? runOf(family) : []
    const runM = run.reduce((n, l) => n + l, 0)
    rows.push({
      part: 'truss',
      label: 'Truss',
      items: family ? piecesOf(family, run, count) : [],
      why: family ? `${metresWords(runM)} across the top of a ${metresWords(f.widthM)} screen${twice}` : '',
      choices: across.map((x) => ({ id: x.key, name: x.name })),
      chosen: family?.key ?? null,
      ...(family ? {} : { none: 'No straight truss found in the stock list.' }),
    })
    // What hangs: the panels, their bars and the truss. Without the panel's weight there's no load to share out.
    const trussKg = family ? runM * (family.kgPerM ?? USUAL_TRUSS_KG_PER_M) : 0
    const hungKg = f.weightKg === null ? null : f.weightKg + (barsKg ?? 0) + trussKg
    const bySpacing = Math.max(2, Math.ceil(f.widthM / MOST_SPACING_M - 1e-9) + 1)
    const pointsFor = (lift: number | null) => (hungKg !== null && lift ? Math.max(bySpacing, Math.ceil(hungKg / (lift * MOTOR_SHARE) - 1e-9)) : bySpacing)
    const motors = preferred(
      all.filter((m) => MOTOR.test(m.name) && !CONTROL.test(m.name) && !NOT_A_MOTOR.test(m.name)).map((m) => ({ m, lift: liftFromName(m.name) })),
      (x) => (hungKg !== null && !x.lift ? 1 : 0),
      (x) => pointsFor(x.lift),
      (x) => priced(x.m.id),
      (x) => enough(x.m.id, pointsFor(x.lift) * count),
      (x) => x.lift ?? Infinity,
      (x) => (x.m.dryHire ? 1 : 0)
    )
    const motor = pick('motors', motors, (x) => x.m.id, (x) => (hungKg !== null && !x.lift ? Infinity : pointsFor(x.lift)))
    const points = pointsFor(motor?.lift ?? null)
    const share = hungKg === null ? null : hungKg / points
    const byWeight = points > bySpacing
    rows.push({
      part: 'motors',
      label: 'Motors',
      items: motor ? [{ modelId: motor.m.id, qty: points * count }] : [],
      why: !motor
        ? ''
        : byWeight
          ? `Weight decides: ${kg(hungKg!)} hangs, and each is kept to three quarters of its ${kg(motor.lift!)}${twice}`
          : `One every ${num(MOST_SPACING_M)} m or less across ${metresWords(f.widthM)}${share !== null ? `, about ${kg(share)} each` : ''}${twice}`,
      ...(motor && hungKg === null
        ? { check: "The panel's weight isn't on its product, so these are by spacing alone: check what they carry." }
        : motor && !motor.lift
          ? { check: `Check each lifts ${kg(share! / MOTOR_SHARE)} or more: its name doesn't say what it lifts.` }
          : {}),
      choices: motors.map((x) => ({ id: x.m.id, name: nameWithLength(x.m) })),
      chosen: motor?.m.id ?? null,
      ...(motor ? {} : { none: 'No motor found in the stock list.' }),
    })
    const controls = preferred(
      all.filter((m) => MOTOR.test(m.name) && CONTROL.test(m.name)).map((m) => ({ m, runs: waysFromName(m.name) })),
      (c) => (c.runs ? Math.ceil((points * count) / c.runs) : 1),
      (c) => (c.runs ? 0 : 1),
      (c) => priced(c.m.id),
      (c) => enough(c.m.id, 1)
    )
    const control = pick('control', controls, (x) => x.m.id, (c) => (c.runs ? Math.ceil((points * count) / c.runs) : 1))
    rows.push({
      part: 'control',
      label: 'Motor control',
      items: control ? [{ modelId: control.m.id, qty: control.runs ? Math.ceil((points * count) / control.runs) : 1 }] : [],
      why: !control ? '' : control.runs ? `Runs ${num(control.runs)} motors; there are ${num(points * count)}` : `For ${plural(points * count, 'motor')}`,
      ...(control && !control.runs ? { check: `Check it runs ${plural(points * count, 'motor')}: its name doesn't say how many.` } : {}),
      choices: controls.map((x) => ({ id: x.m.id, name: nameWithLength(x.m) })),
      chosen: control?.m.id ?? null,
      ...(control ? {} : { none: 'No motor control found in the stock list.' }),
    })
    const hangs = count > 1 ? 'Each hangs' : 'Hangs'
    how.push(
      hungKg === null
        ? `${hangs} from ${plural(points, 'point')}, one every ${num(MOST_SPACING_M)} m or less. What they carry isn't worked out: the panel's weight isn't on its product.`
        : `${hangs} from ${plural(points, 'point')}: about ${kg(hungKg)} in all, ${kg(share!)} a point if it's shared evenly.`
    )
    if (hungKg !== null) {
      if (bar && barsKg === null) working.push("The fly bars' weight isn't on their product, so it isn't counted in what hangs.")
      if (family && family.kgPerM === null) working.push(`The truss's weight isn't on its product: taken as ${num(USUAL_TRUSS_KG_PER_M, 1)} kg a metre.`)
      working.push(`No motor is asked for more than three quarters of what it lifts, since a wall's weight is never shared evenly.`)
    }
  } else {
    // Stood on the floor against truss uprights, each on its own base plate: the tipping point project's solver says how many.
    const plates = (family: TrussFamily | undefined) =>
      preferred(
        all.filter((m) => PLATE.test(m.name) && !NOT_A_TRUSS_PLATE.test(m.name)),
        // The plate made for the truss first: "H30V 1m base plate" for H30V truss.
        (m) => (family && family.key.split(' ').some((w) => w.length >= 3 && m.name.toLowerCase().includes(w)) ? 0 : 1),
        (m) => priced(m.id),
        (m) => (m.dryHire ? 1 : 0)
      )
    // The truss a base plate is made for comes first, where there's a choice of truss.
    const anyPlate = all.filter((m) => PLATE.test(m.name) && !NOT_A_TRUSS_PLATE.test(m.name))
    const upOf = (x: TrussFamily) => lengthsFor(x.pieces.map((p) => p.lengthM), f.heightM)
    const suited = preferred(
      families,
      (x) => (anyPlate.some((m) => x.key.split(' ').some((w) => w.length >= 3 && m.name.toLowerCase().includes(w))) ? 0 : 1),
      (x) => (x.pieces.some((p) => priced(p.model.id)) ? 1 : 0),
      (x) => upOf(x).length
    )
    const family = pick('truss', suited, (x) => x.key, (x) => upOf(x).length)
    const found = plates(family)
    const plate = pick('plates', found, (m) => m.id)
    const up = family ? upOf(family) : []
    const upM = up.reduce((n, l) => n + l, 0) || f.heightM
    const plateM = plate ? lengthOf(plate) : null
    const s = standsOn(
      { widthM: f.widthM, heightM: f.heightM, kgPerM2: f.weightKg === null ? null : f.weightKg / (f.widthM * f.heightM) },
      { heightM: upM, kgPerM: family?.kgPerM ?? null },
      { sizeM: plateM, kg: plate?.weightKg ?? null }
    )
    const decided =
      s.decides === 'fit'
        ? `Only ${plural(s.uprights, 'base plate')} ${s.uprights === 1 ? 'fits' : 'fit'} across ${metresWords(f.widthM)}`
        : s.decides === 'load'
          ? `Weight decides: no upright carries more than ${kg(MOST_UPRIGHT_KG)} of wall`
          : s.decides === 'stability'
            ? 'Standing up decides: this many to hold it at a safety factor of 1.5'
            : s.uprights === 1
              ? 'One behind a screen this narrow'
              : `One every ${num(MOST_SPACING_M)} m or less across ${metresWords(f.widthM)}`
    rows.push({
      part: 'truss',
      label: 'Truss uprights',
      items: family ? piecesOf(family, up, s.uprights * count) : [],
      why: family ? `${plural(s.uprights, 'upright')} of ${metresWords(upM)} behind a ${metresWords(f.heightM)} screen${twice}. ${decided}` : '',
      ...(s.squeezed
        ? { check: 'Fewer uprights than the spacing asks for: have it looked at before it is built.' }
        : s.overloaded
          ? { check: `Each upright carries more than the ${kg(MOST_UPRIGHT_KG)} of wall it's kept to: have it looked at before it is built.` }
          : {}),
      choices: suited.map((x) => ({ id: x.key, name: x.name })),
      chosen: family?.key ?? null,
      ...(family ? {} : { none: 'No straight truss found in the stock list.' }),
    })
    rows.push({
      part: 'plates',
      label: 'Base plates',
      items: plate ? [{ modelId: plate.id, qty: s.uprights * count }] : [],
      why: `One under each upright${twice}`,
      choices: found.map((m) => ({ id: m.id, name: nameWithLength(m) })),
      chosen: plate?.id ?? null,
      ...(plate ? {} : { none: 'No truss base plate found in the stock list.' }),
    })
    how.push(
      `${count > 1 ? 'Each stands' : 'Stands'} against ${s.uprights === 1 ? 'one truss upright on a base plate' : `${num(s.uprights)} truss uprights, ${metresWords(Math.round(s.spacingM! * 100) / 100)} apart, each on a base plate`}.`
    )
    if (f.weightKg === null) how.push("Whether it stands safely isn't worked out: the panel's weight isn't on its product.")
    else if (s.safe === false && s.ballastKg && Number.isFinite(s.ballastKg)) warns.push(`Wants about ${kg(Math.ceil(s.ballastKg / 5) * 5)} of ballast on each base plate to stand safely, even indoors.`)
    else if (s.safe === false) warns.push('It does not stand safely on its own as worked out here: it wants ballast or bracing, and a proper look.')
    else if (s.windMs === null) how.push("Stands without ballast indoors. The wind it holds to isn't worked out: the base plate's weight isn't on its product.")
    else if (!Number.isFinite(s.windMs)) how.push('Stands without ballast indoors.')
    else {
      const b = LedWall.beaufort(s.windMs)
      how.push(`Stands without ballast indoors. Outdoors it holds to a wind of about ${num(Math.floor(s.windMs))} m/s (${num(Math.floor(s.windMs * 3.6))} km/h, ${(LedWall.BEAUFORT_NAMES[b] ?? '').toLowerCase()}) before it wants ballast.`)
    }
    if (f.weightKg !== null) {
      working.push(`Worked out with the tipping point solver at a safety factor of ${num(SAFETY, 1)}: the wall on the front of the uprights, no upright carrying more than ${kg(MOST_UPRIGHT_KG)}.`)
      if (family && family.kgPerM === null) working.push(`The truss's weight isn't on its product: taken as ${num(USUAL_TRUSS_KG_PER_M, 1)} kg a metre.`)
      if (plate && plateM === null) working.push(`The base plate's size isn't in its name: taken as ${metresWords(USUAL_PLATE_M)} square.`)
    }
  }

  const data = dataRow()
  const fibre = converters.length ? fibreRow() : null
  const distro = distroRow()
  rows.push(drive.row, data, ...(fibre ? [fibre] : []), backupRow(data), distro)
  const named = (id: string | null | undefined) => all.find((m) => m.id === id)
  const distroOf = named(distro.chosen)
  const wires: PlanWires = {
    cols: f.cols,
    rows: f.rows,
    count,
    stands,
    picture: picture ? { pixelsW: picture.pixelsW, pixelsH: picture.pixelsH } : null,
    can: drive.can ?? null,
    show,
    perLine: drive.can?.line ?? plain,
    processor: named(drive.row.chosen) ? nameWithLength(named(drive.row.chosen)!) : (drive.row.hire?.[0]?.name ?? null),
    byFibre,
    converter: byFibre && named(fibre?.chosen) ? nameWithLength(named(fibre?.chosen)!) : null,
    backed,
    panelW: panel.powerW || null,
    distro: distroOf ? { name: nameWithLength(distroOf), qty: distro.items[0]?.qty ?? 1, ways: waysFromName(distroOf.name) } : null,
  }
  if (every.length)
    working.push(
      `A processor drives only its own maker's receiving cards${
        !card
          ? `, and NovaStar's MX and KU processors only ${COEX_CARDS_SAID}. This panel's ${cardGiven ? "isn't one known here" : "isn't given"}, so every processor is offered.`
          : card.make === 'NovaStar'
            ? `, and this panel's is NovaStar's. Its MX and KU processors drive only ${COEX_CARDS_SAID}; its others drive every NovaStar card.`
            : card.make
              ? `, and this panel's is ${card.make}'s.`
              : ', and this panel has one of a make not known here.'
      }`
    )
  if (lined)
    working.push(
      `A data line is counted at ${num(drive.can?.line ?? plain)} pixels, for ${showWords(show)}, ${
        lined.runsOn
          ? "by its panels' own pixels: this processor doesn't ask for a line to be a tidy block of panels."
          : 'as a tidy block of whole panels: whole columns, cut shorter only where a column is more than one line carries or that saves a processor.'
      }`
    )
  // At another frame rate or colour depth (ADR 0213): whose sum that figure is.
  if (lined && !usualShow(show))
    working.push(
      drive.can?.coex
        ? `That is NovaStar's own sum for its MX and KU range: a line's pixels × ${num(Math.round(COEX_LINE_BITS / (drive.can.line ?? 1) / show.hz))} bits × ${num(show.hz)} Hz, under 95% of a gigabit.${
            show.bits !== 10 ? '' : card?.deep ? " This panel's card takes 10-bit colour in 32 bits a pixel." : ` In 10-bit colour a pixel takes 48 bits ${card ? "on this panel's card" : "where the panel's card isn't given"}: an A10s Pro or an A8s Pro takes it in 32.`
          }`
        : drive.can?.make === 'Brompton'
          ? "That is Brompton's own sum for a Tessera port: 252 million, over the frame rate times the bits a colour."
          : drive.can?.deepLine && show.bits > 8 && show.hz <= 60
            ? "That is what this processor's own sheet gives a line in 10-bit or 12-bit colour."
            : `Where a maker's figures for a frame rate or a colour depth weren't read, a line is counted by a rule of thumb: ${num(DEEP_PORT_PIXELS)} pixels of every ${num(PORT_PIXELS)} in colour deeper than 8-bit, as NovaStar gives for its NovaPro UHD Jr, as much less as the frame rate is faster than 60 Hz, and no more at a slower one.`
    )
  if (lined && picture && drive.can?.thin && picture.pixelsW / picture.cols < drive.can.thin)
    working.push(`This processor counts a panel narrower than ${num(drive.can.thin)} pixels as ${num(drive.can.thin)} wide, so each of these takes more of a line than its own ${num(picture.pixelsW / picture.cols)}.`)
  if (drive.row.hire?.length)
    working.push("What to hire is the fewest of a processor known here by its maker's sheet that drive this screen, and the smallest of those: check it with whoever supplies it.")
  if (theirs && convertersHeld.length) working.push(`Fibre to the screen isn't offered: a fibre converter in the stock list is taken as NovaStar's, and this panel's receiving card is ${card!.make}'s.`)
  if (byFibre) {
    working.push(`A fibre converter is taken to carry ${num(CONVERTER_LINES)} data lines, as NovaStar's CVT10 Pro does. The converters and the fibre between them have to be of one kind: single-mode with single-mode.`)
    working.push(`The data cable offered is the shortest that reaches the far corner of the screen from a converter at one end: ${metresWords(reachM)} or more.`)
  }
  if (backed)
    working.push(
      `A backup is a second port for every data line: the line runs through its panels and back into it, so a processor carries half as many lines.${
        byFibre ? ' The backups go through converters and fibre of their own, so that losing one converter or one fibre leaves every line fed.' : ''
      }`
    )
  if (f.circuits !== null) working.push(`Power is counted in 16 A circuits loaded to four fifths, ${num(Math.round(CIRCUIT_W))} W each.`)
  working.push('The links between panels, mains cables, slings and shackles are not counted: add what the job takes as kit.')
  return { facts: f, lines: lined?.lines ?? null, rows, stands: how, warns, working, wires }
}

const millions = (pixels: number) => (pixels < 1_000_000 ? num(pixels) : `${num(Math.floor(pixels / 1_000) / 1_000, 3)} million`)

/** A screen as a processor sees it: its panels across and down, and its picture in pixels. */
interface Picture {
  cols: number
  rows: number
  pixelsW: number
  pixelsH: number
}

type Limit = 'width' | 'height' | 'pixels' | 'ports'

/**
 * How data lines are laid as a screen is cabled: each line a tidy block of whole panels, `across` blocks by `down`, none
 * bigger than `colsEach` by `rowsEach`. One block down is whole columns; one across is whole rows.
 */
interface Laid {
  lines: number
  across: number
  down: number
  colsEach: number
  rowsEach: number
}

/**
 * The tidy ways to lay a screen's lines, the one a crew reaches for first: whole columns, as many to a line as it
 * carries; then the columns cut in two, in three and so on, each kept only where it takes fewer lines than every way
 * before it. So the last is the fewest lines tidy blocks come to. `panel` is the pixels one panel takes of a line that
 * carries `perLine`. None where one panel alone is more than a line carries.
 */
function tidyWays(cols: number, rows: number, panel: number, perLine: number): Laid[] {
  const ways: Laid[] = []
  for (let down = 1; down <= rows; down++) {
    const tall = Math.ceil(rows / down)
    const wide = Math.min(cols, Math.floor(perLine / (tall * panel)))
    if (wide < 1) continue
    const across = Math.ceil(cols / wide)
    if (!ways.length || across * down < ways.at(-1)!.lines) ways.push({ lines: across * down, across, down, colsEach: Math.ceil(cols / across), rowsEach: tall })
    // One block across: cutting it further only adds lines.
    if (across === 1) break
  }
  return ways
}

/** The data lines a screen, or a part of one, takes from a processor: by the planning figures where there's none to go by. */
interface Lines {
  /** The tidy ways to lay them, whole columns first and the fewest lines last. */
  ways: Laid[]
  /** The fewest lines tidy blocks come to; by pixels alone where there's no tidy way. */
  tidy: number
  /** The fewest it can take: fewer than `tidy` only from a processor whose lines needn't be tidy blocks. */
  fewest: number
  /** The panels one line carries where it needn't be a tidy block; none where it must. */
  runEach: number
}

function linesFor(can: Pick<Drives, 'line' | 'thin' | 'runsOn'> | undefined, cols: number, rows: number, panelW: number, panelH: number): Lines {
  const perLine = can?.line ?? PORT_PIXELS
  // What one panel takes of a line: its own pixels, and where its maker counts a narrow panel wider, as that wide. NovaStar
  // writes its rule for "each rectangular load area" on a port and doesn't say whether two narrow columns side by side make
  // one: each panel is taken as its own, which never counts fewer lines than the screen needs.
  const panel = Math.max(panelW, can?.thin ?? 0) * panelH
  const ways = tidyWays(cols, rows, panel, perLine)
  const tidy = ways.at(-1)?.lines ?? Math.ceil((cols * rows * panel) / perLine)
  const runEach = can?.runsOn ? Math.floor(perLine / panel) : 0
  return { ways, tidy, fewest: runEach >= 1 ? Math.min(tidy, Math.ceil((cols * rows) / runEach)) : tidy, runEach }
}

/**
 * Every way a screen's lines can be laid, in the order they're tried: the tidy ways, then, where a line needn't be a
 * tidy block, lines that carry on from one column into part of the next.
 */
function waysToLay(l: Lines): { lines: number; laid: Laid | null; runsOn: boolean }[] {
  const tidy = l.ways.length ? l.ways.map((w) => ({ lines: w.lines, laid: w as Laid | null, runsOn: false })) : [{ lines: l.tidy, laid: null, runsOn: false }]
  return [...tidy, { lines: l.fewest, laid: l.ways.at(-1) ?? null, runsOn: true }]
}

/** The first of a processor's limits that a screen, or a part of one, breaks; null where one drives it from so many ports. */
function breaks(can: Drives, cols: number, rows: number, panelW: number, panelH: number, ports: number): Limit | null {
  const w = cols * panelW
  const h = rows * panelH
  if (can.widest !== undefined && w > can.widest) return 'width'
  if (can.tallest !== undefined && h > can.tallest) return 'height'
  if (w * h > can.pixels) return 'pixels'
  return linesFor(can, cols, rows, panelW, panelH).fewest > ports ? 'ports' : null
}

/** How a processor drives the screens asked for. */
interface Driven {
  /** How many of it that takes. */
  units: number
  /** How many of the screens one drives; none where a screen is more than one drives, and is split between `across` by `down` of them. */
  each: number
  across: number
  down: number
  /** The limit that makes it more than one. `room`: its picture has no room for another screen beside or under the first. */
  by: Limit | 'room' | null
  /** The ports counted on one: with those that only leave by fibre, where the lines go by fibre. */
  ports: number
  /** Every line has a backup, which takes a second of those ports. */
  backed: boolean
  /** The data lines one screen takes from it, over all its parts where it's split. */
  lines: number
  /**
   * How those lines are laid as cabled: one screen's, or its biggest part's. In whole columns where that takes no more
   * of the processor, else the columns cut in as few as do. Null where one panel alone is more than a line carries.
   */
  laid: Laid | null
  /**
   * The lines only fit its ports where a line needn't be a tidy block, and carries on from one column into part of the
   * next. `tidy` is what a screen, or its biggest part, takes in tidy blocks, and `runEach` the panels on a line that
   * carries on.
   */
  runsOn: boolean
  tidy: number
  runEach: number
  /** Its units by the data lines each carries, for what takes them to the screen. */
  loads: { units: number; lines: number }[]
}

/** What the data cables and the fibre are counted from: how one screen's lines are laid, and what each unit carries. */
type Lined = Pick<Driven, 'lines' | 'laid' | 'runsOn' | 'runEach' | 'across' | 'down' | 'loads'>

/** A screen's lines by the planning figures, where there's no processor we know to count them by. */
function plainLines(s: Picture, count: number, perLine: number): Lined {
  const way = waysToLay(linesFor({ line: perLine }, s.cols, s.rows, s.pixelsW / s.cols, s.pixelsH / s.rows))[0]!
  return { lines: way.lines, laid: way.laid, runsOn: false, runEach: 0, across: 1, down: 1, loads: [{ units: 1, lines: way.lines * count }] }
}

/**
 * How many of a processor drive the screens, and the limit that decides it. One drives as many screens as its pixels,
 * its ports and the room in its picture allow. A screen that is more than one drives (too wide, too tall, too many
 * pixels, too many lines) is split into the fewest parts that each fit one, side by side before one above another, in
 * whole panels. The lines are counted as they're cabled, in whole columns, unless cutting the columns shorter is what
 * makes them fit, or fit fewer of it. By fibre they're counted against the ports that only leave that way too. With a
 * backup every line takes a second port, so one carries half as many lines.
 */
function drivenBy(can: Drives, s: Picture, count: number, byFibre: boolean, backed = false): Driven {
  const ports = portsOf(can, byFibre)
  /** The lines one carries. */
  const carries = carriedBy(ports, backed)
  const panelW = s.pixelsW / s.cols
  const panelH = s.pixelsH / s.rows
  const whole = breaks(can, s.cols, s.rows, panelW, panelH, carries)
  if (!whole) {
    const { units, each, by, way, l } = wholeScreens(can, s, count, carries)
    return {
      units,
      each,
      across: 1,
      down: 1,
      by: each >= count ? null : by,
      ports,
      backed,
      lines: way.lines,
      laid: way.laid,
      runsOn: way.runsOn,
      tidy: l.tidy,
      runEach: l.runEach,
      loads: [...(units > 1 ? [{ units: units - 1, lines: each * way.lines }] : []), { units: 1, lines: (count - (units - 1) * each) * way.lines }],
    }
  }
  const best = splitFor(can, s, carries)
  const loads: Driven['loads'] = []
  let lines = 0
  let runsOn = false
  for (const [rows, tall] of sharedOut(s.rows, best.down))
    for (const [cols, wide] of sharedOut(s.cols, best.across)) {
      const { way } = partWay(can, cols, rows, panelW, panelH, carries)
      runsOn ||= way.runsOn
      lines += way.lines * wide * tall
      loads.push({ units: wide * tall * count, lines: way.lines })
    }
  const most = partWay(can, Math.ceil(s.cols / best.across), Math.ceil(s.rows / best.down), panelW, panelH, carries)
  return { units: best.across * best.down * count, each: 0, across: best.across, down: best.down, by: whole, ports, backed, lines, laid: most.way.laid, runsOn, tidy: most.l.tidy, runEach: most.l.runEach, loads }
}

/** One way of laying a screen's lines. */
type Way = ReturnType<typeof waysToLay>[number]

/** The ports counted on a processor: with those that only leave by fibre, where the lines go by fibre. */
const portsOf = (can: Drives, byFibre: boolean) => can.ports + (byFibre ? (can.byFibre ?? 0) : 0)

/** It has a single port for its data lines, by cable or by fibre: so no second one for a backup to go back into. */
const onePort = (can: Drives) => can.ports + (can.byFibre ?? 0) < 2

/** The lines a processor carries from so many ports: half of them where every line has a backup. */
const carriedBy = (ports: number, backed: boolean) => (backed ? Math.max(1, Math.floor(ports / 2)) : ports)

/** So many panels shared between so many parts as evenly as they go: each size of part, and how many parts are that size. */
const sharedOut = (panels: number, parts: number): [size: number, parts: number][] => {
  const size = Math.floor(panels / parts)
  const over = panels % parts
  return [...(over ? [[size + 1, over] as [number, number]] : []), [size, parts - over]]
}

/** The same, part by part: the bigger first. */
const sizesOf = (panels: number, parts: number) => sharedOut(panels, parts).flatMap(([size, n]) => Array<number>(n).fill(size))

/**
 * A processor that drives a whole screen: how many screens each of it drives, the way their lines are laid (the first
 * that takes no more of the processor than the fewest lines would), and how many of it that makes.
 */
function wholeScreens(can: Drives, s: Picture, count: number, carries: number): { units: number; each: number; by: Driven['by']; way: Way; l: Lines } {
  const pixels = s.pixelsW * s.pixelsH
  const l = linesFor(can, s.cols, s.rows, s.pixelsW / s.cols, s.pixelsH / s.rows)
  const room = (can.widest === undefined ? Infinity : Math.floor(can.widest / s.pixelsW)) * (can.tallest === undefined ? Infinity : Math.floor(can.tallest / s.pixelsH))
  /** How many screens one drives at so many lines each, and the limit that stops it there. */
  const eachAt = (lines: number) => {
    const limits: [number, Driven['by']][] = [
      [Math.floor(can.pixels / pixels), 'pixels'],
      [Math.floor(carries / lines), 'ports'],
      [room, 'room'],
    ]
    return limits.reduce((least, x) => (x[0] < least[0] ? x : least))
  }
  const units = Math.ceil(count / eachAt(l.fewest)[0])
  const way = waysToLay(l).find((w) => eachAt(w.lines)[0] >= 1 && Math.ceil(count / eachAt(w.lines)[0]) === units)!
  const [each, by] = eachAt(way.lines)
  return { units, each, by, way, l }
}

/** The fewest parts a screen that is more than one processor drives is split into: side by side before one above another, in whole panels. */
function splitFor(can: Drives, s: Picture, carries: number): { across: number; down: number } {
  const panelW = s.pixelsW / s.cols
  const panelH = s.pixelsH / s.rows
  let best = { across: s.cols, down: s.rows }
  for (let down = 1; down <= s.rows; down++)
    for (let across = 1; across <= s.cols && across * down < best.across * best.down; across++)
      if (!breaks(can, Math.ceil(s.cols / across), Math.ceil(s.rows / down), panelW, panelH, carries)) {
        best = { across, down }
        break
      }
  return best
}

/** How one part of a split screen is laid: the first way whose lines one processor carries. */
function partWay(can: Drives, cols: number, rows: number, panelW: number, panelH: number, carries: number): { way: Way; l: Lines } {
  const l = linesFor(can, cols, rows, panelW, panelH)
  const ways = waysToLay(l)
  return { way: ways.find((w) => w.lines <= carries) ?? ways.at(-1)!, l }
}

/** An edge of the screen that a run starts at. */
type Edge = Exclude<CabledFrom, 'fewest'>

const upright = (from: Edge): from is 'top' | 'bottom' => from === 'top' || from === 'bottom'

/** The side a run starts at where nobody asks for one: column 1's, the audience's left, which from behind is the right. */
const USUAL_SIDE = 'right' satisfies Edge

/**
 * The corner a run from an edge starts at. From the top or the bottom it is the block's first column, the audience's
 * left; from a side it is the top. `first` is that first column's end: from behind, the right.
 */
const cornerOf = (from: Edge) => ({ top: from !== 'bottom', first: from !== 'left' })

/**
 * The panels of a block in the order a cable runs through them, from the corner it starts at. Along its columns:
 * through the first from that end to the far one, back through the next, and so on. Along its rows: through the row
 * at that end, back through the next one in.
 */
function snake(col: number, row: number, cols: number, rows: number, at: { top: boolean; first: boolean }, along: 'columns' | 'rows'): PanelAt[] {
  const out: PanelAt[] = []
  /** The columns and the rows in turn from the corner. */
  const c = (i: number) => (at.first ? col + i : col + cols - 1 - i)
  const r = (i: number) => (at.top ? row + i : row + rows - 1 - i)
  if (along === 'columns') for (let x = 0; x < cols; x++) for (let i = 0; i < rows; i++) out.push([c(x), r(x % 2 ? rows - 1 - i : i)])
  else for (let y = 0; y < rows; y++) for (let i = 0; i < cols; i++) out.push([c(y % 2 ? cols - 1 - i : i), r(y)])
  return out
}

/** A run cut into so many lengths as evenly as they go, the longer first. */
function cut<T>(run: readonly T[], parts: number): T[][] {
  const out: T[][] = []
  let at = 0
  for (const size of sizesOf(run.length, parts)) {
    out.push(run.slice(at, at + size))
    at += size
  }
  return out
}

/** A part of a screen that one processor drives: all of it, unless the screen is more than one drives. */
interface Block {
  col: number
  row: number
  cols: number
  rows: number
}

/** A part's lines where a line needn't be a tidy block: one run from an edge, along the columns or the rows, cut where a line is full. */
function runOn(p: Block, runEach: number, from: Edge): PanelAt[][] {
  const run = snake(p.col, p.row, p.cols, p.rows, cornerOf(from), upright(from) ? 'columns' : 'rows')
  return Array.from({ length: Math.ceil(run.length / runEach) }, (_, i) => run.slice(i * runEach, (i + 1) * runEach))
}

/**
 * One part's data lines from the top or the bottom, each with its panels in the order the cable runs. Tidy blocks are
 * numbered from the end the screen is fed at and, across it, from the audience's left. A block runs along its columns,
 * and a line of whole rows along those where it is wider than it's tall. Lines that needn't be tidy blocks are one run
 * along the columns, cut where a line is full.
 */
function linesLaid(p: Block, way: Way, runEach: number, fed: 'top' | 'bottom'): PanelAt[][] {
  // Only where that is the count the plan took: a way of last resort is laid in its tidy blocks.
  if (way.runsOn && runEach >= 1 && Math.ceil((p.cols * p.rows) / runEach) === way.lines) return runOn(p, runEach, fed)
  if (!way.laid) return []
  const widths = sizesOf(p.cols, way.laid.across)
  const heights = sizesOf(p.rows, way.laid.down)
  const out: PanelAt[][] = []
  // The band at the fed end first: its blocks from the audience's left.
  let down = 0
  for (const tall of heights) {
    const row = fed === 'top' ? p.row + down : p.row + p.rows - down - tall
    let col = p.col
    for (const wide of widths) {
      // A line of whole rows runs along them where that is its longer side, as its cable would.
      out.push(snake(col, row, wide, tall, cornerOf(fed), way.laid.across === 1 && way.laid.down > 1 && wide > tall ? 'rows' : 'columns'))
      col += wide
    }
    down += tall
  }
  return out
}

/**
 * The tidy ways to lay a part's lines from a side: `tidyWays` with the screen turned on its side, so whole rows first,
 * as many to a line as it carries, then the rows cut in two and so on, and the fewest lines last. Not the rows cut so
 * short that each line is whole columns taller than they're wide: that is cabled from the top or the bottom, and no way
 * from a side.
 */
function tidyAcross(can: Pick<Drives, 'line' | 'thin'>, cols: number, rows: number, panelW: number, panelH: number): Laid[] {
  const panel = Math.max(panelW, can.thin ?? 0) * panelH
  return tidyWays(rows, cols, panel, can.line ?? PORT_PIXELS)
    .map((t) => ({ lines: t.lines, across: t.down, down: t.across, colsEach: t.rowsEach, rowsEach: t.colsEach }))
    .filter((t) => t.across === 1 || t.down > 1 || t.colsEach >= t.rowsEach)
}

/**
 * One part's data lines from a side, in tidy blocks: `linesLaid` turned on its side. Blocks are numbered from the side
 * the screen is fed at and, down it, from the top, and each runs along its rows.
 */
function linesAcross(p: Block, laid: Laid, from: 'left' | 'right'): PanelAt[][] {
  const widths = sizesOf(p.cols, laid.across)
  const heights = sizesOf(p.rows, laid.down)
  const out: PanelAt[][] = []
  // The strip at the fed side first: its blocks from the top. The right, from behind, is the part's first column.
  let across = 0
  for (const wide of widths) {
    const col = from === 'right' ? p.col + across : p.col + p.cols - across - wide
    let row = p.row
    for (const tall of heights) {
      out.push(snake(col, row, wide, tall, cornerOf(from), 'rows'))
      row += tall
    }
    across += wide
  }
  return out
}

/** Whether every run is whole columns of a screen, or whole rows: all of each one it touches. The one asked first is said where both are so. */
function wholeOf(runs: readonly (readonly PanelAt[])[], cols: number, rows: number, first: 'columns' | 'rows'): 'columns' | 'rows' | null {
  const all = (of: 'columns' | 'rows') => {
    const long = of === 'columns' ? rows : cols
    return runs.every((run) => run.length % long === 0 && new Set(run.map((p) => p[of === 'columns' ? 0 : 1])).size === run.length / long)
  }
  const second = first === 'columns' ? 'rows' : 'columns'
  return all(first) ? first : all(second) ? second : null
}

/**
 * The crew's wiring plan (ADR 0212, and its ways of cabling ADR 0214): every screen's data lines and power circuits,
 * each with the panels it takes in the order its cable runs, laid out by the figures the plan counted with. It is a
 * first pass to cable from, as the plan is a first pass to quote from.
 *
 * A run starts at the edge it is cabled from and ends on an edge of the screen wherever the kit on the quote carries it
 * that way. The data lines are laid as the builder counted them, from the end the cables come from: the top of a hung
 * screen, the bottom of a ground-stacked one. Where that leaves a line starting further in or ending off an edge, and
 * from a side none does in no more lines, they're laid from the side. A power circuit takes whole columns from that end
 * where a column fits one and the distro has the ways, else whole rows from a side likewise, and else the fewest
 * circuits carry on from one column into the next. `ask` lays either another way: from any edge, or in the fewest runs.
 *
 * A line's port is its number on its own processor. A backup goes back into a second port: by fibre the same port in
 * the second half of the processor's, so the backups ride converters and fibres of their own; otherwise the next ports
 * after the lines, so no port, and no box of the maker's, is left idle between them.
 */
export function screenWiring(w: PlanWires, ask: WiringAsk = {}): ScreenWiring {
  const screens: WiredScreen[] = Array.from({ length: w.count }, () => ({ parts: [], circuits: [] }))
  /** The end a screen's cables come from. */
  const usualEnd = w.stands === 'ground' ? 'bottom' : 'top'
  const onEdge = ([c, r]: PanelAt) => c === 0 || c === w.cols - 1 || r === 0 || r === w.rows - 1
  /** How many of some runs' ends, the first panel and the last, are off the screen's edge. */
  const endsOff = (runs: readonly PanelAt[][]) => runs.reduce((n, run) => n + (run.length ? Number(!onEdge(run[0]!)) + Number(!onEdge(run.at(-1)!)) : 0), 0)
  /** What a plan says of where its runs start and end: how many have an end off the edge, and how many cabled from an edge start further in than it. */
  const edges = (runs: readonly PanelAt[][], from: CabledFrom): Pick<Cabled, 'off' | 'startsIn'> => ({
    off: runs.filter((run) => run.length && !(onEdge(run[0]!) && onEdge(run.at(-1)!))).length,
    startsIn: from === 'fewest' ? 0 : runs.filter(([first]) => first && (upright(from) ? first[1] !== (from === 'top' ? 0 : w.rows - 1) : first[0] !== (from === 'right' ? 0 : w.cols - 1))).length,
  })
  let units = 0
  let data: Cabled | null = null
  if (w.picture) {
    const s: Picture = { cols: w.cols, rows: w.rows, ...w.picture }
    const panelW = s.pixelsW / s.cols
    const panelH = s.pixelsH / s.rows
    const can = w.can
    const carries = can ? carriedBy(portsOf(can, w.byFibre), w.backed) : Infinity
    // A processor with a single port has no second one for a backup to go back into: none is drawn, and the plan says so.
    const backed = w.backed && !(can && onePort(can))
    /** One screen's parts, every screen alike: the way each part's lines were counted, and the ports its processor has for them. */
    const parts: (Block & { way: Way; l: Lines; ports: number })[] = []
    /** The processor that drives each part of each screen. */
    const unitOf: number[][] = []
    if (!can || !breaks(can, s.cols, s.rows, panelW, panelH, carries)) {
      // With no processor to go by the lines are laid by the planning figure, and numbered on from one screen to the next.
      const one = can ? wholeScreens(can, s, w.count, carries) : null
      const l = one?.l ?? linesFor({ line: w.perLine }, s.cols, s.rows, panelW, panelH)
      const way = one?.way ?? waysToLay(l)[0]!
      const each = one?.each ?? w.count
      units = one?.units ?? 1
      // One processor's ports are shared between the screens it drives: as many as it can, or all there are.
      parts.push({ col: 0, row: 0, cols: s.cols, rows: s.rows, way, l, ports: Math.floor(carries / Math.min(each, w.count)) })
      for (let i = 0; i < w.count; i++) unitOf.push([Math.floor(i / each) + 1])
    } else {
      const best = splitFor(can, s, carries)
      const widths = sizesOf(s.cols, best.across)
      const heights = sizesOf(s.rows, best.down)
      units = widths.length * heights.length * w.count
      let row = 0
      for (const tall of heights) {
        let col = 0
        for (const wide of widths) {
          parts.push({ col, row, cols: wide, rows: tall, ...partWay(can, wide, tall, panelW, panelH, carries), ports: carries })
          col += wide
        }
        row += tall
      }
      for (let i = 0; i < w.count; i++) unitOf.push(parts.map((_, j) => i * parts.length + j + 1))
    }
    /** The tidy ways to lay each part's lines from a side. */
    const sides = parts.map((p) => tidyAcross(can ?? { line: w.perLine }, p.cols, p.rows, panelW, panelH))
    /** The lines a part takes where a line needn't be a tidy block; none where it must. */
    const running = (p: (typeof parts)[number]) => (p.l.runEach >= 1 ? Math.ceil((p.cols * p.rows) / p.l.runEach) : Infinity)
    /**
     * A part's lines in the fewest it takes, whichever way they then go. Of the ways that are the fewest it is the one
     * with the fewest ends off an edge of the screen, each part from whichever edge that is: so the two halves of a
     * screen that two processors drive are each cabled from their own side. Between ways alike in both, the usual end
     * comes before the usual side, and those before the far side and the far end.
     */
    const inFewest = (p: (typeof parts)[number], j: number): PanelAt[][] => {
      const tidy = p.l.ways.at(-1)
      const side = sides[j]!.at(-1)
      const onward = (from: Edge) => (p.l.runEach >= 1 ? [runOn(p, p.l.runEach, from)] : [])
      const ways = ([usualEnd, USUAL_SIDE, 'left', usualEnd === 'top' ? 'bottom' : 'top'] as const)
        .flatMap((from) =>
          upright(from)
            ? [linesLaid(p, p.way, p.l.runEach, from), ...(tidy ? [linesLaid(p, { lines: tidy.lines, laid: tidy, runsOn: false }, 0, from)] : []), ...onward(from)]
            : [...(side ? [linesAcross(p, side, from)] : []), ...onward(from)]
        )
        .filter((runs) => runs.length)
      return preferred(ways, (runs) => runs.length, endsOff)[0] ?? []
    }
    /** One screen's lines, part by part, cabled a way. Null where a part can't be: its processor hasn't the ports. */
    const layAs = (from: CabledFrom): PanelAt[][][] | null => {
      const out: PanelAt[][][] = []
      for (const [j, p] of parts.entries()) {
        if (from === 'fewest') out.push(inFewest(p, j))
        else if (upright(from)) out.push(linesLaid(p, p.way, p.l.runEach, from))
        else {
          // From a side: the first tidy way its processor has the ports for, whole rows before the rows cut shorter; then,
          // where a line needn't be a tidy block, one run along the rows.
          const side = sides[j]!.find((x) => x.lines <= p.ports)
          if (side) out.push(linesAcross(p, side, from))
          else if (running(p) <= p.ports) out.push(runOn(p, p.l.runEach, from))
          else return null
        }
      }
      return out
    }
    const total = (runs: readonly PanelAt[][][]) => runs.reduce((n, r) => n + r.length, 0)
    const counted = layAs(usualEnd)!
    /** What a plan would rather not have: the lines that don't start at the edge they're cabled from, or have an end off the screen's edge. */
    const astray = (runs: readonly PanelAt[][][], from: CabledFrom) => {
      const e = edges(runs.flat(), from)
      return e.off + e.startsIn
    }
    let suggested: CabledFrom = usualEnd
    if (astray(counted, usualEnd)) {
      const side = layAs(USUAL_SIDE)
      if (side && !astray(side, USUAL_SIDE) && total(side) <= total(counted)) suggested = USUAL_SIDE
    }
    const asked = ask.data ?? suggested
    const tried = layAs(asked)
    const from = tried ? asked : suggested
    const drawn = tried ?? layAs(suggested)!
    /** The lines each processor carries, and the lines on the processors before it. */
    const onUnit = new Map<number, number>()
    unitOf.forEach((of) => of.forEach((unit, j) => onUnit.set(unit, (onUnit.get(unit) ?? 0) + drawn[j]!.length)))
    const beforeUnit = new Map<number, number>()
    let sofar = 0
    for (let u = 1; u <= units; u++) {
      beforeUnit.set(u, sofar)
      sofar += onUnit.get(u) ?? 0
    }
    // By fibre a converter carries ten lines: one on each of the processor's own fibres where it has them, and else the
    // lines of every processor in turn, as the plan counts the converters.
    const own = can?.fibre
    const perFibre = Math.min(own ?? CONVERTER_LINES, CONVERTER_LINES)
    const convertersBefore = new Map<number, number>()
    let boxes = 0
    for (let u = 1; u <= units; u++) {
      convertersBefore.set(u, boxes)
      boxes += Math.ceil((onUnit.get(u) ?? 0) / perFibre)
    }
    const boxOf = (unit: number, port: number): WiredBox | undefined => {
      if (w.byFibre) {
        if (own) return { n: convertersBefore.get(unit)! + Math.ceil(port / perFibre), out: ((port - 1) % perFibre) + 1 }
        const line = beforeUnit.get(unit)! + port
        return { n: Math.ceil(line / CONVERTER_LINES), out: ((line - 1) % CONVERTER_LINES) + 1 }
      }
      return can?.box ? { n: Math.ceil(port / can.box.lines), out: ((port - 1) % can.box.lines) + 1 } : undefined
    }
    /** The last port taken on each processor: its lines number on from one of its screens to the next. */
    const taken = new Map<number, number>()
    unitOf.forEach((of, i) =>
      of.forEach((unit, j) => {
        const p = parts[j]!
        const lines = drawn[j]!.map((panels): WiredLine => {
          const port = (taken.get(unit) ?? 0) + 1
          taken.set(unit, port)
          const box = boxOf(unit, port)
          if (!backed) return { port, ...(box ? { box } : {}), panels }
          // By fibre the backup's port is the same one in the second half, and its converter the same one of a second set.
          const back = w.byFibre && Number.isFinite(carries) ? port + carries : (onUnit.get(unit) ?? 0) + port
          const backBox = w.byFibre ? box : boxOf(unit, back)
          return { port, back, ...(box ? { box } : {}), ...(backBox ? { backBox } : {}), panels }
        })
        screens[i]!.parts.push({ unit, col: p.col, row: p.row, cols: p.cols, rows: p.rows, lines })
      })
    )
    if (drawn.every((runs) => runs.length)) {
      /** What one screen would take from the side that was asked for: the fewest its lines come to that way. */
      const wanted = parts.reduce((n, p, j) => n + Math.min(sides[j]!.at(-1)?.lines ?? Infinity, running(p)), 0)
      data = {
        from,
        suggested,
        runs: total(drawn),
        counted: total(counted),
        whole: wholeOf(drawn.flat(), w.cols, w.rows, from === 'left' || from === 'right' ? 'rows' : 'columns'),
        ...edges(drawn.flat(), from),
        ...(tried ? {} : { cant: { from: asked, runs: Number.isFinite(wanted) ? wanted : 0 } }),
      }
    }
  }
  let power: Cabled | null = null
  let circuitsOver = 0
  let waysShort = 0
  if (w.panelW) {
    const panels = w.cols * w.rows
    const perCircuit = Math.max(1, Math.floor(CIRCUIT_W / w.panelW))
    /** The fewest circuits a screen takes, as the plan counts them. */
    const fewest = Math.ceil(panels / perCircuit)
    const room = w.distro?.ways ? w.distro.ways * Math.max(1, w.distro.qty) : Infinity
    /** A screen's circuits from an edge: whole columns to a circuit from the top or the bottom, whole rows from a side. */
    const fromEdge = (from: Edge): PanelAt[][] => {
      const tall = upright(from)
      const long = tall ? w.rows : w.cols
      const many = tall ? w.cols : w.rows
      const strip = (at: number, n: number) => (tall ? snake(at, 0, n, w.rows, cornerOf(from), 'columns') : snake(0, at, w.cols, n, cornerOf(from), 'rows'))
      // One column alone, or one row, is more than a circuit feeds: each is cut on its own into as few as feed it, so
      // that no circuit runs on from one into the next.
      if (long > perCircuit) return Array.from({ length: many }, (_, i) => cut(strip(i, 1), Math.ceil(long / perCircuit))).flat()
      let at = 0
      return sizesOf(many, Math.ceil(many / Math.floor(perCircuit / long))).map((n) => {
        const run = strip(at, n)
        at += n
        return run
      })
    }
    /** In the fewest: from the usual end or the usual side where either is the fewest already, and else one run along the columns from the usual end, cut evenly, each circuit carrying on from one column into the next. */
    const inFewest = (): PanelAt[][] => {
      for (const from of [usualEnd, USUAL_SIDE] as const) {
        const runs = fromEdge(from)
        if (runs.length === fewest) return runs
      }
      return cut(snake(0, 0, w.cols, w.rows, cornerOf(usualEnd), 'columns'), fewest)
    }
    /** Whole columns, or whole rows, are how a crew feeds a screen from one edge: taken wherever that is the fewest, or the distro on the quote has the ways for a circuit or two more. */
    const carried = (from: Edge) => {
      if ((upright(from) ? w.rows : w.cols) > perCircuit) return false
      const circuits = fromEdge(from).length
      return circuits === fewest || circuits * w.count <= room
    }
    const suggested: CabledFrom = carried(usualEnd) ? usualEnd : carried(USUAL_SIDE) ? USUAL_SIDE : 'fewest'
    const from = ask.power ?? suggested
    const runs = from === 'fewest' ? inFewest() : fromEdge(from)
    const circuits = runs.length
    circuitsOver = circuits - fewest
    // More circuits than the distro on the quote has ways: none is given a way, and the plan says how many it's short.
    waysShort = Math.max(0, circuits * w.count - room)
    const ways = waysShort ? undefined : w.distro?.ways
    screens.forEach((screen, i) => {
      screen.circuits = runs.map((run, k) => {
        const n = i * circuits + k + 1
        return { n, ...(ways ? { way: { distro: Math.ceil(n / ways), way: ((n - 1) % ways) + 1 } } : {}), panels: run, watts: run.length * w.panelW! }
      })
    })
    power = { from, suggested, runs: circuits, counted: fewest, whole: wholeOf(runs, w.cols, w.rows, from === 'left' || from === 'right' ? 'rows' : 'columns'), ...edges(runs, from) }
  }
  const most = (lists: PanelAt[][]) => lists.reduce((n, l) => Math.max(n, l.length), 0)
  return {
    data,
    power,
    screens,
    units: screens.some((x) => x.parts.some((p) => p.lines.length)) ? units : 0,
    mostOnLine: most(screens.flatMap((x) => x.parts.flatMap((p) => p.lines.map((l) => l.panels)))),
    mostOnCircuit: most(screens.flatMap((x) => x.circuits.map((c) => c.panels))),
    circuitsOver,
    waysShort,
  }
}

/**
 * What a screen kept on a quote says of its parts, read off the lines under it: the product each part has, and the parts
 * it was built without. `had` is the products on those lines. A backup is more of the kit the other parts have, so it's
 * told by the answer kept on the screen's own line.
 */
export function partsKept(
  kept: { panel: ScreenProduct; facts: PanelFacts; cols: number; rows: number; count: number; stands: ScreenStands; backup?: boolean | undefined; hz?: number | undefined; bits?: number | undefined },
  had: ReadonlySet<string>,
  models: readonly ScreenProduct[]
): { picks: ScreenPicks; off: ScreenPart[] } {
  const picks: ScreenPicks = {}
  const off: ScreenPart[] = []
  const pieces = new Map(trussFamilies(models).map((f) => [f.key, f.pieces.map((p) => p.model.id)]))
  for (const row of screenPlan({ panel: kept.panel, facts: kept.facts, cols: kept.cols, rows: kept.rows, count: kept.count, stands: kept.stands, ...showOf(kept) }, models).rows) {
    if (row.part === 'panels') continue
    if (row.part === 'backup') {
      if (!kept.backup) off.push('backup')
      continue
    }
    // Truss is chosen by its kind, which is several products: the one any of whose lengths is on the quote.
    const productsOf = (choice: string) => (row.part === 'truss' ? (pieces.get(choice) ?? []) : [choice])
    const onQuote = row.choices.find((c) => productsOf(c.id).some((id) => had.has(id)))
    if (onQuote) picks[row.part] = onQuote.id
    // A product that does the part and is no longer offered, as a processor that doesn't drive the panel's receiving card: the
    // screen had the part, so it stays ticked with what is offered now, and the change is listed before it's made.
    else if (row.items.length && !row.left?.ids.some((id) => had.has(id))) off.push(row.part)
  }
  return { picks, off }
}

/**
 * The plan of a screen kept on a quote, as its lines have it: asked again with each part's product, and without the
 * parts it was built without. None where its panel is gone from the stock list or has no size.
 */
export function keptPlan(
  screen: { panel: string; cols: number; rows: number; stands: ScreenStands; backup?: boolean | undefined; hz?: number | undefined; bits?: number | undefined },
  count: number,
  had: ReadonlySet<string>,
  models: readonly ScreenProduct[]
): { plan: ScreenPlan; off: ScreenPart[]; panel: ScreenProduct } | null {
  const panel = models.find((m) => m.id === screen.panel)
  if (!panel?.panel) return null
  const ask = { panel, facts: panel.panel, cols: screen.cols, rows: screen.rows, count: Math.max(1, Math.round(count) || 1), stands: screen.stands, ...showOf(screen) }
  const { picks, off } = partsKept({ ...ask, backup: screen.backup }, had, models)
  return { plan: screenPlan({ ...ask, fibre: !off.includes('fibre'), backup: !off.includes('backup') }, models, picks), off, panel }
}

/** Said of a processor whose figures at a frame rate or colour depth are the rule of thumb: what it's counted at, to be checked. */
const thumbWords = (can: Drives, show: ScreenShow) =>
  `Counted for ${showWords(show)} at ${num(can.line ?? PORT_PIXELS)} pixels a line and ${millions(can.pixels)} in all, by a rule of thumb: check what its maker gives for it.`

/** Why this many processors, naming the limit that decides it. */
function drivenWords(can: Drives, d: Driven, s: Picture, count: number): string {
  const pixels = s.pixelsW * s.pixelsH
  const ports = `${plural(d.ports, 'port')}${d.ports > can.ports ? ' by fibre' : ''}`
  // One that drives it all: the ports that only leave by fibre are spoken of where the lines want them.
  const lines = d.lines * count
  // With a backup the ports the lines take are said too: they're what the processor is short of first.
  const withBackups = d.backed ? `, ${lines === 1 ? 'with a backup' : 'each with a backup'}: ${num(lines * 2)} ports` : ''
  // One whose lines leave by its maker's boxes has no ports of its own to count: it's spoken of by the lines it sends.
  const from = can.box ? '' : ` from ${lines * (d.backed ? 2 : 1) > can.ports ? ports : plural(can.ports, 'port')}`
  const has = can.box ? `sends ${plural(d.ports, 'data line')}` : `has ${ports}`
  if (d.units === 1) return `Drives ${millions(can.pixels)} pixels${from}; ${count > 1 ? 'these screens have' : 'this screen has'} ${num(pixels * count)} in ${plural(lines, 'data line')}${withBackups}`
  if (d.each) {
    const some = d.each === 1 ? 'one of these screens' : `${num(d.each)} of these screens`
    if (d.by === 'ports') return `One ${has}, which is ${some} at ${plural(d.lines, 'data line')} each${d.backed ? ', every line with a backup' : ''}`
    if (d.by === 'room') return `One drives a picture up to ${num(can.widest!)} × ${num(can.tallest!)} pixels, which has room for ${some} at ${num(s.pixelsW)} × ${num(s.pixelsH)}`
    return `One drives ${millions(can.pixels)} pixels, which is ${some} at ${num(pixels)} each`
  }
  const screen = count > 1 ? 'each of these screens' : 'this screen'
  const limit =
    d.by === 'width'
      ? `One drives a picture ${num(can.widest!)} pixels wide at most and ${screen} is ${num(s.pixelsW)}`
      : d.by === 'height'
        ? `One drives a picture ${num(can.tallest!)} pixels tall at most and ${screen} is ${num(s.pixelsH)}`
        : d.by === 'ports'
          ? `One ${has} and ${screen} takes ${num(linesFor(can, s.cols, s.rows, s.pixelsW / s.cols, s.pixelsH / s.rows).fewest)} data lines${d.backed ? ', each with a backup' : ''}`
          : `One drives ${millions(can.pixels)} pixels and ${screen} has ${num(pixels)}`
  const parts = d.across * d.down
  const laid = d.across > 1 && d.down > 1 ? `, ${num(d.across)} across and ${num(d.down)} down` : d.across > 1 ? ' side by side' : `, one above ${parts === 2 ? 'the other' : 'another'}`
  return `${limit}: ${num(parts)}${laid}${count > 1 ? ' for every screen' : ''}, each driving part of it`
}

/** The boxes a processor's data lines leave by, for so many of it loaded this way: of its own kind, and of the kind that feeds those. */
function boxesFor(can: Drives, d: Driven): { boxes: number; via: number } | null {
  const box = can.box
  if (!box) return null
  // A backup takes a second port on a box for every line.
  const each = d.backed ? 2 : 1
  let boxes = 0
  let via = 0
  for (const load of d.loads) {
    const n = Math.ceil((load.lines * each) / box.lines)
    boxes += load.units * n
    if (box.via) via += load.units * Math.ceil(n / box.via.feeds)
  }
  return { boxes, via }
}

/** Those boxes as they're said: "4 XD boxes", "3 XD boxes and 1 QD-S box". None for a processor that sends its lines itself. */
function boxWords(can: Drives, d: Driven): string {
  const n = boxesFor(can, d)
  if (!n || !can.box) return ''
  const some = (count: number, name: string) => plural(count, `${name} box`, `${name} boxes`)
  return `${some(n.boxes, can.box.name)}${can.box.via ? ` and ${some(n.via, can.box.via.name)}` : ''}`
}

/** The smallest of its maker's licences that covers what one of them sends here: none where it isn't sold that way, or its first one does. */
function licenceFor(can: Drives, d: Driven, s: Picture, count: number): number | null {
  if (!can.licences?.length) return null
  const sends = d.each ? Math.min(d.each, count) * s.pixelsW * s.pixelsH : Math.ceil(s.cols / d.across) * (s.pixelsW / s.cols) * Math.ceil(s.rows / d.down) * (s.pixelsH / s.rows)
  const step = can.licences.find((x) => x >= sends) ?? can.licences.at(-1)!
  return step > can.licences[0]! ? step : null
}

/** What the fewest tidy lines are made of, for saying what a line that carries on carries on from: whole columns, whole rows, or neither. */
const tidyKind = (laid: Laid | null) => (!laid || laid.down === 1 ? 'column' : laid.across === 1 ? 'row' : null)

/** How one data line runs across the panels, said with the cables that reach it. */
function laidWords(d: Lined, s: Picture, count: number): string {
  if (d.runsOn) {
    const kind = tidyKind(d.laid)
    return `A line takes up to ${plural(d.runEach, 'panel')}, ${kind ? `carrying on from one ${kind} into part of the next` : 'not kept to a tidy block'}.`
  }
  const l = d.laid
  if (!l) return ''
  const split = d.across * d.down > 1
  if (l.lines === 1) return split ? "One line takes each processor's part of the screen." : count > 1 ? 'Each takes a whole screen.' : 'It takes the whole screen.'
  const some = (n: number, parts: number, of: number) => `${!split && n * parts === of ? '' : 'up to '}${num(n)}`
  if (l.down === 1) return l.colsEach === 1 ? 'A line takes one column of panels.' : `A line takes ${some(l.colsEach, l.across, s.cols)} columns of panels.`
  if (l.across === 1) return l.rowsEach === 1 ? 'A line takes one row of panels.' : `A line takes ${some(l.rowsEach, l.down, s.rows)} rows of panels.`
  // A column or a row that is more than one line carries, cut into lengths: said as that, not as a block one panel wide.
  if (l.colsEach === 1) return `A line takes up to ${plural(l.rowsEach, 'panel')} of one column.`
  if (l.rowsEach === 1) return `A line takes up to ${plural(l.colsEach, 'panel')} of one row.`
  return `A line takes a block of up to ${num(l.colsEach)} panels across by ${num(l.rowsEach)} down.`
}

/** A run of lengths as products and how many of each, `times` over. */
function piecesOf(family: TrussFamily, run: readonly number[], times: number): PlanItem[] {
  const out: PlanItem[] = []
  for (const l of run) {
    const piece = family.pieces.find((p) => p.lengthM === l)
    if (!piece) continue
    const had = out.find((i) => i.modelId === piece.model.id)
    if (had) had.qty += times
    else out.push({ modelId: piece.model.id, qty: times })
  }
  return out
}

interface Standing {
  uprights: number
  /** Which limit set the count: how far apart, the weight each carries, standing up, or how many base plates fit across. */
  decides: 'spacing' | 'load' | 'stability' | 'fit'
  /** Centre to centre; null for one upright. */
  spacingM: number | null
  /** Whether it stands at the safety factor in still air; null where the wall's weight isn't known. */
  safe: boolean | null
  /** Ballast each plate wants in still air, in kilos; null where it isn't worked out. */
  ballastKg: number | null
  /** The wind at which the safety factor runs out, in m/s; null where it isn't worked out. */
  windMs: number | null
  /** Fewer uprights than the rules ask for, since no more base plates fit across. */
  squeezed: boolean
  /** An upright carries more wall than it's kept to, since no more of them fit. */
  overloaded: boolean
}

/**
 * A ground-stacked wall on truss uprights, each on its own base plate: how many, by the tipping point project's solver
 * in still air with no ballast. Without the wall's weight only the spacing can be said, so only the spacing is.
 */
export function standsOn(
  wall: { widthM: number; heightM: number; kgPerM2: number | null },
  truss: { heightM: number; kgPerM: number | null },
  plate: { sizeM: number | null; kg: number | null }
): Standing {
  const plateM = plate.sizeM ?? USUAL_PLATE_M
  const fit = Math.max(1, Math.floor(wall.widthM / plateM + 1e-9))
  if (wall.kgPerM2 === null) {
    const wanted = wall.widthM < 2 * TRUSS_FACE_M ? 1 : Math.max(2, Math.ceil((wall.widthM - TRUSS_FACE_M) / MOST_SPACING_M - 1e-9) + 1)
    const n = Math.min(wanted, fit)
    return { uprights: n, decides: n < wanted ? 'fit' : 'spacing', spacingM: n > 1 ? (wall.widthM - TRUSS_FACE_M) / (n - 1) : null, safe: null, ballastKg: null, windMs: null, squeezed: n < wanted, overloaded: false }
  }
  const input = {
    wallWidth: wall.widthM,
    wallHeight: wall.heightM,
    wallBottom: 0.02,
    wallDepth: WALL_DEPTH_M,
    wallArealMass: wall.kgPerM2,
    trussHeight: truss.heightM,
    trussDepth: TRUSS_FACE_M,
    trussLinearMass: truss.kgPerM ?? USUAL_TRUSS_KG_PER_M,
    plateFront: plateM / 2,
    plateBack: plateM / 2,
    plateWidth: plateM,
    // A plate whose weight isn't known holds nothing down here: the count is then the least it could be flattered by.
    plateMass: plate.kg ?? 0,
    ballastMass: 0,
    windSpeed: 0,
    safetyFactor: SAFETY,
    forceCoefficient: 1.3,
    maxSpacing: MOST_SPACING_M,
    maxLoadPerUpright: MOST_UPRIGHT_KG,
  }
  let r = LedWall.solve(input)
  // The limit that set the count, of those a count can meet: one that no number of uprights meets (a stack that
  // won't stand however many hold it) is said as what it wants instead, by `safe` and the ballast.
  const met = r.constraints.filter((c) => Number.isFinite(c.n))
  let decides: Standing['decides'] = met.reduce((worst, c) => (c.n > worst.n ? c : worst), met[0] ?? r.governingConstraint)?.id ?? 'spacing'
  let squeezed = false
  // More uprights than base plates fit side by side: as many as do fit, said as that.
  if (r.uprights > fit || (r.uprights > 1 && r.spacing + 1e-9 < plateM)) {
    const n = Math.max(1, Math.min(r.uprights, fit))
    squeezed = n < r.uprights
    r = LedWall.solve({ ...input, uprights: n })
    decides = 'fit'
  }
  const weighed = plate.kg !== null
  return {
    uprights: r.uprights,
    decides,
    spacingM: r.uprights > 1 ? r.spacing : null,
    safe: r.passes,
    ballastKg: weighed ? r.ballastNeededPerUpright : null,
    windMs: weighed && r.passes ? r.limitingWindSpeed : null,
    squeezed,
    overloaded: r.wallMassPerUpright > MOST_UPRIGHT_KG + 1e-6,
  }
}
