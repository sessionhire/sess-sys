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
const vib = (ms: number) => {
  try {
    navigator.vibrate?.(ms)
  } catch {
    // Not every phone buzzes.
  }
}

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
const box = (g: G, x: number, y: number, w: number, h: number, r: number, fill?: string | null, stroke?: string | null, lw = 1) => {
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
const hud = (g: G, left: string, right: string, frac?: number | null, col?: string) => {
  const w = api.w
  if (frac != null) {
    box(g, 16, 8, w - 32, 4, 2, C.raise)
    box(g, 16, 8, Math.max(0, (w - 32) * clamp(frac, 0, 1)), 4, 2, col || C.you)
  }
  mono(g, left, 16, 26, 12.5, C.muted, 'left')
  mono(g, right, w - 16, 26, 12.5, C.muted, 'right')
}
const lives = (n: number) => '●'.repeat(Math.max(0, n)) + '○'.repeat(Math.max(0, 3 - n))
const button = (g: G, x: number, y: number, w: number, h: number, label: string, on = true) => {
  box(g, x, y, w, h, 6, on ? C.you : C.raise, on ? C.you : C.line)
  body(g, label, x + w / 2, y + h / 2 + 1, 15, on ? C.white : C.muted, 'center', 600)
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
/** A flight case: a tinted box with its corners and, where there's room, its name. */
const caseBox = (g: G, x: number, y: number, w: number, h: number, col: string, label?: string) => {
  const was = g.globalAlpha
  g.globalAlpha = was * 0.24
  box(g, x, y, w, h, 4, col)
  g.globalAlpha = was
  box(g, x, y, w, h, 4, null, col, 2)
  g.fillStyle = col
  for (const [cx, cy] of [
    [x + 5, y + 5],
    [x + w - 5, y + 5],
    [x + 5, y + h - 5],
    [x + w - 5, y + h - 5],
  ] as const) {
    g.beginPath()
    g.arc(cx, cy, 1.6, 0, 7)
    g.fill()
  }
  if (label && w > 54 && h > 18) body(g, label, x + w / 2, y + h / 2 + 1, Math.min(12, h * 0.5), C.fg, 'center')
  else if (label && h > 54 && w > 18) {
    g.save()
    g.translate(x + w / 2, y + h / 2)
    g.rotate(-Math.PI / 2)
    body(g, label, 0, 1, Math.min(12, w * 0.5), C.fg, 'center')
    g.restore()
  }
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
}
let floats: Float[] = []
let sparks: Spark[] = []
let flashFx: { col: string; t: number } | null = null
let shake = 0
let phase: Phase = 'ready'
let game: Game | null = null
let told: { score(n: number): void; ended(title: string, line: string): void } | null = null

/** What a game is given: the canvas's size, its score, and ways to say something happened. */
export const api = {
  w: 300,
  h: 400,
  score: 0,
  /** What Higher or lower weighs: the stock list's own products, or examples when it hasn't enough (kitReal says which). */
  kit: [] as Weighed[],
  kitReal: false,
  add(n: number) {
    api.score = Math.max(0, Math.round(api.score + n))
    told?.score(api.score)
  },
  float(s: string, x: number, y: number, col: string = C.fg, size = 17) {
    floats.push({ s, x, y, col, size, t: 0 })
  },
  burst(x: number, y: number, col: string, n = 14, power = 170) {
    if (calm()) return
    for (let i = 0; i < n; i++) {
      const a = R(0, 6.283)
      const v = R(0.3, 1) * power
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.4, col, t: 0, life: R(0.4, 0.9), s: R(2.5, 5) })
    }
  },
  shake(n = 6) {
    if (!calm()) shake = Math.max(shake, n)
  },
  flash(col: string) {
    if (!calm()) flashFx = { col, t: 0 }
  },
  end(title: string, line: string) {
    if (phase !== 'play') return
    told?.ended(title, line)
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
  lives,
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
  /** Carry on after a pause. */
  resume(): void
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
  floats = []
  sparks = []
  flashFx = null
  shake = 0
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
      game?.hush?.()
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
    const r = stage.getBoundingClientRect()
    const d = Math.min(devicePixelRatio || 1, 2.5)
    api.w = Math.max(200, r.width)
    api.h = Math.max(200, r.height)
    canvas.width = Math.round(api.w * d)
    canvas.height = Math.round(api.h * d)
    g.setTransform(d, 0, 0, d, 0, 0)
  }
  size()
  const watch = new ResizeObserver(size)
  watch.observe(stage)
  // The titles are Archivo at its heaviest, which nothing else on the page may have asked for yet.
  void document.fonts?.load(`800 20px Archivo`)
  void document.fonts?.load(`700 20px Archivo`)

  game = opts.make()
  setPhase('ready')

  const at = (e: PointerEvent): [number, number, number] => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top, e.pointerId]
  }
  const down = (e: PointerEvent) => {
    if (phase !== 'play') return
    e.preventDefault()
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // A pointer that's already gone.
    }
    game?.down?.(...at(e))
  }
  const move = (e: PointerEvent) => {
    if (phase === 'play') game?.move?.(...at(e))
  }
  const up = (e: PointerEvent) => {
    if (phase === 'play') game?.up?.(...at(e))
  }
  const noMenu = (e: Event) => e.preventDefault()
  // A key the game takes is the game's alone: the page under it doesn't scroll, and the app's own keys don't hear it.
  const keydown = (e: KeyboardEvent) => {
    // Escape leaves and Tab reaches the bar: those stay the page's.
    if (phase !== 'play' || e.metaKey || e.ctrlKey || e.altKey || e.key === 'Escape' || e.key === 'Tab') return
    if (e.repeat) {
      if (/^(Arrow| $)/.test(e.key)) e.preventDefault()
      return
    }
    if (game?.key && game.key(e.key) !== false) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  const keyup = (e: KeyboardEvent) => {
    if (phase === 'play') game?.keyup?.(e.key)
  }
  // Put away mid-round (another app, the screen locked): the round waits rather than running on unseen.
  const hidden = () => {
    if (document.hidden && phase === 'play') {
      game?.hush?.()
      setPhase('paused')
    }
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('contextmenu', noMenu)
  addEventListener('keydown', keydown, true)
  addEventListener('keyup', keyup, true)
  document.addEventListener('visibilitychange', hidden)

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
      if (phase === 'play') game.update(dt)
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
        g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s)
      }
      g.globalAlpha = 1
      floats = floats.filter((f) => (f.t += dt) < 1.1)
      for (const f of floats) {
        const k = Math.min(1, f.t * 8)
        g.globalAlpha = f.t > 0.7 ? (1.1 - f.t) / 0.4 : 1
        text(g, f.s, clamp(f.x, 70, api.w - 70), f.y - f.t * 30, f.size * (0.6 + 0.4 * k), f.col, 'center', 800)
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
        text(g, count > 0.3 ? 'Ready' : 'Go', api.w / 2, api.h / 2, 54, count > 0.3 ? C.fg : C.you, 'center', 800)
      }
    }
    frame = requestAnimationFrame(loop)
  }
  frame = requestAnimationFrame(loop)

  return {
    start() {
      try {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (Ctor) ac = ac ?? new Ctor()
        void ac?.resume()
      } catch {
        // No sound here.
      }
      game?.hush?.()
      api.score = 0
      opts.onScore(0)
      floats = []
      sparks = []
      flashFx = null
      shake = 0
      game = opts.make()
      count = 0.9
      setPhase('count')
      sTick()
    },
    resume() {
      if (phase === 'paused') setPhase('play')
    },
    setMuted(on) {
      muted = on
      if (on) game?.hush?.()
    },
    destroy() {
      gone = true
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
    },
  }
}
