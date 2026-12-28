import { buzz } from '../native.ts'
import type { GameInfo, Weighed } from '@sh/shared'

/**
 * What the hidden games (ADR 0232) are drawn and run with: one canvas, one game at a time. The games (games-a.ts,
 * games-b.ts) are small loops that draw themselves each frame and are told of presses and keys; this file gives them
 * their colours (the design system's canvas and its inks, read from the page, the same in both themes), the things
 * they draw with, their sounds, and the runner that counts in, pauses when the app is put away and says when a round
 * is over. Arcade.tsx puts the bar, the cards and the buttons round it.
 */

export interface Game {
  update(dt: number): void
  draw(g: CanvasRenderingContext2D): void
  down?(x: number, y: number, id: number): void
  move?(x: number, y: number, id: number): void
  up?(x: number, y: number, id: number): void
  /** The phone took the finger away (a pause, a call, its own gesture) rather than the player lifting it: put back what was held. Without one it's an `up`. */
  cancel?(): void
  /** One thing is dragged at a time: a second finger while the first is down isn't the game's. */
  oneFinger?: boolean
  /** The canvas changed size mid-round (the phone was turned): x and y are how much wider and taller it is than it was. */
  resize?(x: number, y: number): void
  /** A key pressed, once, not while held. False says it wasn't one of the game's. */
  key?(key: string): boolean | void
  keyup?(key: string): void
  /** Stop any sound that's still sounding: the round is paused, over or left. */
  hush?(): void
}
export type MakeGame = () => Game

export type Phase = 'ready' | 'count' | 'play' | 'paused' | 'over'
export interface Ended {
  title: string
  line: string
  score: number
  best: number
  newBest: boolean
}

const COLOURS = ['bg', 'panel', 'raise', 'line', 'fg', 'muted', 'mid', 'pale', 'white', 'black', 'you', 'good', 'warn', 'bad', 'audio', 'light', 'video'] as const
/** The colours a game draws in, by what they mean: filled from the page when a game opens (games.css says which token each is). */
export const C = {} as Record<(typeof COLOURS)[number], string>

/** A colour as #rrggbb, however the page wrote it. */
function hex(value: string): string {
  const probe = document.createElement('canvas').getContext('2d')
  if (!probe) return '#808080'
  probe.fillStyle = '#808080'
  probe.fillStyle = value.trim()
  const read = String(probe.fillStyle)
  return /^#[0-9a-f]{6}$/i.test(read) ? read : '#808080'
}

function readColours(stage: HTMLElement) {
  const style = getComputedStyle(stage)
  for (const name of COLOURS) C[name] = hex(style.getPropertyValue(`--g-${name}`))
}

/** A colour let through: "rgba(r, g, b, a)" from #rrggbb. */
export const al = (colour: string, alpha: number) => {
  const n = parseInt(colour.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/** One colour part of the way to another: how the games shade a thing without a colour of their own. */
export const mix = (a: string, b: string, t: number) => {
  const [m, n] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)]
  const part = (shift: number) => Math.round(((m >> shift) & 255) + (((n >> shift) & 255) - ((m >> shift) & 255)) * t)
  return `#${((1 << 24) | (part(16) << 16) | (part(8) << 8) | part(0)).toString(16).slice(1)}`
}

const R = (a: number, b: number) => a + Math.random() * (b - a)
const RI = (a: number, b: number) => Math.floor(R(a, b + 1))
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!
const shuffle = <T>(list: readonly T[]): T[] => {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = RI(0, i)
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3)

/** Less motion asked for (the phone's own setting): no shake, flash or sparks, and nothing pops. */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/* Sound and buzz. Nothing sounds before Start is pressed, or while muted. */
let ac: AudioContext | null = null
let muted = false
const beep = (f = 440, d = 0.08, type: OscillatorType = 'sine', v = 0.07, when = 0) => {
  if (muted || !ac) return
  try {
    const o = ac.createOscillator()
    const n = ac.createGain()
    const t = ac.currentTime + when
    o.type = type
    o.frequency.value = f
    n.gain.setValueAtTime(v, t)
    n.gain.exponentialRampToValueAtTime(0.0001, t + d)
    o.connect(n).connect(ac.destination)
    o.start(t)
    o.stop(t + d)
  } catch {
    // No sound on this device: the game plays on without it.
  }
}
const sGood = () => {
  beep(660, 0.09, 'triangle')
  beep(880, 0.1, 'triangle', 0.05, 0.06)
}
const sBig = () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.16, 'triangle', 0.06, i * 0.07))
const sBad = () => {
  beep(150, 0.2, 'sawtooth', 0.08)
  beep(110, 0.25, 'sawtooth', 0.06, 0.05)
}
const sTick = () => beep(420, 0.04, 'square', 0.03)
const vib = (ms: number) => buzz(ms)

/* Drawing. */
type G = CanvasRenderingContext2D
const DISPLAY = "Archivo, 'IBM Plex Sans', system-ui, sans-serif"
const SANS = "'IBM Plex Sans', system-ui, sans-serif"
const MONO = "'IBM Plex Mono', ui-monospace, monospace"
const rr = (g: G, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath()
  if (g.roundRect) g.roundRect(x, y, w, h, r)
  else g.rect(x, y, w, h)
}
const box = (g: G, x: number, y: number, w: number, h: number, r: number, fill?: string | CanvasGradient | null, stroke?: string | null, lw = 1) => {
  rr(g, x, y, w, h, r)
  if (fill) {
    g.fillStyle = fill
    g.fill()
  }
  if (stroke) {
    g.strokeStyle = stroke
    g.lineWidth = lw
    g.stroke()
  }
}
const write = (g: G, s: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign, weight: number, family: string) => {
  g.font = `${weight} ${size}px ${family}`
  g.fillStyle = col
  g.textAlign = align
  g.textBaseline = 'middle'
  g.fillText(s, x, y)
}
/** A title or a number that matters: Archivo, at the two weights the app carries. */
const text = (g: G, s: string, x: number, y: number, size = 14, col: string = C.fg, align: CanvasTextAlign = 'left', weight = 700) =>
  write(g, s, x, y, size, col, align, weight >= 800 ? 800 : 700, DISPLAY)
const mono = (g: G, s: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign) => write(g, s, x, y, size, col, align, 400, MONO)
const body = (g: G, s: string, x: number, y: number, size = 14, col: string = C.muted, align: CanvasTextAlign = 'center', weight = 500) =>
  write(g, s, x, y, size, col, align, weight, SANS)
const line = (g: G, pts: readonly (readonly [number, number])[], col: string, lw = 3) => {
  g.strokeStyle = col
  g.lineWidth = lw
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.stroke()
}
/** The line over a game: where the round is, and on the right the time or the lives left ({ lives }), drawn as three lamps. */
const hud = (g: G, left: string, right: string | { lives: number }, frac?: number | null, col?: string) => {
  const w = api.w
  if (frac != null) {
    box(g, 16, 8, w - 32, 5, 2.5, C.raise)
    const f = clamp(frac, 0, 1)
    if (f > 0) box(g, 16, 8, Math.max(5, (w - 32) * f), 5, 2.5, col || C.you)
  }
  mono(g, left, 16, 27, 13, C.fg, 'left')
  if (typeof right === 'string') mono(g, right, w - 16, 27, 13, C.fg, 'right')
  else {
    for (let i = 0; i < 3; i++) {
      const x = w - 22 - (2 - i) * 17
      const on = i < right.lives
      if (on) glow(g, x, 27, 11, C.fg, 0.22)
      g.beginPath()
      g.arc(x, 27, 5, 0, 7)
      g.fillStyle = on ? C.fg : C.bg
      g.fill()
      g.strokeStyle = on ? C.fg : C.mid
      g.lineWidth = 1.5
      g.stroke()
    }
    mono(g, 'lives', w - 72, 27, 13, C.muted, 'right')
  }
}
/** Top to bottom from one colour to another. */
const fade = (g: G, y0: number, y1: number, from: string, to: string) => {
  const gr = g.createLinearGradient(0, y0, 0, y1)
  gr.addColorStop(0, from)
  gr.addColorStop(1, to)
  return gr
}
/** Left to right across a round thing: dark at its edges, lit a third of the way over. */
const round = (g: G, x0: number, x1: number, col: string) => {
  const gr = g.createLinearGradient(x0, 0, x1, 0)
  gr.addColorStop(0, mix(col, C.black, 0.55))
  gr.addColorStop(0.35, mix(col, C.white, 0.2))
  gr.addColorStop(1, mix(col, C.black, 0.6))
  return gr
}
/** A press on the canvas: `on` is the one to press next, `held` while a finger or a key is on it. */
const button = (g: G, x: number, y: number, w: number, h: number, label: string, on = true, held = false) => {
  const col = on ? mix(C.you, C.black, 0.2) : C.raise
  box(g, x, y + 3, w, h, 8, mix(col, C.black, 0.5))
  box(g, x, y + (held ? 2 : 0), w, h, 8, fade(g, y, y + h, mix(col, C.white, 0.1), col), on ? C.you : C.line)
  body(g, label, x + w / 2, y + h / 2 + 1 + (held ? 2 : 0), 15, on ? C.white : C.fg, 'center', 600)
}
const inR = (x: number, y: number, r: { x: number; y: number; w: number; h: number }) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
const glow = (g: G, x: number, y: number, r: number, col: string, a: number) => {
  const gr = g.createRadialGradient(x, y, 0, x, y, r)
  gr.addColorStop(0, al(col, a))
  gr.addColorStop(1, al(col, 0))
  g.fillStyle = gr
  g.beginPath()
  g.arc(x, y, r, 0, 7)
  g.fill()
}
/** A flight case: a panel in its department's colour, aluminium edges, ball corners, a pair of latches, and its name where there's room. */
const caseBox = (g: G, x: number, y: number, w: number, h: number, col: string, label?: string) => {
  const least = Math.min(w, h)
  const e = clamp(least * 0.075, 1.5, 4)
  box(g, x + 1, y + e * 0.8, w, h, 4, al(C.black, 0.45))
  box(g, x, y, w, h, 4, fade(g, y, y + h, C.pale, C.muted))
  box(g, x + e, y + e, w - e * 2, h - e * 2, 2, fade(g, y, y + h, mix(col, C.black, 0.52), mix(col, C.black, 0.7)))
  box(g, x + e, y + e, w - e * 2, h - e * 2, 2, null, al(col, 0.9), 1)
  if (least > 26) {
    // The lid's seam, with its latches.
    const across = w >= h
    g.fillStyle = al(C.black, 0.45)
    if (across) g.fillRect(x + e, y + h * 0.27, w - e * 2, 1.5)
    else g.fillRect(x + w * 0.27, y + e, 1.5, h - e * 2)
    for (const k of [0.25, 0.75]) {
      if (across) box(g, x + w * k - 4, y + h * 0.27 - 3, 8, 7, 1.5, C.muted, C.black, 0.75)
      else box(g, x + w * 0.27 - 3, y + h * k - 4, 7, 8, 1.5, C.muted, C.black, 0.75)
    }
  }
  const ball = clamp(least * 0.1, 1.5, 5)
  for (const cx of [x + ball * 0.8, x + w - ball * 0.8])
    for (const cy of [y + ball * 0.8, y + h - ball * 0.8]) {
      g.beginPath()
      g.arc(cx, cy, ball, 0, 7)
      g.fillStyle = C.pale
      g.fill()
      g.beginPath()
      g.arc(cx - ball * 0.25, cy - ball * 0.25, ball * 0.4, 0, 7)
      g.fillStyle = C.white
      g.fill()
    }
  const low = least > 26 ? 0.13 : 0
  // As big as the name fits, and no name rather than one too small to read.
  const fit = (long: number, short: number) => Math.min(13, short * 0.5, (long - e * 2 - 6) / ((label?.length ?? 1) * 0.58))
  if (label && w >= h && fit(w, h) >= 8.5) body(g, label, x + w / 2, y + h * (0.5 + low) + 1, fit(w, h), C.white, 'center', 600)
  else if (label && h > w && fit(h, w) >= 8.5) {
    g.save()
    g.translate(x + w * (0.5 + low), y + h / 2)
    g.rotate(-Math.PI / 2)
    body(g, label, 0, 1, fit(h, w), C.white, 'center', 600)
    g.restore()
  }
}
/** What's behind every game: the canvas, a little lighter where the light falls. */
const ground = (g: G, x = 0.5, y = 0.35, col: string = C.raise, a = 0.55) => {
  const w = api.w
  const h = api.h
  const r = Math.hypot(w, h) * 0.6
  const gr = g.createRadialGradient(w * x, h * y, 0, w * x, h * y, r)
  gr.addColorStop(0, al(col, a))
  gr.addColorStop(1, al(col, 0))
  g.fillStyle = gr
  g.fillRect(0, 0, w, h)
}
/** Box truss: two round chords and the lacing between them. */
const truss = (g: G, x: number, y: number, w: number, h: number, col: string) => {
  const c = clamp(h * 0.17, 1.5, 5)
  const n = Math.max(1, Math.round(w / (h * 0.95)))
  const s = (w - c) / n
  const zig: [number, number][] = []
  const zag: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    zig.push([x + c / 2 + i * s, i % 2 ? y + h - c : y + c])
    zag.push([x + c / 2 + i * s, i % 2 ? y + c : y + h - c])
  }
  line(g, zag, mix(col, C.black, 0.62), Math.max(1, c * 0.55))
  line(g, zig, mix(col, C.black, 0.25), Math.max(1, c * 0.6))
  for (const cy of [y, y + h - c]) box(g, x, cy, w, c, c / 2, fade(g, cy, cy + c, mix(col, C.white, 0.35), mix(col, C.black, 0.45)))
  for (const cx of [x, x + w - c]) box(g, cx, y, c, h, c / 2, mix(col, C.black, 0.15))
}
/**
 * A person, standing on (x, y), `s` tall. `arms` is where each hand is, from the shoulders, in heads; `face` is which way
 * they look; `step` runs the legs.
 */
const person = (g: G, x: number, y: number, s: number, col: string, o: { arms?: readonly [readonly [number, number], readonly [number, number]]; face?: number; step?: number } = {}) => {
  const u = s / 7
  const face = o.face ?? 0
  const step = o.step ?? 0
  const arms = o.arms ?? [
    [-1.3, 2.3],
    [1.3, 2.3],
  ]
  const dark = mix(col, C.black, 0.35)
  for (const k of [-1, 1]) {
    const swing = Math.sin(step + (k < 0 ? Math.PI : 0)) * u * 0.9 * (step ? 1 : 0)
    line(g, [[x + k * u * 0.45, y - u * 3], [x + k * u * 0.55 + swing * 0.5, y - u * 1.5], [x + k * u * 0.6 + swing, y - u * 0.25]], dark, u * 0.85)
    line(g, [[x + k * u * 0.6 + swing, y - u * 0.2], [x + k * u * 0.6 + swing + (face || k) * u * 0.45, y - u * 0.2]], dark, u * 0.5)
  }
  g.beginPath()
  g.moveTo(x - u * 1.15, y - u * 5.3)
  g.quadraticCurveTo(x, y - u * 5.8, x + u * 1.15, y - u * 5.3)
  g.lineTo(x + u * 0.8, y - u * 2.7)
  g.lineTo(x - u * 0.8, y - u * 2.7)
  g.closePath()
  g.fillStyle = col
  g.fill()
  for (const [i, k] of [
    [0, -1],
    [1, 1],
  ] as const) {
    const hand = arms[i]
    const sx = x + k * u * 0.95
    const sy = y - u * 5
    const hx = sx + hand[0] * u * 1.1 - k * u * 0.4
    const hy = sy + hand[1] * u
    line(g, [[sx, sy], [(sx + hx) / 2 + k * u * 0.35, (sy + hy) / 2 + u * 0.25], [hx, hy]], col, u * 0.6)
  }
  g.beginPath()
  g.arc(x + face * u * 0.15, y - u * 6.35, u * 0.82, 0, 7)
  g.fillStyle = col
  g.fill()
}

/* The round in play. */
interface Float {
  s: string
  x: number
  y: number
  col: string
  size: number
  t: number
}
interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  col: string
  t: number
  life: number
  s: number
  spin: number
}
let floats: Float[] = []
let sparks: Spark[] = []
let flashFx: { col: string; t: number } | null = null
let shake = 0
let phase: Phase = 'ready'
let game: Game | null = null
/** The round is over and its card is on the way: the game stands as it ended for a moment, and hears nothing. */
let ending: { title: string; line: string; t: number } | null = null
const ENDING_S = 0.75
/** The best before this round, until this round passes it. */
let toBeat = 0
let told: { score(n: number): void; ended(title: string, line: string): void } | null = null

/** What a game is given: the canvas's size, its score, and ways to say something happened. */
export const api = {
  w: 300,
  h: 400,
  score: 0,
  /** The last press was a finger, which covers what it's on, and not a mouse. */
  touch: false,
  /** What Higher or lower weighs: the stock list's own products, or examples when it hasn't enough (kitReal says which). */
  kit: [] as Weighed[],
  kitReal: false,
  add(n: number) {
    api.score = Math.max(0, Math.round(api.score + n))
    told?.score(api.score)
    if (toBeat > 0 && api.score > toBeat) {
      toBeat = 0
      api.float('New best!', api.w / 2, 64, C.warn, 24)
      sBig()
    }
  },
  float(s: string, x: number, y: number, col: string = C.fg, size = 17) {
    // Two things said at once in the same place stack rather than cover each other.
    while (floats.some((f) => f.t < 0.35 && Math.abs(f.y - y) < 18 && Math.abs(f.x - x) < 110)) y += 24
    floats.push({ s, x, y, col, size, t: 0 })
  },
  burst(x: number, y: number, col: string, n = 14, power = 170) {
    if (calm()) return
    for (let i = 0; i < n; i++) {
      const a = R(0, 6.283)
      const v = R(0.3, 1) * power
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.4, col, t: 0, life: R(0.4, 0.9), s: R(2.5, 5.5), spin: R(-9, 9) })
    }
  },
  shake(n = 6) {
    if (!calm()) shake = Math.max(shake, n)
  },
  flash(col: string) {
    if (!calm()) flashFx = { col, t: 0 }
  },
  end(title: string, line: string) {
    if (phase !== 'play' || ending) return
    ending = { title, line, t: 0 }
    game?.hush?.()
  },
}

/** Everything a game draws and sounds with, under the names the games use. */
export const SH = {
  C,
  al,
  R,
  RI,
  pick,
  shuffle,
  clamp,
  ease,
  box,
  text,
  mono,
  body,
  line,
  hud,
  fade,
  round,
  mix,
  ground,
  truss,
  person,
  calm,
  button,
  inR,
  glow,
  caseBox,
  api,
  beep,
  sGood,
  sBig,
  sBad,
  sTick,
  vib,
  /** The sound to make tones on, when there is one and it isn't muted. */
  audio: () => (muted ? null : ac),
}
export interface Runner {
  /** Start a round, or another: counts in, then plays. */
  start(): void
  /** Stop where it is until `resume`. */
  pause(): void
  /** Carry on after a pause, counted in again. */
  resume(): void
  /** The round is called from outside (a race's doors open): the game stands as it is, hears nothing, and no card is asked for. */
  stop(): void
  setMuted(on: boolean): void
  /** Leave: stops the loop, the sound and the listening. */
  destroy(): void
}

/**
 * Runs one game on a canvas. `stage` is the box the canvas fills, which also carries the colours. Says each change of
 * phase and each score; the best score is the caller's to keep.
 */
export function createRunner(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  opts: { info: GameInfo; make: MakeGame; best: () => number; kit: Weighed[]; kitReal: boolean; onScore(n: number): void; onPhase(phase: Phase, ended?: Ended): void },
): Runner {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser can’t draw the game.')
  const g: G = ctx
  readColours(stage)
  api.kit = opts.kit
  api.kitReal = opts.kitReal
  api.score = 0
  // Until the first press says which: what the device is mostly pressed with.
  api.touch = matchMedia('(pointer: coarse)').matches
  floats = []
  sparks = []
  flashFx = null
  shake = 0
  ending = null
  toBeat = 0
  let count = 0
  let last = 0
  let frame = 0
  let gone = false

  const setPhase = (p: Phase, ended?: Ended) => {
    phase = p
    opts.onPhase(p, ended)
  }
  told = {
    score: opts.onScore,
    ended(title, line) {
      const best = opts.best()
      const newBest = api.score > best
      if (newBest && api.score > 0) {
        sBig()
        for (let i = 0; i < 5; i++) setTimeout(() => !gone && api.burst(R(0.15, 0.85) * api.w, R(0.1, 0.4) * api.h, pick([C.you, C.good, C.warn, C.fg]), 22, 260), i * 130)
      }
      setPhase('over', { title, line, score: api.score, best, newBest })
    },
  }

  const size = () => {
    // The canvas's own box: the stage goes on under the phone's home bar and its rounded sides, the game doesn't.
    const d = Math.min(devicePixelRatio || 1, 2.5)
    const was = [api.w, api.h] as const
    api.w = Math.max(200, canvas.clientWidth)
    api.h = Math.max(200, canvas.clientHeight)
    if (game && (was[0] !== api.w || was[1] !== api.h)) game.resize?.(api.w / was[0], api.h / was[1])
    canvas.width = Math.round(api.w * d)
    canvas.height = Math.round(api.h * d)
    g.setTransform(d, 0, 0, d, 0, 0)
  }
  game = null
  size()
  const watch = new ResizeObserver(size)
  watch.observe(canvas)
  // The titles are Archivo at its heaviest, which nothing else on the page may have asked for yet.
  void document.fonts?.load(`800 20px Archivo`)
  void document.fonts?.load(`700 20px Archivo`)

  game = opts.make()
  setPhase('ready')

  const at = (e: PointerEvent): [number, number, number] => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top, e.pointerId]
  }
  /** What the player is holding: a pause lets go of all of it, since the release may never be heard. */
  const fingers = new Set<number>()
  const keys = new Set<string>()
  const letGo = () => {
    for (const id of fingers) {
      if (game?.cancel) game.cancel()
      else game?.up?.(-1, -1, id)
    }
    for (const key of keys) game?.keyup?.(key)
    fingers.clear()
    keys.clear()
  }
  const down = (e: PointerEvent) => {
    if (phase !== 'play' || ending || e.button !== 0) return
    e.preventDefault()
    if (game?.oneFinger && fingers.size) return
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // A pointer that's already gone.
    }
    fingers.add(e.pointerId)
    api.touch = e.pointerType !== 'mouse'
    game?.down?.(...at(e))
  }
  const move = (e: PointerEvent) => {
    if (phase !== 'play' || ending || (game?.oneFinger && fingers.size && !fingers.has(e.pointerId))) return
    if (e.pointerType === 'mouse') api.touch = false
    game?.move?.(...at(e))
  }
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || phase !== 'play' || ending) return
    if (e.type === 'pointercancel' && game?.cancel) game.cancel()
    else game?.up?.(...at(e))
  }
  const noMenu = (e: Event) => e.preventDefault()
  const pause = () => {
    if (ending || (phase !== 'play' && phase !== 'count')) return
    letGo()
    game?.hush?.()
    setPhase('paused')
  }
  // A key the game takes is the game's alone: the page under it doesn't scroll, and the app's own keys don't hear it.
  const keydown = (e: KeyboardEvent) => {
    // Escape leaves and Tab reaches the bar: those stay the page's. So does pressing the bar's button once there.
    if (phase !== 'play' || ending || e.metaKey || e.ctrlKey || e.altKey || e.key === 'Escape' || e.key === 'Tab') return
    if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element && e.target.closest('button, a')) return
    if (e.repeat) {
      if (/^(Arrow| $)/.test(e.key)) e.preventDefault()
      return
    }
    if (e.key.toLowerCase() === 'p') {
      e.preventDefault()
      e.stopPropagation()
      pause()
    } else if (game?.key && game.key(e.key) !== false) {
      keys.add(e.key)
      e.preventDefault()
      e.stopPropagation()
    }
  }
  const keyup = (e: KeyboardEvent) => {
    if (keys.delete(e.key) && phase === 'play') game?.keyup?.(e.key)
  }
  // Put away mid-round (another app or window, the screen locked): the round waits rather than running on unseen.
  const hidden = () => {
    if (document.hidden) pause()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('contextmenu', noMenu)
  addEventListener('keydown', keydown, true)
  addEventListener('keyup', keyup, true)
  document.addEventListener('visibilitychange', hidden)
  addEventListener('blur', pause)

  const loop = (t: number) => {
    if (gone) return
    const dt = Math.min(0.05, (t - last) / 1000 || 0)
    last = t
    if (game) {
      if (phase === 'count') {
        count -= dt
        if (count <= 0) {
          setPhase('play')
          beep(880, 0.12, 'triangle')
        }
      }
      if (phase === 'play' && !ending) game.update(dt)
      else if (ending && phase === 'play' && (ending.t += dt) >= ENDING_S) {
        const { title, line: said } = ending
        ending = null
        told?.ended(title, said)
      }
      g.clearRect(0, 0, api.w, api.h)
      g.save()
      if (shake > 0.3) {
        g.translate(R(-shake, shake), R(-shake, shake))
        shake *= Math.pow(0.002, dt)
      } else shake = 0
      game.draw(g)
      g.restore()
      sparks = sparks.filter((p) => (p.t += dt) < p.life)
      for (const p of sparks) {
        p.vy += 520 * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        g.globalAlpha = 1 - p.t / p.life
        g.fillStyle = p.col
        g.save()
        g.translate(p.x, p.y)
        g.rotate(p.t * p.spin)
        // Turning over as it falls, as paper does.
        g.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.t * p.spin * 1.3)))
        g.fillRect(-p.s / 2, -p.s * 0.8, p.s, p.s * 1.6)
        g.restore()
      }
      g.globalAlpha = 1
      floats = floats.filter((f) => (f.t += dt) < 1.1)
      for (const f of floats) {
        const k = calm() ? 1 : Math.min(1, f.t * 8)
        g.globalAlpha = f.t > 0.7 ? (1.1 - f.t) / 0.4 : 1
        const size = f.size * (0.6 + 0.4 * k)
        g.font = `800 ${size}px ${DISPLAY}`
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        const half = g.measureText(f.s).width / 2 + 8
        const x = half * 2 > api.w ? api.w / 2 : clamp(f.x, half, api.w - half)
        const y = Math.max(20, f.y - f.t * 30)
        // An edge in the canvas's own dark, so it reads over whatever is under it.
        g.strokeStyle = al(C.bg, 0.85)
        g.lineWidth = 5
        g.lineJoin = 'round'
        g.strokeText(f.s, x, y)
        text(g, f.s, x, y, size, f.col, 'center', 800)
        g.globalAlpha = 1
      }
      if (flashFx) {
        flashFx.t += dt
        if (flashFx.t > 0.25) flashFx = null
        else {
          g.globalAlpha = 0.25 * (1 - flashFx.t / 0.25)
          g.fillStyle = flashFx.col
          g.fillRect(0, 0, api.w, api.h)
          g.globalAlpha = 1
        }
      }
      if (phase === 'count') {
        g.fillStyle = al(C.bg, 0.55)
        g.fillRect(0, 0, api.w, api.h)
        text(g, count > 0.3 ? 'Ready' : 'Go', api.w / 2, api.h / 2, calm() ? 54 : 54 + 14 * (count > 0.3 ? (count - 0.3) / 0.6 : count / 0.3), count > 0.3 ? C.fg : C.you, 'center', 800)
      }
    }
    frame = requestAnimationFrame(loop)
  }
  frame = requestAnimationFrame(loop)

  // Only a press may start sound, and a phone stops it when the app is put away: asked for at Start and again on carrying on.
  const wakeSound = () => {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (Ctor) ac = ac ?? new Ctor()
      ac?.resume().catch(() => undefined)
    } catch {
      // No sound here.
    }
  }

  return {
    start() {
      wakeSound()
      letGo()
      game?.hush?.()
      api.score = 0
      opts.onScore(0)
      floats = []
      sparks = []
      flashFx = null
      shake = 0
      ending = null
      toBeat = opts.best()
      game = opts.make()
      count = 0.9
      setPhase('count')
      sTick()
    },
    pause,
    resume() {
      if (phase !== 'paused') return
      wakeSound()
      count = 0.9
      setPhase('count')
      sTick()
    },
    stop() {
      letGo()
      game?.hush?.()
      ending = null
      if (phase !== 'ready') setPhase('ready')
    },
    setMuted(on) {
      muted = on
      if (on) game?.hush?.()
    },
    destroy() {
      gone = true
      // Left in the moment before the card: the round was over, so its score counts.
      if (ending) told?.ended(ending.title, ending.line)
      ending = null
      cancelAnimationFrame(frame)
      game?.hush?.()
      game = null
      told = null
      phase = 'ready'
      watch.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('contextmenu', noMenu)
      removeEventListener('keydown', keydown, true)
      removeEventListener('keyup', keyup, true)
      document.removeEventListener('visibilitychange', hidden)
      removeEventListener('blur', pause)
    },
  }
}
