/**
 * Confetti when an achievement unlocks (ADR 0225, Colly 30 November 2026): paper in the brand's reds, the tier's own
 * metal and a fleck of the page's ink, thrown up from both lower corners to flutter down over the page. Like the gig
 * sparks (shared/src/celebrate.ts) it's a canvas laid over everything that takes no presses, gone once the last piece
 * lands, about two and a half seconds; and nothing at all where the person asked for less motion, as the pop-up's
 * words already say what happened.
 */
export function confetti(metal: string): void {
  if (!window.requestAnimationFrame || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = window.innerWidth
  const height = window.innerHeight
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000'
  document.body.appendChild(canvas)
  ctx.scale(ratio, ratio)
  const ink = getComputedStyle(document.body).color || '#ffffff'
  const colours = ['#ee3744', '#ee3744', '#f47a83', '#c41f2c', metal, metal, ink]
  interface Piece {
    x: number
    y: number
    vx: number
    vy: number
    w: number
    h: number
    spin: number
    turn: number
    flip: number
    c: string
    life: number
  }
  const pieces: Piece[] = []
  // A phone gets fewer than a desk: the same density on a smaller screen.
  const each = Math.round(Math.min(90, Math.max(45, width / 12)))
  for (const side of [0, 1]) {
    for (let i = 0; i < each; i++) {
      const angle = (side ? -Math.PI * 0.62 : -Math.PI * 0.38) + (Math.random() - 0.5) * 0.5
      const speed = Math.min(height, 900) * (0.017 + Math.random() * 0.014)
      pieces.push({
        x: side ? width + 8 : -8,
        y: height * 0.92,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: 6 + Math.random() * 5,
        h: 3 + Math.random() * 4,
        spin: Math.random() * Math.PI,
        turn: (Math.random() - 0.5) * 0.3,
        flip: Math.random() * Math.PI,
        c: colours[Math.floor(Math.random() * colours.length)]!,
        life: 2000 + Math.random() * 700,
      })
    }
  }
  let start = 0
  let last = 0
  const frame = (now: number) => {
    if (!start) start = last = now
    const t = now - start
    // As if at 60 a second whatever the screen's rate.
    const step = Math.min(now - last, 50) / 16.7
    last = now
    ctx.clearRect(0, 0, width, height)
    let alive = 0
    for (const p of pieces) {
      if (t > p.life || p.y > height + 20) continue
      alive++
      p.vx *= Math.pow(0.985, step)
      p.vy = p.vy * Math.pow(0.985, step) + 0.22 * step
      // Paper falls slowly once it's turned over: a cap on its speed down, and a sway.
      if (p.vy > 2.6) p.vy = 2.6
      p.x += (p.vx + Math.sin(t / 220 + p.flip) * 0.6) * step
      p.y += p.vy * step
      p.spin += p.turn * step
      const fade = Math.min(1, (p.life - t) / 400)
      ctx.globalAlpha = Math.max(0, fade)
      ctx.fillStyle = p.c
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.spin)
      // Seen edge-on as it tumbles.
      ctx.scale(1, Math.cos(t / 140 + p.flip))
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }
    if (alive && t < 3200) window.requestAnimationFrame(frame)
    else canvas.remove()
  }
  window.requestAnimationFrame(frame)
}
