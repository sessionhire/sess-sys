import { keptPlan, showOf, type ScreenProduct } from './led-screen.ts'
import { cardOf } from './led-panel.ts'
import { MOST_WIRED_PANELS, screensOn, type WiringLine } from './led-wiring.ts'

/**
 * A quote's LED screens as a project Pixel Map Maker opens (ADR 0328): what whoever makes the content works to, with every
 * panel numbered at the size and pixels the quote was counted by, so that nobody types a screen in twice.
 *
 * The file is that app's own project file (its `loadProject` in src/state/store.ts reads it): a screen there is a layer. It
 * fills in nothing a layer leaves out, so every field of one is here. Of its other settings only what the quote knows is
 * given, and the rest stay as that app has them. No price, client or venue goes in it: it is handed to people outside.
 *
 * Read by the quote and the Show pack only when the button is pressed, since the screen's sums come with it.
 */

/** The widest a row of screens is laid before the next starts under it, in pixels: what every browser will draw. */
export const MOST_MAP_WIDE = 16_384

/** Its first palette, a colour a screen in turn. */
const COLOURS = ['#1b6ef3', '#e8453c', '#12a150', '#f2a20c', '#8b5cf6', '#0ea5b7']

/** The processors it has figures for, by how a stock list names them. Any other is planned there as a plain gigabit one. */
const PROCESSORS: [is: RegExp, id: string][] = [
  [/\bmx ?30\b/i, 'novastar-mx30'],
  [/\bmx ?40\b/i, 'novastar-mx40-pro'],
  [/\bmx ?2000\b/i, 'novastar-mx2000-pro'],
  [/\bmx ?6000\b/i, 'novastar-mx6000-pro'],
  [/\bmctrl ?4k\b/i, 'novastar-mctrl4k'],
  [/\bvx ?16s\b/i, 'novastar-vx16s'],
  [/\bvx ?400\b/i, 'novastar-vx400'],
  [/\bvx ?600\b/i, 'novastar-vx600'],
  [/\bvx ?1000\b/i, 'novastar-vx1000'],
  [/\bvx ?2000\b/i, 'novastar-vx2000-pro'],
  [/\bsx ?40\b/i, 'brompton-sx40'],
]
const processorId = (name: string | null) => (name && PROCESSORS.find(([is]) => is.test(name))?.[1]) || 'generic-1g'

const to = (places: number, x: number) => Math.round(x * 10 ** places) / 10 ** places

/** A panel as a cabinet there. What the stock list doesn't say (its depth, its brightness) is left empty, not guessed. */
function cabinetOf(p: ScreenProduct, facts: { widthMm: number; heightMm: number }, w: number, h: number) {
  const areaM2 = (facts.widthMm * facts.heightMm) / 1_000_000
  // It says a cabinet as its maker, then its model: "Absen", "NT 3.9".
  const [brand = '', ...rest] = p.name.trim().split(/\s+/)
  return {
    id: `session-hire-${p.id}`,
    brand,
    series: '',
    model: rest.join(' '),
    pixelPitch: to(2, facts.widthMm / w),
    cabinet: { width: facts.widthMm, height: facts.heightMm, depth: null },
    resolution: { w, h },
    weightKg: p.weightKg,
    power: p.powerW ? { max: p.powerW, avg: null } : null,
    brightnessNits: null,
    refreshHz: null,
    ipRating: null,
    environment: 'indoor',
    category: 'rental',
    sourceUrl: '',
    aspect: to(4, facts.widthMm / facts.heightMm),
    areaM2,
    pixelsPerCabinet: w * h,
    weightPerM2: p.weightKg ? to(1, p.weightKg / areaM2) : null,
    powerPerM2: p.powerW ? to(0, p.powerW / areaM2) : null,
    custom: true,
  }
}

export interface PixelMap {
  /** The file's text. */
  text: string
  /** How many screens are in it. */
  screens: number
  /** The screens left out, by their lines' words, because their panel's size or pixels aren't on its product. */
  without: string[]
}

/**
 * The project for a quote's screens, or for the one line asked for: side by side from the left, as many as each line has.
 * Throws, in words for whoever pressed, where no screen can go in it.
 */
export function pixelMapOf(name: string, lines: readonly WiringLine[], models: readonly ScreenProduct[], only?: string): PixelMap {
  const heads = screensOn(lines).filter(({ head }) => !only || head.id === only)
  const panels = heads.reduce((n, { head }) => n + head.screen.cols * head.screen.rows * copies(head.qty), 0)
  if (panels > MOST_WIRED_PANELS)
    throw new Error(`That is ${panels.toLocaleString('en-IE')} panels, more than a pixel map is made for. Check the screen's size on the quote.`)

  const layers: Record<string, unknown>[] = []
  const without: string[] = []
  const processors: (string | null)[] = []
  const shows: ReturnType<typeof showOf>[] = []
  const cards = new Set<boolean>()
  const stands = new Set<string>()
  let backed = false
  let x = 0
  let y = 0
  let tallest = 0
  let width = 0

  for (const { head, had } of heads) {
    const count = copies(head.qty)
    const kept = keptPlan(head.screen, count, had, models)
    const facts = kept?.panel.panel
    if (!facts?.pixelsW || !facts.pixelsH) {
      without.push(head.what)
      continue
    }
    const spec = cabinetOf(kept!.panel, facts, facts.pixelsW, facts.pixelsH)
    const { cols, rows } = head.screen
    // Its list shows a name's first dozen letters, and there they're all LED screens: the size first tells them apart.
    const called = head.what.replace(/^LED screen (?=\d)/, '')
    const [w, h] = [cols * facts.pixelsW, rows * facts.pixelsH]
    for (let i = 0; i < count; i++) {
      if (x > 0 && x + w > MOST_MAP_WIDE) {
        x = 0
        y += tallest
        tallest = 0
      }
      layers.push({
        id: `screen-${layers.length + 1}`,
        name: count > 1 ? `${called} (${i + 1} of ${count})` : called,
        spec,
        cols,
        rows,
        x,
        y,
        visible: true,
        locked: false,
        color: COLOURS[layers.length % COLOURS.length],
        showNumbers: true,
        showSignalFlow: false,
        signalStart: 'tl',
        signalPath: 'serpentine',
        checkerAmount: 0.12,
        label: '',
        logo: null,
        logoScale: 0.3,
        logoOpacity: 1,
      })
      x += w
      tallest = Math.max(tallest, h)
      width = Math.max(width, x)
    }
    processors.push(kept!.plan.wires.processor)
    shows.push(showOf(head.screen))
    cards.add(!!cardOf(facts.card)?.deep)
    stands.add(head.screen.stands)
    backed ||= !!head.screen.backup
  }

  if (!layers.length)
    throw new Error(
      without.length
        ? "The panel's size or pixels aren't on its product, so there's nothing to map. Open the screen on the quote and add them there."
        : 'There is no LED screen on this quote.'
    )

  const project = {
    app: 'pixelmapmaker',
    version: 1,
    name,
    canvas: { width, height: y + tallest },
    layers,
    processorId: processorId(processors[0] ?? null),
    cabling: {
      // The heaviest any of them is sent, as the one setting there covers them all.
      bitDepth: Math.max(...shows.map((s) => s.bits)),
      refreshHz: Math.max(...shows.map((s) => s.hz)),
      // The lighter 10-bit only where every panel's card takes it.
      receivingCard: cards.size === 1 && cards.has(true) ? 'a10s-pro' : null,
      backupPorts: backed,
    },
    // How they stand is one setting there too: said only where they all stand the same way.
    ...(stands.size === 1 ? { support: { mode: stands.has('hung') ? 'hanging' : 'truss-baseplates' } } : {}),
  }
  return { text: JSON.stringify(project, null, 2), screens: layers.length, without }
}

const copies = (qty: number) => Math.max(1, Math.round(qty) || 1)
