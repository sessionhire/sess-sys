// @ts-nocheck
// The second lot of hidden games (ADR 0313): a platformer, two in three dimensions with a floor to walk or look up from,
// a road at night, and a puzzle. Drawn and tuned by playing, as games-a.ts and games-b.ts are; what they are given is typed
// (engine.ts), Cable run's floors are made and tested in shared/src/games.ts, and e2e/games.spec.ts plays every one.
import { cableFloor, cableGoes } from '@sh/shared'
import { SH, type MakeGame } from './engine.ts'

const { C, al, mix, R, RI, pick, clamp, ease, fade, round, ground, truss, person, calm, button, box, text, mono, body, hud, inR, glow, caseBox, api, beep, sGood, sBig, sBad, sTick, vib, line } = SH

const disc = (g, x, y, r, fill) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill() }
const oval = (g, x, y, rx, ry, fill) => { g.beginPath(); g.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, 7); g.fillStyle = fill; g.fill() }
const poly = (g, pts, fill, stroke, lw = 1) => {
  g.beginPath()
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
  g.closePath()
  if (fill) { g.fillStyle = fill; g.fill() }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke() }
}
/** The same numbers every time for the same seed: a venue is the same place on everyone's phone, so it can be learnt. */
const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
/** Yellow and black, as the edge of anything that moves is painted. */
const stripes = (g, x, y, w, h) => {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  g.fillStyle = C.black; g.fillRect(x, y, w, h); g.fillStyle = C.warn
  for (let i = -h; i < w + h; i += h * 1.6) poly(g, [[x + i, y + h], [x + i + h * 0.8, y + h], [x + i + h * 1.8, y], [x + i + h, y]], C.warn)
  g.restore()
}

/* 12. Get to the gig. The world is in tiles, y going down; a player's (x, y) is the middle of their feet. */
const VENUES = ['The pub', 'The theatre', 'The arena', 'The festival']
const RUN = 6.4, LEAP = 14.8, PULL = 40
function venueRun(level, salt = 0) {
  const r = seeded(level * 977 + 13 + salt), world = { solids: [], plats: [], goods: [], spills: [], dollies: [], stops: [{ x: 1.5, y: 10 }], goal: 0, gy: 10 }
  let x = 0, gy = 10
  const { solids, plats, goods, spills, dollies, stops } = world
  const floor = (n) => { solids.push({ x, y: gy, w: n, h: 24 - gy, k: 'floor' }); x += n }
  const flightCase = (cx, h, w = 1.5) => { for (let i = 0; i < h; i++) solids.push({ x: cx, y: gy - i - 1, w, h: 1, k: 'case', c: RI2(3) }) }
  const RI2 = (n) => Math.floor(r() * n)
  const good = (gx, y) => goods.push({ x: gx, y, k: RI2(3), got: false })
  const pieces = {
    gap() { const w = 2 + r() * Math.min(1.5, 0.6 + level * 0.15); for (const k of [0.2, 0.5, 0.8]) good(x + w * k, gy - 2.1 - Math.sin(k * Math.PI) * 0.7); x += w; floor(3.5) },
    cases() { const a = x + 2; flightCase(a, 1); flightCase(a + 1.5, 2); if (r() < 0.6) flightCase(a + 3, 1); good(a + 2.25, gy - 2.8); good(a + 0.75, gy - 1.8); floor(8) },
    up() { gy = Math.max(6, gy - (r() < 0.5 ? 1 : 2)); floor(4 + r() * 2); good(x - 2, gy - 0.8) },
    down() { gy = Math.min(11, gy + 2); floor(4.5); good(x - 2.5, gy - 0.8) },
    truss() { plats.push({ x: x + 1.4, y: gy - 2.2, w: 2.7 }, { x: x + 4.3, y: gy - 4.3, w: 2.9 }); for (const k of [4.9, 5.75, 6.6]) good(x + k, gy - 5.1); good(x + 2.7, gy - 3); if (level > 1 && r() < 0.6) spills.push({ x: x + 4.6, w: 1.5, y: gy }); floor(8.5) },
    spill() { spills.push({ x: x + 2.4, w: 1.2 + r() * 0.6, y: gy }); good(x + 3, gy - 2.3); floor(6.5) },
    dolly() { const n = 9 + r() * 2; dollies.push({ x: x + n - 2, y: gy, x0: x + 1.2, x1: x + n - 1.2, d: -1, v: 1.8 + Math.min(2.2, level * 0.35), out: 0 }); floor(n) },
    across() { const w = 5.6 + r(); plats.push({ x: x + 0.1, y: gy, w: 2, lift: true, ax: x + 0.1, bx: x + w - 2.1, ay: gy, by: gy, sp: 0.55 + Math.min(0.4, level * 0.05), ph: r() * 6 }); good(x + w / 2, gy - 1.9); x += w; floor(3.5) },
    lift() { if (gy < 9) return pieces.down(); plats.push({ x: x + 0.15, y: gy, w: 2.1, lift: true, ax: x + 0.15, bx: x + 0.15, ay: gy, by: gy - 3.4, sp: 0.6, ph: r() * 6 }); good(x + 1.2, gy - 4.6); x += 2.4; gy -= 3; floor(4) },
  }
  floor(6)
  const n = 11 + Math.min(12, level * 2), kinds = level === 1 ? ['gap', 'cases', 'up', 'truss', 'spill', 'down', 'gap', 'cases'] : Object.keys(pieces)
  let was = ''
  for (let i = 0; i < n; i++) {
    let k = kinds[RI2(kinds.length)]
    if (level === 1 && i === 7) k = 'dolly'
    if (level === 1 && i === 9) k = 'across'
    if (k === was || (k === 'up' && gy <= 6) || (k === 'down' && gy >= 11)) k = was === 'gap' ? 'cases' : 'gap'
    pieces[k](); was = k
    if (i % 3 === 2) { floor(1.2); stops.push({ x, y: gy }); floor(1.4) }
  }
  floor(13); world.goal = x - 7.5; world.gy = gy; world.end = x; world.time = Math.round((x / RUN) * Math.max(1.35, 2.6 - level * 0.11))
  return world
}
/**
 * `race` is a race at a table (ADR 0339, Race.tsx): one venue, built from the table's seed so it's the same for everyone
 * at it, with no lives to lose and no clock of its own. A fall costs the run back from the last lamp; the table says who
 * was first and when the doors open. The others are drawn where they last said they were, behind the player.
 */
function makeGig(race) {
  let level = race ? race.level - 1 : 0, said = 0, onStage = false, W, life = 3, time = 0, T = 0, sec = 99, done = 0, title = 0, stopAt = 0, safe = 0, cam = null
  const p = { x: 1.5, y: 10, vx: 0, vy: 0, on: null, face: 1, step: 0, coy: 0, want: 0 }, held = new Map(), keys = new Set()
  const HW = 0.28, HH = 1.45
  const next = () => { level++; W = venueRun(level, race ? race.seed : 0); time = W.time; stopAt = 0; done = 0; title = 2.2; sec = 99; place(W.stops[0]); cam = null }
  const place = (s) => { p.x = s.x; p.y = s.y; p.vx = p.vy = 0; p.on = null; p.face = 1; p.want = 0 }
  const lay = () => { const w = api.w, h = api.h, low = h < 430, bar = low ? 0 : 92, bh = low ? 60 : 68, by = h - bh - 14, bw = Math.min(low ? 78 : 86, (w - 60) / 4); return { w, h, low, field: h - bar, S: low ? clamp((h - 40) / 8.6, 24, 46) : clamp(w / 10.5, 30, 54), left: { x: 14, y: by, w: bw, h: bh }, right: { x: 14 + bw + 10, y: by, w: bw, h: bh }, jump: { x: w - bw * 1.6 - 14, y: by, w: bw * 1.6, h: bh } } }
  const on = (x) => { const L = lay(); return x > L.w * 0.56 ? 'jump' : x < L.right.x - 5 ? 'left' : 'right' }
  const has = (k) => keys.has(k) || [...held.values()].includes(k)
  const leap = () => { p.want = 0.13 }
  const lost = (say) => {
    if (safe > 0 || done) return
    if (!race) life--; sBad(); api.shake(9); api.flash(C.bad); vib(50)
    const L = lay(); api.float(say, L.w / 2, L.field * 0.4, C.bad, 21)
    if (life <= 0) { api.end('Off to first aid', `You got as far as ${VENUES[(level - 1) % 4].replace('The', 'the')}, venue ${level}.`); return }
    place(W.stops[stopAt]); safe = 1.6
  }
  const step = (dt) => {
    const dir = done ? 0 : (has('right') ? 1 : 0) - (has('left') ? 1 : 0), grip = p.on ? 60 : 34
    p.vx += clamp(dir * RUN - p.vx, -grip * dt, grip * dt); if (dir) p.face = dir
    p.step = p.on && Math.abs(p.vx) > 0.4 ? p.step + Math.abs(p.vx) * dt * 2.3 : 0
    if (p.on) p.coy = 0.1; else p.coy -= dt
    p.want -= dt
    if (p.want > 0 && p.coy > 0 && !done) { p.vy = -LEAP; p.on = null; p.coy = 0; p.want = 0; beep(320, 0.09, 'triangle', 0.05); beep(480, 0.08, 'triangle', 0.04, 0.05) }
    // Let go early and it's a hop.
    p.vy += PULL * (p.vy < -4 && !has('jump') ? 2.3 : 1) * dt; p.vy = Math.min(p.vy, 18)
    for (const m of W.plats) if (m.lift) { const k = (1 - Math.cos(T * m.sp * 2 + m.ph)) / 2, nx = m.ax + (m.bx - m.ax) * k, ny = m.ay + (m.by - m.ay) * k; if (p.on === m) { p.x += nx - m.x; p.y = ny } m.was = m.y; m.x = nx; m.y = ny }
    p.x = Math.max(0.4, p.x + p.vx * dt)
    const near = W.solids.filter((s) => s.x < p.x + 1 && s.x + s.w > p.x - 1)
    for (const s of near) if (p.x + HW > s.x && p.x - HW < s.x + s.w && p.y > s.y + 0.02 && p.y - HH < s.y + s.h) { p.x = p.x < s.x + s.w / 2 ? s.x - HW : s.x + s.w + HW; p.vx = 0 }
    const was = p.y; p.y += p.vy * dt; const fell = p.vy; let stood = null
    for (const s of near) if (p.x + HW > s.x && p.x - HW < s.x + s.w && p.y > s.y && p.y - HH < s.y + s.h) { if (p.vy >= 0 && was <= s.y + 0.35) { p.y = s.y; p.vy = 0; stood = s } else if (p.vy < 0) { p.y = s.y + s.h + HH; p.vy = 0 } }
    if (p.vy >= 0) for (const m of W.plats) if (p.x + HW > m.x && p.x - HW < m.x + m.w && was <= Math.max(m.y, m.was ?? m.y) + 0.12 && p.y >= m.y - (p.on === m ? 0.2 : 0)) { p.y = m.y; p.vy = 0; stood = m }
    if (stood && !p.on && fell > 9) beep(110, 0.05, 'sine', 0.06)
    p.on = stood
  }
  next()
  return {
    update(dt) {
      T += 0; title = Math.max(0, title - dt); safe = Math.max(0, safe - dt)
      for (let i = 0; i < 3; i++) { T += dt / 3; step(dt / 3) }
      if (race && (said += dt) >= 0.12) { said = 0; race.at(p.x, p.y, (p.face > 0 ? 1 : 0) | (p.on ? 2 : 0) | (onStage ? 4 : 0)) }
      if (done) { if (!race && (done -= dt) <= 0) next(); return }
      if (!race) time -= dt; if (time < 10 && Math.ceil(time) < sec) { sec = Math.ceil(time); sTick() }
      const L = lay(), at = (x, y) => [(x - cam.x) * L.S, (y - cam.y) * L.S]
      for (const d of W.dollies) {
        if (d.out) { d.out += dt; continue }
        d.x += d.d * d.v * dt; if (d.x < d.x0) d.d = 1; if (d.x > d.x1) d.d = -1
        if (Math.abs(d.x - p.x) < 0.95 && p.y > d.y - 1.15 && p.y - HH < d.y) {
          if (p.vy > 1 && p.y < d.y - 0.55) { d.out = 0.01; p.vy = has('jump') ? -LEAP : -9; p.on = null; api.add(20); sGood(); vib(12); if (cam) { const [x, y] = at(d.x, d.y - 1.6); api.float('+20', x, y, C.good); api.burst(x, y + 30, C.warn, 14) } }
          else if (!safe) { lost('Runaway dolly'); return }
        }
      }
      for (const o of W.goods) if (!o.got && Math.abs(o.x - p.x) < 0.65 && Math.abs(o.y - (p.y - 0.75)) < 0.95) { o.got = true; api.add(10); beep(880, 0.07, 'triangle', 0.05); beep(1320, 0.09, 'triangle', 0.04, 0.05); if (cam) { const [x, y] = at(o.x, o.y); api.float('+10', x, y - 14, C.good, 15); api.burst(x, y, C.warn, 7, 110) } }
      for (const s of W.spills) if (p.on && Math.abs(p.y - s.y) < 0.05 && p.x > s.x + 0.1 && p.x < s.x + s.w - 0.1) { lost('Slipped on a pint'); return }
      for (let i = stopAt + 1; i < W.stops.length; i++) if (p.x > W.stops[i].x && p.y <= W.stops[i].y + 0.1) { stopAt = i; beep(560, 0.08, 'sine', 0.05) }
      if (p.y > 15.5) { lost('Mind the gap'); return }
      if (race && p.x > W.goal && p.on) { done = 1; onStage = true; keys.clear(); held.clear(); p.vx = 0; race.done(); race.at(p.x, p.y, 7); sBig(); vib(25); api.float('On stage', L.w / 2, L.field * 0.34, C.good, 26); api.burst(L.w * 0.5, L.field * 0.4, C.you, 34, 280); return }
      if (p.x > W.goal && p.on) { const left = Math.max(0, Math.ceil(time)), pts = 100 + left * 3; done = 2; keys.clear(); p.vx = 0; api.add(pts); sBig(); vib(25); api.float(`On stage  +${pts}`, L.w / 2, L.field * 0.34, C.good, 26); api.burst(L.w * 0.5, L.field * 0.4, C.you, 34, 280); return }
      if (!race && time <= 0) api.end('Doors are open', `You were ${Math.max(1, Math.round(W.goal - p.x))} metres from the stage at ${VENUES[(level - 1) % 4].replace('The', 'the')}, venue ${level}.`)
    },
    down(x, y, id) { const k = on(x); held.set(id, k); if (k === 'jump') leap() },
    move(x, y, id) { if (!held.has(id) || held.get(id) === 'jump') return; const k = on(x); if (k !== 'jump') held.set(id, k) },
    up(x, y, id) { held.delete(id) },
    key(k) { k = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'jump', w: 'jump', ' ': 'jump' }[k]; if (!k) return false; if (k === 'jump') leap(); keys.add(k) },
    keyup(k) { keys.delete({ ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'jump', w: 'jump', ' ': 'jump' }[k]) },
    draw(g) {
      const L = lay(), { w, h, S, field } = L, still = calm(), v = (level - 1) % 4, vw = w / S, vh = field / S
      const tx = clamp(p.x - vw * (0.42 - p.face * 0.08), 0, Math.max(0, W.end - vw)), ty = Math.min(p.y - vh * 0.6, 14 - vh)
      if (!cam) cam = { x: tx, y: ty }; else { cam.x += (tx - cam.x) * 0.12; cam.y += (ty - cam.y) * 0.09 }
      const X = (x) => (x - cam.x) * S, Y = (y) => (y - cam.y) * S, seen = (x, n) => x < cam.x + vw + 1 && x + n > cam.x - 1
      g.save(); g.beginPath(); g.rect(0, 0, w, field); g.clip()
      const far = (k, gap, fn) => { const o = cam.x * S * k, i0 = Math.floor(o / gap) - 1; for (let i = i0; i * gap - o < w + gap; i++) fn(i * gap - o, i) }, hor = Y(9.6)
      const floorCol = [C.warn, C.bad, C.mid, C.good][v], wall = mix([C.warn, C.you, C.video, C.audio][v], C.black, 0.86)
      g.fillStyle = fade(g, 0, field, mix(wall, C.black, 0.55), wall); g.fillRect(0, 0, w, field)
      if (v === 0) {
        far(0.35, S * 1.1, (x, i) => { for (let j = 0; j < field / (S * 0.36); j++) box(g, x + (j % 2) * S * 0.55, j * S * 0.36, S * 1.04, S * 0.3, 1, al(C.warn, 0.028 + ((i * 7 + j * 3) % 5) * 0.006)) })
        far(0.35, S * 7, (x) => { const y = hor - S * 4.6; glow(g, x + S * 1.5, y + S, S * 3, C.warn, 0.16); box(g, x, y, S * 3, S * 2.3, S * 0.4, al(C.warn, 0.4), mix(C.warn, C.black, 0.6), 4); line(g, [[x + S * 1.5, y], [x + S * 1.5, y + S * 2.3]], mix(C.warn, C.black, 0.6), 3); line(g, [[x, y + S * 1.2], [x + S * 3, y + S * 1.2]], mix(C.warn, C.black, 0.6), 3) })
      } else if (v === 1) {
        far(0.35, S * 0.8, (x) => { const gr = g.createLinearGradient(x, 0, x + S * 0.8, 0); gr.addColorStop(0, al(C.you, 0.06)); gr.addColorStop(0.45, al(C.you, 0.24)); gr.addColorStop(1, al(C.black, 0.35)); g.fillStyle = gr; g.fillRect(x, 0, S * 0.8 + 1, field) })
        far(0.35, S * 3.2, (x) => { oval(g, x + S * 1.6, hor - S * 7, S * 1.7, S * 1.1, mix(C.you, C.black, 0.72)); line(g, [[x, hor - S * 7], [x + S * 1.6, hor - S * 5.95], [x + S * 3.2, hor - S * 7]], al(C.warn, 0.5), 2) })
      } else if (v === 2) {
        for (let j = 0; j < 7; j++) far(0.2 + j * 0.02, S * 0.42, (x, i) => disc(g, x + (j % 2) * S * 0.2, hor - S * (0.6 + j * 0.62), S * 0.13, al([C.pale, C.video, C.audio, C.muted][(i * 5 + j * 3) & 3], 0.1 + j * 0.015)))
        far(0.35, S * 6, (x) => { truss(g, x, hor - S * 7.4, S * 6, S * 0.5, C.mid); for (const k of [1, 3, 5]) { const a = still ? 0 : Math.sin(T * 0.8 + k + x * 0.001) * 0.35, lx = x + k * S, ly = hor - S * 6.8; poly(g, [[lx, ly], [lx + Math.sin(a) * S * 7 - S, ly + S * 7], [lx + Math.sin(a) * S * 7 + S, ly + S * 7]], al([C.audio, C.video, C.you][k % 3], 0.09)); disc(g, lx, ly, 4, C.pale) } })
      } else {
        far(0.04, 97, (x, i) => disc(g, x + ((i * 53) % 61), (((i * 137) % 97) + 97) % 97 / 97 * hor * 0.7, 1 + (i & 1) * 0.6, al(C.white, 0.6)))
        disc(g, w * 0.8, field * 0.16, 20, al(C.pale, 0.9)); disc(g, w * 0.8 - 8, field * 0.16 - 4, 17, mix(wall, C.black, 0.5))
        far(0.3, S * 9, (x) => { poly(g, [[x, hor], [x + S * 0.4, hor - S * 2.2], [x + S * 2.2, hor - S * 4.4], [x + S * 4, hor - S * 2.6], [x + S * 5.8, hor - S * 4.4], [x + S * 7.6, hor - S * 2.2], [x + S * 8, hor]], mix(C.video, C.black, 0.72), al(C.video, 0.5), 2); far(0, 1e9, () => {}); for (let k = 0; k < 10; k++) disc(g, x + S * (0.6 + k * 0.76), hor - S * (2 + Math.sin(k) * 0.12), 2.2, C.warn) })
      }
      g.fillStyle = al(C.black, 0.25); g.fillRect(0, 0, w, field)
      const FL = mix(floorCol, C.black, v === 2 ? 0.6 : 0.72)
      for (const s of W.solids) if (seen(s.x, s.w)) {
        const x = X(s.x), y = Y(s.y), sw = s.w * S, sh = s.h * S
        if (s.k === 'case') { caseBox(g, x, y, sw, sh, [C.audio, C.light, C.video][s.c]); continue }
        g.fillStyle = fade(g, y, y + S * 4, mix(FL, C.black, 0.35), C.black); g.fillRect(x, y, sw + 0.5, sh)
        for (let i = Math.ceil(s.x); i < s.x + s.w; i++) { g.fillStyle = al(C.black, 0.35); g.fillRect(X(i), y + S * 0.16, 1.5, S * 0.75) }
        box(g, x, y, sw + 0.5, S * 0.17, 2, fade(g, y, y + S * 0.17, mix(FL, C.white, 0.35), FL))
        if (v === 3) for (let i = Math.ceil(s.x * 2.5); i < (s.x + s.w) * 2.5; i++) line(g, [[X(i / 2.5), y + 1], [X(i / 2.5) + ((i * 7) % 5) - 2, y - 4 - ((i * 13) % 5)]], mix(C.good, C.black, 0.45), 2)
      }
      for (const m of W.plats) if (seen(m.x, m.w)) {
        const x = X(m.x), y = Y(m.y), mw = m.w * S
        if (!m.lift) { truss(g, x, y, mw, S * 0.42, C.pale); continue }
        if (m.ay !== m.by) for (const k of [0.12, 0.88]) line(g, [[x + mw * k, Y(m.by) - 8], [x + mw * k, field]], al(C.muted, 0.35), 3); else line(g, [[X(m.ax), y + S * 0.3], [X(m.bx + m.w), y + S * 0.3]], al(C.muted, 0.35), 3)
        box(g, x, y, mw, S * 0.34, 3, fade(g, y, y + S * 0.34, C.pale, C.mid)); stripes(g, x + 3, y + S * 0.15, mw - 6, S * 0.14)
      }
      for (const s of W.spills) if (seen(s.x, s.w)) { const x = X(s.x), y = Y(s.y) + 2, sw = s.w * S; glow(g, x + sw / 2, y, sw * 0.8, C.warn, 0.3); oval(g, x + sw / 2, y + 2, sw / 2, 5, C.warn); oval(g, x + sw * 0.42, y + 1, sw * 0.3, 2, mix(C.warn, C.white, 0.6)); g.save(); g.translate(x + sw * 0.72, y - 5); g.rotate(1.45); poly(g, [[-6, -9], [6, -9], [4.5, 9], [-4.5, 9]], al(C.pale, 0.35), C.pale, 1.5); g.restore() }
      W.stops.forEach((s, i) => { if (!i || !seen(s.x, 1)) return; const x = X(s.x), y = Y(s.y), lit = i <= stopAt; line(g, [[x, y], [x, y - S * 1.5]], C.muted, 3); if (lit) glow(g, x, y - S * 1.6, S * 0.7, C.good, 0.4); disc(g, x, y - S * 1.6, 6, lit ? C.good : C.mid) })
      // The stage.
      { const x = X(W.goal - 0.6), y = Y(W.gy), sw = 6.5 * S, top = y - S * 5.4; if (x < w + 40) {
        g.fillStyle = al(C.black, 0.6); g.fillRect(x + S * 0.4, top, sw - S * 0.8, S * 5.4); for (const k of [0.25, 0.5, 0.75]) { const lx = x + sw * k, a = still ? 0 : Math.sin(T * 1.6 + k * 9) * 0.3; poly(g, [[lx, top + S * 0.5], [lx + (a - 0.18) * S * 5, y], [lx + (a + 0.18) * S * 5, y]], al([C.audio, C.you, C.video][Math.round(k * 4) - 1], done ? 0.4 : 0.2)); disc(g, lx, top + S * 0.5, 5, C.white) }
        for (const k of [0, 6.1]) { g.save(); g.translate(x + k * S + S * 0.4, top); g.rotate(Math.PI / 2); truss(g, 0, 0, S * 5.4, S * 0.4, C.pale); g.restore() } truss(g, x, top, sw, S * 0.45, C.pale)
        for (const k of [0.9, 4.7]) for (let j = 0; j < 3; j++) { box(g, x + k * S, y - S * (0.75 * (j + 1)), S * 0.9, S * 0.72, 2, C.panel, C.line); disc(g, x + (k + 0.45) * S, y - S * (0.75 * j + 0.38), S * 0.24, C.black); disc(g, x + (k + 0.45) * S, y - S * (0.75 * j + 0.38), S * 0.09, C.mid) }
        box(g, x + sw / 2 - 38, top - 26, 76, 24, 4, C.you); text(g, 'STAGE', x + sw / 2, top - 13, 15, C.white, 'center', 800) } }
      for (const o of W.goods) if (!o.got && seen(o.x, 1)) { const x = X(o.x), y = Y(o.y) + (still ? 0 : Math.sin(T * 3.2 + o.x) * 3), u = S * 0.24; glow(g, x, y, S * 0.6, C.warn, 0.28)
        if (o.k === 0) { for (const k of [1, 0.68]) { g.beginPath(); g.arc(x, y, u * k, 0, 7); g.strokeStyle = k === 1 ? C.warn : mix(C.warn, C.black, 0.25); g.lineWidth = 3; g.stroke() } }
        else if (o.k === 1) { g.save(); g.translate(x, y); g.rotate(0.7); box(g, -u * 0.28, -u * 0.2, u * 0.56, u * 1.35, 2, C.warn); disc(g, 0, -u * 0.45, u * 0.55, C.pale); line(g, [[-u * 0.5, -u * 0.4], [u * 0.5, -u * 0.4]], C.mid, 1.5); g.restore() }
        else { box(g, x - u, y - u * 0.55, u * 1.5, u * 1.1, 2, C.warn); poly(g, [[x + u * 0.5, y - u * 0.4], [x + u * 1.1, y - u * 0.8], [x + u * 1.1, y + u * 0.8], [x + u * 0.5, y + u * 0.4]], C.pale); disc(g, x - u * 0.3, y, u * 0.25, C.black) } }
      for (const d of W.dollies) if (d.out < 0.7 && seen(d.x - 1, 2)) { g.save(); g.translate(X(d.x), Y(d.y) + (d.out ? d.out * d.out * 900 - d.out * 180 : 0)); if (d.out) g.rotate(d.out * 3); const rock = still || d.out ? 0 : Math.sin(T * 18 + d.x) * 0.02; g.rotate(rock); caseBox(g, -S * 0.62, -S * 1.12, S * 1.24, S * 0.84, C.bad); box(g, -S * 0.75, -S * 0.3, S * 1.5, S * 0.12, 2, C.warn); for (const k of [-0.55, 0.55]) { disc(g, k * S, -S * 0.1, S * 0.12, C.black); disc(g, k * S, -S * 0.1, S * 0.05, C.muted) } if (!d.out) for (const k of [0.5, 0.75]) line(g, [[-d.d * S * 0.9, -S * k], [-d.d * S * (1.15 + k * 0.3), -S * k]], al(C.pale, 0.5), 2); g.restore() }
      // The others at the table, where they last said they were: let through, so the player is never lost among them.
      if (race) for (const o of race.others()) if (seen(o.x - 1, 2)) { const x = X(o.x), y = Y(o.y), air = !(o.f & 2), up = o.f & 4, a = Math.sin(o.step); g.globalAlpha = 0.5; person(g, x, y, S * 1.55, o.col, { face: o.f & 1 ? 1 : -1, step: air ? 1.2 : o.step, arms: up ? [[-1.4, -2.2], [1.4, -2.2]] : air ? [[-1.7, -0.6], [1.7, -0.6]] : [[-0.6 + a * 1.4, 2], [0.6 - a * 1.4, 2]] }); g.globalAlpha = 0.9; mono(g, o.name, x, y - S * 1.85, 11, C.pale, 'center'); g.globalAlpha = 1 }
      // The player: hands up in the air, arms swinging on a run.
      if (!(safe && !still && Math.floor(T * 14) % 2)) { const a = Math.sin(p.step), air = !p.on, x = X(p.x), y = Y(p.y); oval(g, x, Y(p.y) + 1, S * 0.3, 3, al(C.black, p.on ? 0.5 : 0)); person(g, x, y, S * 1.55, C.you, { face: p.face, step: air ? 1.2 : p.step, arms: done ? [[-1.4, -2.2], [1.4, -2.2]] : air ? [[-1.7, -0.6], [1.7, -0.6]] : [[-0.6 + a * 1.4, 2], [0.6 - a * 1.4, 2]] }); const u = (S * 1.55) / 7; g.beginPath(); g.arc(x + p.face * u * 0.15, y - u * 6.45, u * 0.88, Math.PI, 0); g.fillStyle = C.warn; g.fill(); box(g, x + p.face * u * 0.15 - u * (p.face > 0 ? 0.9 : 1.4), y - u * 6.55, u * 2.3, u * 0.28, 1, C.warn); g.fillStyle = al(C.pale, 0.85); g.fillRect(x - u * 0.85, y - u * 4.1, u * 1.7, u * 0.35) }
      g.restore()
      g.fillStyle = fade(g, 0, 48, al(C.bg, 0.9), al(C.bg, 0)); g.fillRect(0, 0, w, 48)
      if (race) { const left = race.left(); hud(g, `${VENUES[v]}  ·  ${Math.max(0, Math.ceil(left))} s`, race.place(Math.max(0, Math.round(W.goal - p.x)), onStage), clamp(p.x / W.goal, 0, 1), left < 10 ? C.bad : C.you) }
      else hud(g, `Venue ${level}  ·  ${Math.max(0, Math.ceil(time))} s`, { lives: life }, time / W.time, time < 10 ? C.bad : C.you)
      if (title > 0) { g.globalAlpha = Math.min(1, title * 2); text(g, VENUES[v], w / 2, field * 0.26, 30, C.fg, 'center', 800); body(g, 'The stage is to the right', w / 2, field * 0.26 + 27, 15, C.fg); g.globalAlpha = 1 }
      g.globalAlpha = L.low ? 0.72 : 1
      for (const [k, b] of [['left', L.left], ['right', L.right], ['jump', L.jump]]) { const d = has(k); box(g, b.x, b.y + 3, b.w, b.h, 10, C.black); box(g, b.x, b.y + (d ? 2 : 0), b.w, b.h, 10, fade(g, b.y, b.y + b.h, d ? C.line : C.raise, C.panel), d ? C.you : C.muted, 2); const cx = b.x + b.w / 2, cy = b.y + b.h / 2 + (d ? 2 : 0); if (k === 'jump') text(g, 'Jump', cx, cy + 1, 19, C.fg, 'center', 800); else { const q = k === 'left' ? -1 : 1; poly(g, [[cx + q * 11, cy], [cx - q * 8, cy - 11], [cx - q * 8, cy + 11]], C.fg) } }
      g.globalAlpha = 1
    },
  }
}

/* 13. Night drive. Metres down the road; x is across it, -1 and 1 its edges, and we drive on the left. */
function makeDrive() {
  const SEG = 5, FAR = 46, CAM = 1.55, HALF = 3.6, bends = [R(0, 9), R(0, 9), R(0, 9)]
  let z = 0, sp = 18, x = -0.5, sx = 0, load = 100, sway = 0, lean = 0, brake = 0, wheel = 0, T = 0, next = 90, things = [], clear = 0, told = 0, hum = 0, bump = 0, out = false, count = 0
  const held = new Map(), keys = new Set()
  const has = (k) => keys.has(k) || [...held.values()].includes(k)
  const inn = () => clamp(z / 300, 0, 1)
  const curve = (d) => (Math.sin(d / 97 + bends[0]) * 1.1 + Math.sin(d / 41 + bends[1]) * 0.7) * clamp(d / 260, 0, 1)
  const hill = (d) => (Math.sin(d / 73 + bends[2]) * 2.4 + Math.sin(d / 31) * 0.8) * clamp(d / 260, 0, 1)
  const lay = () => { const w = api.w, h = api.h, low = h < 430, dash = low ? h * 0.27 : clamp(h * 0.24, 120, 190); return { w, h, low, dash, view: h - dash, brake: { x: w / 2 - 52, y: h - 62, w: 104, h: 48 } } }
  const at = (px, py) => { const b = lay().brake; return inR(px, py, { x: b.x - 6, y: b.y - 6, w: b.w + 12, h: b.h + 20 }) ? 'brake' : px < api.w / 2 ? 'left' : 'right' }
  const hit = (n, say, col = C.bad) => { load = Math.max(0, load - n); lean = clamp(lean + (Math.random() < 0.5 ? -1 : 1) * n * 0.02, -0.5, 0.5); sBad(); vib(n > 12 ? 60 : 25); api.shake(n > 12 ? 10 : 5); if (n > 12) api.flash(col); api.float(say, api.w / 2, lay().view * 0.62, col, 20) }
  const add = (k, d, ax, more = {}) => things.push({ k, z: z + d, x: ax, ...more })
  const spawn = () => {
    count++
    const hard = clamp(z / 3500, 0, 1), d = 260, kinds = ['pothole', 'pothole', 'car', 'cones', 'sheep', 'car', ...(z > 700 ? ['tractor', 'car', 'cones'] : []), ...(z > 1500 ? ['flock', 'car'] : [])]
    let k = count % 9 === 0 ? 'strap' : pick(kinds)
    if (k === 'car' && clear > z) k = 'pothole'
    if (k === 'pothole') for (let i = 0; i < 1 + RI(0, hard * 2); i++) add('pothole', d + i * 9, R(-0.8, 0.8))
    else if (k === 'car') add('car', d + 60, 0.5, { v: -R(13, 19) })
    else if (k === 'cones') { const s = Math.random() < 0.7 ? -0.5 : 0.5; for (let i = 0; i < 5; i++) add('cone', d + i * 7, s + (s < 0 ? -0.3 : 0.3) * (1 - i / 3)); if (s < 0) clear = z + d + 60 }
    else if (k === 'sheep') add('sheep', d, R(-0.9, 0.9), { vx: pick([-1, 1]) * R(0.05, 0.22) })
    else if (k === 'flock') { const s = pick([-1, 1]); for (let i = 0; i < 4; i++) add('sheep', d + i * 5, s * R(0.15, 1), { vx: -s * R(0.02, 0.1) }) }
    else if (k === 'tractor') { add('tractor', d - 60, -0.5, { v: 8 }); clear = z + d + 40 }
    else add('strap', d, R(-0.7, 0.7))
    next = z + R(0.75, 1.25) * (58 - hard * 28) * (k === 'cones' ? 1.5 : 1)
  }
  return {
    update(dt) {
      T += dt; const top = 20 + Math.min(27, z / 130), stop = has('brake'), dir = (has('right') ? 1 : 0) - (has('left') ? 1 : 0)
      const verge = Math.abs(x) > 1
      sp += stop ? -15 * dt : (Math.min(top, verge ? 14 : 99) - sp) * dt * (verge ? 1.4 : 0.5); sp = Math.max(6, sp)
      brake = stop && sp > 9 ? brake + dt : 0; if (brake > 0.55) { load -= 11 * dt; lean = clamp(lean + dt * 0.4, -0.5, 0.5); if (told <= 0) { told = 1.4; api.float('Easy on the brake', api.w / 2, lay().view * 0.7, C.warn, 17) } }
      told -= dt; wheel += (dir * 1.3 - wheel) * Math.min(1, dt * 9); sx += (dir * (0.75 + sp * 0.017) - sx) * Math.min(1, dt * 7)
      x += (sx - curve(z) * sp * sp * 0.00042) * dt; x = clamp(x, -1.5, 1.5); sway += (sx * 0.12 + curve(z) * 0.05 - sway) * Math.min(1, dt * 4); lean *= Math.pow(0.6, dt)
      if (verge) { load -= 9 * dt; bump = 1; if (!out) { out = true; vib(30); api.float('On the verge', api.w / 2, lay().view * 0.7, C.warn, 17) } } else out = false
      const went = z; z += sp * dt; if (Math.floor(z / 5) > Math.floor(went / 5)) api.add(1)
      if ((hum -= dt) <= 0) { hum = 0.16; beep(46 + sp * 1.7, 0.2, 'sawtooth', verge ? 0.03 : 0.014) }
      bump = Math.max(0, bump - dt * 4)
      if (z > next) spawn()
      for (const o of things) {
        if (o.gone) { o.gone += dt; continue }
        const before = o.z - went; o.z += (o.v ?? 0) * dt; if (o.vx) { o.x += o.vx * dt; if (Math.abs(o.x) > 0.95) o.vx *= -1 }
        if (before < 2.2 || o.z - z > 2.2) continue
        const off = Math.abs(o.x - x)
        if (o.k === 'pothole' && off < 0.36) { o.hit = true; bump = 1; hit(7, 'Pothole') }
        else if (o.k === 'cone' && off < 0.34) { o.gone = 0.01; o.dir = o.x < x ? -1 : 1; hit(6, 'Cone') }
        else if (o.k === 'sheep' && off < 0.4) { o.gone = 0.01; o.dir = o.x < x ? -1 : 1; hit(14, 'Baa!') }
        else if (o.k === 'car') { if (off < 0.56) { hit(32, 'Horn!'); sp *= 0.5; o.gone = 9; [330, 415].forEach((f) => beep(f, 0.5, 'square', 0.04)) } else if (off < 0.8) { api.add(15); sGood(); api.float('Close shave  +15', api.w * 0.6, lay().view * 0.55, C.good) } }
        else if (o.k === 'tractor' && off < 0.6) { hit(24, 'Into the tractor'); sp = 7; o.gone = 9 }
        else if (o.k === 'tractor') { api.add(10); api.float('Past it  +10', api.w * 0.4, lay().view * 0.55, C.good) }
        else if (o.k === 'strap' && off < 0.4) { o.gone = 9; load = Math.min(100, load + 18); api.add(10); sBig(); api.float('Strapped down  +10', api.w / 2, lay().view * 0.55, C.good) }
      }
      things = things.filter((o) => o.z > z - 4 && !(o.gone > 1.2))
      if (load <= 0) { load = 0; api.end('The load has gone everywhere', `You got ${(z / 1000).toFixed(1)} km towards home.`) }
    },
    down(a, b, id) { held.set(id, at(a, b)) },
    move(a, b, id) { if (held.has(id) && held.get(id) !== 'brake') { const k = at(a, b); if (k !== 'brake') held.set(id, k) } },
    up(a, b, id) { held.delete(id) },
    key(k) { k = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'brake', s: 'brake', ' ': 'brake' }[k]; if (!k) return false; keys.add(k) },
    keyup(k) { keys.delete({ ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'brake', s: 'brake', ' ': 'brake' }[k]) },
    draw(g) {
      const L = lay(), { w, h, view, dash } = L, still = calm(), F = Math.min(w * 1.15, view * 1.25), hor = view * 0.44 + (still ? 0 : Math.sin(T * 40) * bump * 2)
      const sky = mix(C.audio, C.black, 0.88)
      g.save(); g.beginPath(); g.rect(0, 0, w, view + 6); g.clip()
      g.fillStyle = fade(g, 0, hor, C.black, sky); g.fillRect(0, 0, w, view)
      const turn = z * 0.02 + curve(z) * 24
      for (let i = 0; i < 44; i++) disc(g, (((i * 97.3 - turn * 0.6) % (w + 40)) + w + 40) % (w + 40) - 20, 40 + ((i * 61.7) % Math.max(20, hor - 60)), i % 5 ? 0.9 : 1.6, al(C.white, 0.35 + (i % 4) * 0.15))
      const mx = w * 0.76 - curve(z) * 12; glow(g, mx, hor * 0.42, 60, C.pale, 0.16); disc(g, mx, hor * 0.42, 17, C.pale); disc(g, mx - 5, hor * 0.42 - 3, 3.4, C.muted); disc(g, mx + 6, hor * 0.42 + 5, 2.4, C.muted)
      g.beginPath(); g.moveTo(0, view); for (let i = 0; i <= 24; i++) { const a = i / 24 * 9 + turn * 0.012; g.lineTo((w * i) / 24, hor - 14 - Math.sin(a) * 12 - Math.sin(a * 2.7) * 6) } g.lineTo(w, view); g.closePath(); g.fillStyle = mix(C.audio, C.black, 0.93); g.fill()
      // The road, worked out from here to the horizon, then painted from the horizon back.
      const base = Math.floor(z / SEG), part = z / SEG - base, h0 = hill(z), rows = []; let bend = 0, off = 0
      for (let i = 0; i <= FAR; i++) { const d = Math.max(1.1, (i - part) * SEG), k = F / d; rows.push({ d, k, cx: w / 2 + (off - x * HALF) * k, y: hor + (CAM - (hill((base + i) * SEG) - h0)) * k, i: base + i }); bend += curve((base + i) * SEG) * 0.055; off += bend }
      // Headlights: bright just ahead, gone by the horizon.
      const lit = (d) => clamp(1.12 - d / 105, 0, 1) ** 1.6
      const spot = (d, ax) => { const i = clamp(d / SEG + part, 0, FAR - 0.01), a = rows[Math.floor(i)], b = rows[Math.floor(i) + 1], t = i - Math.floor(i), k = F / Math.max(1.1, d); return { k, x: a.cx + (b.cx - a.cx) * t * (a.d / Math.max(1.1, d)) ** 0 + ax * HALF * k, y: hor + (CAM - (hill(z + d) - h0)) * k } }
      const byRow = new Map(); for (const o of things) { const d = o.z - z; if (d < 1.4 || d > (FAR - 1) * SEG) continue; const i = Math.floor(d / SEG + part); byRow.set(i, [...(byRow.get(i) ?? []), o]) }
      const grass = mix(C.good, C.black, 0.72), road = mix(C.mid, C.black, 0.2)
      for (let i = FAR - 1; i >= 0; i--) {
        const a = rows[i], b = rows[i + 1], l = lit(a.d), odd = a.i % 2, q = (s, c) => poly(g, [[a.cx + s[0] * a.k, a.y + 1], [a.cx + s[1] * a.k, a.y + 1], [b.cx + s[1] * b.k, b.y], [b.cx + s[0] * b.k, b.y]], c)
        g.fillStyle = mix(C.black, grass, l * (odd ? 0.85 : 1)); g.fillRect(0, b.y, w, Math.max(0, a.y - b.y) + 1.5)
        q([-HALF, HALF], mix(C.black, road, l * (odd ? 0.72 : 0.78))); for (const s of [-1, 1]) q([s * HALF * 0.965 - 0.07, s * HALF * 0.965 + 0.07], mix(C.black, C.warn, l * 0.8)); if (odd) q([-0.06, 0.06], mix(C.black, C.white, l * 0.9))
        if (a.i % 3 === 0 && a.d > 3) for (const s of [-1, 0, 1]) { const r = clamp(a.k * 0.045, 0.7, 5), cx = a.cx + s * HALF * a.k; if (a.d < 60) glow(g, cx, a.y, r * 3.4, s ? C.warn : C.white, 0.3); disc(g, cx, a.y - r * 0.4, r, s ? C.warn : C.white) }
        // Hedges, a pole now and then, and how far there is to go.
        if (a.d > 2.5) for (const s of [-1, 1]) { const n = (a.i * 31 + s * 7 + 64) & 7, hx = a.cx + s * (HALF + 1.5 + n * 0.12) * a.k, hh = (1 + n * 0.13) * a.k, hw = 1.75 * a.k; g.beginPath(); g.ellipse(hx + s * hw * 0.55, a.y, hw, hh, 0, Math.PI, 0); g.fillStyle = mix(C.black, mix(C.good, C.black, 0.55 + (n & 3) * 0.05), l * 0.9 + 0.03); g.fill(); oval(g, hx + s * hw * 0.15, a.y - hh * 0.55, hw * 0.5, hh * 0.32, mix(C.black, mix(C.good, C.black, 0.48 + (n & 1) * 0.05), l * 0.85 + 0.03)) }
        if (a.i % 14 === 5 && a.d > 3) { const px = a.cx + (HALF + 1.1) * a.k; line(g, [[px, a.y], [px, a.y - 6.2 * a.k]], mix(C.black, C.warn, 0.18 + l * 0.3), Math.max(1, 0.14 * a.k)); line(g, [[px - 0.7 * a.k, a.y - 5.8 * a.k], [px + 0.7 * a.k, a.y - 5.8 * a.k]], mix(C.black, C.warn, 0.18 + l * 0.3), Math.max(1, 0.1 * a.k)) }
        if (a.i % 60 === 40 && a.d > 4) { const px = a.cx - (HALF + 1) * a.k, sw = 2.3 * a.k, sh = 1.1 * a.k, y = a.y - 2.6 * a.k, km = Math.max(1, 60 - Math.floor(a.i / 60) * 3); for (const e of [0.2, 0.8]) line(g, [[px - sw * e, a.y], [px - sw * e, y]], C.muted, Math.max(1, 0.08 * a.k)); box(g, px - sw, y, sw, sh, 0.12 * a.k, mix(C.black, mix(C.good, C.black, 0.4), 0.25 + l), al(C.white, 0.3 + l * 0.7), Math.max(1, 0.05 * a.k)); if (sh > 9) text(g, `Home ${km}`, px - sw / 2, y + sh / 2 + 1, sh * 0.44, C.white, 'center', 800) }
        for (const o of (byRow.get(i) ?? []).sort((m, n) => n.z - m.z)) {
          const d = o.z - z, s = spot(d, o.x), k = s.k, n = Math.max(0.12, lit(d)), dim = (c) => mix(C.black, c, n)
          g.save(); g.translate(s.x + (o.gone && o.dir ? o.dir * o.gone * 260 : 0), s.y - (o.gone && o.dir ? Math.sin(Math.min(1, o.gone * 1.3) * Math.PI) * 120 : 0)); if (o.gone && o.k === 'cone') g.rotate(o.gone * 9 * o.dir)
          if (o.k === 'pothole') { oval(g, 0, 0, 0.8 * k, 0.8 * k * clamp(0.9 * CAM / d, 0.06, 0.4), dim(C.black)); oval(g, 0, 0.02 * k, 0.72 * k, 0.72 * k * clamp(0.9 * CAM / d, 0.05, 0.36), dim(mix(C.audio, C.black, 0.82))); g.beginPath(); g.ellipse(0, 0, 0.8 * k, 0.8 * k * clamp(0.9 * CAM / d, 0.06, 0.4), 0, 0, 7); g.strokeStyle = dim(C.pale); g.lineWidth = Math.max(1, 0.05 * k); g.stroke() }
          else if (o.k === 'cone') { poly(g, [[-0.3 * k, 0], [0.3 * k, 0], [0.07 * k, -0.95 * k], [-0.07 * k, -0.95 * k]], dim(C.bad)); poly(g, [[-0.21 * k, -0.33 * k], [0.21 * k, -0.33 * k], [0.15 * k, -0.58 * k], [-0.15 * k, -0.58 * k]], dim(C.white)); box(g, -0.38 * k, -0.08 * k, 0.76 * k, 0.1 * k, 1, dim(mix(C.bad, C.black, 0.4))) }
          else if (o.k === 'sheep') { const f = (o.vx ?? 1) < 0 ? -1 : 1; for (const e of [-0.32, -0.15, 0.15, 0.32]) line(g, [[e * k, -0.4 * k], [e * k, 0]], dim(C.mid), Math.max(1, 0.09 * k)); for (const [ex, ey, er] of [[-0.3, -0.62, 0.3], [0, -0.7, 0.36], [0.3, -0.62, 0.3], [0, -0.5, 0.36]]) disc(g, ex * k, ey * k, er * k, dim(C.pale)); oval(g, f * 0.62 * k, -0.78 * k, 0.17 * k, 0.21 * k, dim(C.line)); for (const e of [-0.05, 0.08]) disc(g, (f * 0.64 + e) * k, -0.83 * k, Math.max(0.8, 0.035 * k), C.white) }
          else if (o.k === 'car') { box(g, -0.85 * k, -1.35 * k, 1.7 * k, 0.75 * k, 0.25 * k, mix(C.black, C.audio, 0.16)); box(g, -0.95 * k, -0.85 * k, 1.9 * k, 0.7 * k, 0.14 * k, mix(C.black, C.audio, 0.24)); for (const e of [-0.66, 0.66]) { glow(g, e * k, -0.55 * k, Math.min(w * 0.4, 1.9 * k + 9), C.white, 0.5); disc(g, e * k, -0.55 * k, Math.max(1.6, 0.17 * k), C.white) } }
          else if (o.k === 'tractor') { for (const e of [-0.8, 0.8]) { oval(g, e * k, -0.65 * k, 0.24 * k, 0.68 * k, mix(C.black, C.line, 0.4 + n)); oval(g, e * k, -0.65 * k, 0.09 * k, 0.28 * k, dim(C.warn)) } box(g, -0.55 * k, -1.35 * k, 1.1 * k, 0.75 * k, 0.05 * k, dim(C.good)); box(g, -0.6 * k, -2.3 * k, 1.2 * k, 1 * k, 0.08 * k, mix(C.black, C.audio, 0.2), dim(C.good), Math.max(1, 0.08 * k)); for (const e of [-0.45, 0.45]) { glow(g, e * k, -1.05 * k, 0.6 * k + 5, C.you, 0.6); disc(g, e * k, -1.05 * k, Math.max(1.5, 0.1 * k), C.you) } if (still || Math.sin(T * 9) > 0) { glow(g, 0, -2.4 * k, 1.2 * k + 8, C.warn, 0.7); disc(g, 0, -2.4 * k, Math.max(1.5, 0.12 * k), C.warn) } }
          else { glow(g, 0, -0.5 * k, 1.1 * k + 6, C.good, 0.5); g.beginPath(); g.arc(0, -0.5 * k, 0.34 * k, 0, 7); g.strokeStyle = C.good; g.lineWidth = Math.max(2, 0.17 * k); g.stroke(); box(g, 0.1 * k, -0.35 * k, 0.45 * k, 0.24 * k, 2, C.pale) }
          g.restore()
        }
      }
      // The cab: pillars, the mirror with the load in it, the dash, the wheel.
      const pil = clamp(w * 0.05, 10, 34); poly(g, [[0, 0], [pil, 0], [pil * 0.25, view + 8], [0, view + 8]], C.black); poly(g, [[w, 0], [w - pil, 0], [w - pil * 0.25, view + 8], [w, view + 8]], C.black)
      g.restore()
      { const mw = clamp(w * 0.42, 140, 210), mh = L.low ? 50 : 62, x0 = (w - mw) / 2, y0 = 42, worry = 1 - load / 100; box(g, x0 - 5, y0 - 5, mw + 10, mh + 10, 14, C.black, C.line); g.save(); g.beginPath(); g.roundRect ? g.roundRect(x0, y0, mw, mh, 10) : g.rect(x0, y0, mw, mh); g.clip(); g.fillStyle = fade(g, y0, y0 + mh, C.raise, C.panel); g.fillRect(x0, y0, mw, mh); glow(g, x0 + mw / 2, y0, mw * 0.5, C.warn, 0.14); const s = mh * 0.4, base2 = y0 + mh - 3, cols = [C.audio, C.light, C.video, C.audio, C.light]
        for (let i = 0; i < 5; i++) { const row = i < 3 ? 0 : 1, slip = worry * [-0.5, 0.3, 0.75, -0.9, 0.8][i], a = (still ? 0 : sway * (row ? 1.6 : 0.6)) + lean * (row ? 0.8 : 0.3) + slip * 0.55; g.save(); g.translate(x0 + mw / 2 + (row ? (i - 3.5) * 1.15 : i - 1) * s * 1.18 + slip * s * 0.9, base2 - row * s * (1 - worry * 0.75)); g.rotate(a); caseBox(g, -s * 0.55, -s, s * 1.1, s, cols[i]); g.restore() }
        g.restore(); mono(g, 'load', x0 + 9, y0 + 11, 10.5, C.muted, 'left') }
      g.beginPath(); g.moveTo(0, view + 16); g.quadraticCurveTo(w / 2, view - 14, w, view + 16); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fillStyle = fade(g, view - 6, h, C.raise, C.black); g.fill(); g.strokeStyle = C.line; g.lineWidth = 1.5; g.stroke()
      const wr = Math.min(dash * 0.72, w * 0.24, 118), wy = h - dash * 0.16 + wr * 0.22; g.save(); g.translate(w / 2, wy); g.rotate(wheel * 0.75); g.beginPath(); g.arc(0, 0, wr, 0, 7); g.strokeStyle = C.black; g.lineWidth = wr * 0.2; g.stroke(); g.strokeStyle = C.line; g.lineWidth = wr * 0.13; g.stroke(); for (const a of [0.15, Math.PI - 0.15, Math.PI / 2]) line(g, [[0, 0], [Math.cos(a) * wr, Math.sin(a) * wr]], C.line, wr * 0.13); disc(g, 0, 0, wr * 0.26, C.panel); g.restore()
      const kph = Math.round(sp * 3.6), dy = view + dash * 0.42; text(g, String(kph), w * 0.14, dy, 25, C.fg, 'center', 800); mono(g, 'km/h', w * 0.14, dy + 19, 11, C.muted, 'center'); text(g, (z / 1000).toFixed(1), w * 0.86, dy, 25, C.fg, 'center', 800); mono(g, 'km', w * 0.86, dy + 19, 11, C.muted, 'center')
      const b = L.brake; button(g, b.x, b.y, b.w, b.h, 'Brake', false, has('brake'))
      if (T < 4.5) { g.globalAlpha = Math.min(1, 4.5 - T); for (const s of [-1, 1]) { const ax = w / 2 + s * w * 0.36, ay = view * 0.78; poly(g, [[ax + s * 13, ay], [ax - s * 9, ay - 13], [ax - s * 9, ay + 13]], C.fg) } body(g, api.touch ? 'Hold a side to steer' : 'Arrow keys, or hold a side, to steer', w / 2, view * 0.78, 14, C.fg); g.globalAlpha = 1 }
      g.fillStyle = fade(g, 0, 40, al(C.bg, 0.85), al(C.bg, 0)); g.fillRect(0, 0, w, 40)
      hud(g, 'Load', `${Math.ceil(load)}% still in place`, load / 100, load < 30 ? C.bad : load < 60 ? C.warn : C.good)
    },
  }
}

/*
 * A small camera for the two games with a room in them: metres, x to the right, y up, z away. `tilt` is how far it looks down
 * (or, below nought, up). `fit` sets the lens so that everything named is in the picture, whatever shape the screen is.
 */
const camera = (cx, cy, cz, tilt) => {
  const cos = Math.cos(tilt), sin = Math.sin(tilt), c = { f: 1, ox: 0, oy: 0 }
  const raw = (x, y, z) => { const X = x - cx, Y = y - cy, Z = z - cz, d = Math.max(0.3, Z * cos - Y * sin); return [X / d, -(Y * cos + Z * sin) / d, d] }
  c.at = (x, y, z) => { const [a, b, d] = raw(x, y, z); return [c.ox + a * c.f, c.oy + b * c.f, c.f / d] }
  c.fit = (pts, r) => { const q = pts.map((p) => raw(...p)), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); c.f = Math.min(r.w / (x1 - x0), r.h / (y1 - y0)); c.ox = r.x + r.w / 2 - ((x0 + x1) / 2) * c.f; c.oy = r.y + r.h / 2 - ((y0 + y1) / 2) * c.f; return c }
  return c
}
/** A box from its middle on the floor, turned by `turn` about (px, pz): only the faces that look this way, each in its own light. */
const FACES = [[4, 5, 6, 7, 0.18], [0, 1, 5, 4, -0.12], [1, 2, 6, 5, -0.34], [2, 3, 7, 6, -0.45], [3, 0, 4, 7, -0.28], [3, 2, 1, 0, -0.6]]
const solid = (g, cam, x, y, z, w, h, d, col, o = {}) => {
  const c = Math.cos(o.turn ?? 0), s = Math.sin(o.turn ?? 0), px = o.px ?? x, pz = o.pz ?? z
  const pts = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]].map(([a, b, e]) => { const lx = x + (a * w) / 2 - px, lz = z + (e * d) / 2 - pz; return cam.at(px + lx * c + lz * s, y + b * h, pz - lx * s + lz * c) })
  for (const [i, j, k, l, shade] of FACES) {
    const [a, b, e, f] = [pts[i], pts[j], pts[k], pts[l]]
    if ((b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]) >= 0) continue
    poly(g, [a, b, e, f], shade > 0 ? mix(col, C.white, shade) : mix(col, C.black, -shade), o.edge ?? null, o.lw ?? 1)
  }
}
const DEPT = () => [C.audio, C.light, C.video]
/** A flight case in the room: the box, and its pale corners and lid. */
const roomCase = (g, cam, x, y, z, col, o = {}) => {
  solid(g, cam, x, y, z, 1.1, 0.95, 0.9, mix(col, C.black, 0.3), { ...o, edge: C.pale, lw: 1.5 })
  if (!o.turn) { const a = cam.at(x - 0.55, y + 0.68, z - 0.45), b = cam.at(x + 0.55, y + 0.68, z - 0.45); line(g, [a, b], C.pale, 1.2); for (const k of [-0.25, 0.25]) { const [lx, ly, s] = cam.at(x + k, y + 0.68, z - 0.45); box(g, lx - s * 0.05, ly - s * 0.05, s * 0.1, s * 0.11, 1, C.white) } }
}

/* 14. Forklift. The floor is 11 m across; the rack is along the back, five bays by three shelves. */
function makeForklift() {
  const HALF = 5.5, BAY = 2.1, SHELF = [0.12, 1.62, 3.12], bayX = (b) => (b - 2) * BAY
  const deep = () => (api.h < 430 ? 6.5 : api.w > api.h ? 8 : api.h > api.w * 1.7 ? 13 : 10)
  let D = deep(), t = { x: 0, z: 1.5, th: 0, v: 0 }, job = null, held = null, dock = null, fork = 0, time = 70, n = 0, rack = [], T = 0, sec = 99, people = [], drag = null, sorry = 0, clearing = 0, beepAt = 0
  const keys = new Set()
  const order = () => {
    const free = []; for (let b = 0; b < 5; b++) for (let l = 0; l < 3; l++) if (!rack.some((r) => r.b === b && r.l === l)) free.push([b, l])
    const [b, l] = pick(free); let x, z, i = 0; do { x = R(-HALF + 1, HALF - 1); z = R(0.9, D - 3.6) } while (Math.hypot(x - t.x, z - t.z) < 3 && i++ < 40)
    job = { x, z, b, l, c: RI(0, 2) }; held = null; dock = null
    while (people.length < Math.min(3, Math.floor(n / 2))) { const d = pick([-1, 1]); people.push({ x: -d * (HALF + 1 + people.length), z: R(1.2, D - 3), d, v: R(0.9, 1.6), step: 0, sad: 0, c: pick([C.warn, C.good]) }) }
  }
  const drop = () => {
    if (!dock || clearing) return
    const off = Math.abs(fork - SHELF[job.l]), L = view(), [x, y] = L.cam.at(bayX(job.b), SHELF[job.l] + 1.4, D)
    if (off > 0.42) { time -= 4; sBad(); api.shake(6); api.flash(C.bad); vib(35); api.float('Not level  −4 s', x, y, C.bad); return }
    n++; const pts = off < 0.12 ? 40 : off < 0.25 ? 28 : 16; api.add(pts); vib(12); rack.push({ b: job.b, l: job.l, c: job.c, t: 0 })
    if (pts === 40) { sBig(); api.float('Dead level  +40', x, y, C.good, 21); api.burst(x, y + 20, C.good, 18) } else { sGood(); api.float(`+${pts}`, x, y, C.good, 21) }
    time = Math.min(80, time + Math.max(0, 7 - Math.floor(n / 3))); t.z = D - 2.1; t.v = -2; dock = null
    if (rack.length === 15) { clearing = 1.6; held = null; job = null; api.add(100); api.float('Rack full  +100', L.w / 2, L.h * 0.4, C.warn, 26); sBig() } else order()
  }
  const view = () => { const w = api.w, h = api.h, low = h < 430, tilt = low ? 0.62 : w > h ? 0.72 : 0.92, far = 24, cam = camera(0, Math.sin(tilt) * far, D / 2 - Math.cos(tilt) * far, tilt).fit([[-HALF - 0.3, 0, -0.2], [HALF + 0.3, 0, -0.2], [-HALF - 0.3, 4.9, D + 1], [HALF + 0.3, 4.9, D + 1]], { x: 8, y: 46, w: w - 16, h: h - 46 - (low ? 8 : 34) }); return { w, h, low, cam } }
  order()
  return {
    oneFinger: true,
    resize() { const was = D; D = deep(); const k = D / was; t.z = Math.min(D - 1.6, t.z * k); if (job) job.z = Math.min(job.z * k, D - 3.2); for (const p of people) p.z = Math.min(p.z * k, D - 2.5) },
    update(dt) {
      T += dt; time -= dt; sorry = Math.max(0, sorry - dt); if (time < 10 && Math.ceil(time) < sec) { sec = Math.ceil(time); sTick() } if (time > 10) sec = 99
      for (const r of rack) r.t += dt
      if (time <= 0) { api.end('Truck’s here', `${n} case${n === 1 ? '' : 's'} put away.`); return }
      if (clearing && (clearing -= dt) <= 0) { clearing = 0; rack = []; order() }
      for (const p of people) { if (p.sad > 0) { p.sad -= dt; continue } p.x += p.d * p.v * dt; p.step += dt * p.v * 6; if (Math.abs(p.x) > HALF + 2) { p.d *= -1; p.z = R(1.2, D - 3) } if (!dock && !sorry && Math.hypot(p.x - t.x, p.z - t.z) < 0.95) { sorry = 1.6; p.sad = 0.9; time -= 5; t.v = 0; sBad(); vib(45); api.shake(5); const [x, y] = view().cam.at(p.x, 2.2, p.z); api.float('Mind out!  −5 s', x, y, C.bad) } }
      if (dock) { dock.t += dt; const top = SHELF[2] + 0.5, k = (dock.t * (1.5 + Math.min(1.3, n * 0.06))) % (top * 2); fork = k > top ? top * 2 - k : k; t.x += (bayX(job.b) - t.x) * Math.min(1, dt * 10); t.z += (D - 1.45 - t.z) * Math.min(1, dt * 10); t.th += Math.atan2(Math.sin(-t.th), Math.cos(-t.th)) * Math.min(1, dt * 10); return }
      fork += ((held ? 0.35 : 0.06) - fork) * Math.min(1, dt * 6)
      let ix = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), iz = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)
      if (drag) { ix = (drag.x - drag.x0) / 46; iz = -(drag.y - drag.y0) / 46 }
      const m = Math.hypot(ix, iz), go = m < 0.18 || sorry > 1.1 ? 0 : Math.min(1, m)
      if (go) { const to = Math.atan2(ix, iz), turn = Math.atan2(Math.sin(to - t.th), Math.cos(to - t.th)); t.th += clamp(turn, -7 * dt, 7 * dt); t.v += (go * 5 * Math.max(0.15, Math.cos(turn)) - t.v) * Math.min(1, dt * 6) } else t.v += -t.v * Math.min(1, dt * 7)
      t.x = clamp(t.x + Math.sin(t.th) * t.v * dt, -HALF + 0.7, HALF - 0.7); t.z = clamp(t.z + Math.cos(t.th) * t.v * dt, 0.5, D - 1.45)
      if (t.v < -0.2 && (beepAt -= dt) <= 0) { beepAt = 0.35; beep(950, 0.12, 'square', 0.02) }
      if (!job) return
      if (!held && Math.hypot(job.x - t.x - Math.sin(t.th) * 0.7, job.z - t.z - Math.cos(t.th) * 0.7) < 0.85) { held = job; sGood(); vib(10); api.float('Got it', ...view().cam.at(job.x, 1.8, job.z).slice(0, 2), C.good) }
      else if (held && Math.abs(t.x - bayX(job.b)) < 0.8 && t.z > D - 2.15) { dock = { t: 0 }; t.v = 0; drag = null; beep(300, 0.1, 'square', 0.03) }
    },
    down(x, y) { if (dock) drop(); else drag = { x0: x, y0: y, x, y } },
    move(x, y) { if (!drag) return; drag.x = x; drag.y = y; const d = Math.hypot(x - drag.x0, y - drag.y0); if (d > 60) { drag.x0 += ((x - drag.x0) * (d - 60)) / d; drag.y0 += ((y - drag.y0) * (d - 60)) / d } },
    up() { drag = null }, cancel() { drag = null },
    key(k) { if (k === ' ' || k === 'Enter') { drop(); return } if (!/^Arrow/.test(k)) return false; keys.add(k) },
    keyup(k) { keys.delete(k) },
    draw(g) {
      const L = view(), { w, h, cam } = L, still = calm(), pulse = still ? 0.6 : 0.45 + Math.sin(T * 6) * 0.25; ground(g, 0.5, 0.2)
      const q = (x0, z0, x1, z1, y = 0) => [cam.at(x0, y, z0), cam.at(x1, y, z0), cam.at(x1, y, z1), cam.at(x0, y, z1)]
      const [, yFar] = cam.at(0, 0, D + 1), [, yNear] = cam.at(0, 0, -0.2)
      poly(g, q(-HALF - 0.3, -0.2, HALF + 0.3, D + 1), fade(g, yFar, yNear, mix(C.mid, C.black, 0.6), mix(C.mid, C.black, 0.4)), C.line)
      for (let i = -5; i <= 5; i++) line(g, [cam.at(i, 0, -0.2), cam.at(i, 0, D + 1)], al(C.black, 0.22), 1); for (let i = 0; i <= D; i++) line(g, [cam.at(-HALF - 0.3, 0, i), cam.at(HALF + 0.3, 0, i)], al(C.black, 0.22), 1)
      for (const x of [-HALF, HALF]) line(g, [cam.at(x, 0, 0), cam.at(x, 0, D - 0.6)], al(C.warn, 0.55), 3); line(g, [cam.at(-HALF, 0, D - 0.6), cam.at(HALF, 0, D - 0.6)], al(C.warn, 0.55), 3)
      // The rack: its back, its shelves from the bottom, what's on them, its uprights.
      poly(g, [cam.at(-5.35, 0, D + 1), cam.at(5.35, 0, D + 1), cam.at(5.35, 4.6, D + 1), cam.at(-5.35, 4.6, D + 1)], al(C.black, 0.55))
      for (let l = 0; l < 3; l++) { solid(g, cam, 0, SHELF[l] - 0.12, D + 0.5, 10.5, 0.12, 1, mix(C.bad, C.black, 0.15)); for (const r of rack) if (r.l === l) { const up = clearing ? ease(1 - clearing / 1.6) * 6 : 0; if (!clearing || up < 5) roomCase(g, cam, bayX(r.b) + (still ? up : up * 2), SHELF[l], D + 0.5, DEPT()[r.c]) }
        if (held && job.l === l) { const x = bayX(job.b), y = SHELF[l], a = [cam.at(x - 0.95, y, D), cam.at(x + 0.95, y, D), cam.at(x + 0.95, y + 1.3, D), cam.at(x - 0.95, y + 1.3, D)]; poly(g, a, al(C.good, pulse * 0.45), C.good, 2.5) } }
      for (let i = 0; i <= 5; i++) solid(g, cam, (i - 2.5) * BAY, 0, D, 0.12, 4.6, 0.12, mix(C.audio, C.black, 0.35))
      const things = []
      if (job && !held) things.push([job.z, () => { const [x, y, s] = cam.at(job.x, 0, job.z); glow(g, x, y, s * 1.5, C.good, pulse); g.beginPath(); g.ellipse(x, y, s * 0.95, s * 0.95 * 0.62, 0, 0, 7); g.strokeStyle = C.good; g.lineWidth = 2.5; g.stroke(); roomCase(g, cam, job.x, 0, job.z, DEPT()[job.c]); const [ax, ay] = cam.at(job.x, 1.7 + (still ? 0 : Math.sin(T * 5) * 0.12), job.z); poly(g, [[ax, ay + 9], [ax - 9, ay - 5], [ax + 9, ay - 5]], C.good) }])
      for (const p of people) if (Math.abs(p.x) < HALF + 0.6) things.push([p.z, () => { const [x, y, s] = cam.at(p.x, 0, p.z); oval(g, x, y, s * 0.32, s * 0.14, al(C.black, 0.45)); person(g, x, y - (p.sad > 0 && !still ? Math.sin((0.9 - p.sad) / 0.9 * Math.PI) * s * 0.5 : 0), s * 1.65, p.c, { face: p.d, step: p.sad > 0 ? 0 : p.step, arms: p.sad > 0 ? [[-1.6, -1.8], [1.6, -1.8]] : undefined }) }])
      things.push([t.z, () => {
        const c = Math.cos(t.th), s = Math.sin(t.th), y = { px: t.x, pz: t.z, turn: t.th }, [sx, sy, sc] = cam.at(t.x, 0, t.z); oval(g, sx, sy, sc * 0.95, sc * 0.62, al(C.black, 0.45))
        const part = (lx, ly, lz, w2, h2, d2, col) => ({ z: lz * c - lx * s, up: ly, go: () => solid(g, cam, t.x + lx, ly, t.z + lz, w2, h2, d2, col, y) })
        const parts = [part(0, 0.12, -0.15, 0.95, 0.5, 1.2, C.you), part(0, 0.62, -0.5, 0.95, 0.35, 0.45, mix(C.you, C.black, 0.25)), part(-0.4, 0.62, -0.3, 0.07, 1.05, 0.07, C.line), part(0.4, 0.62, -0.3, 0.07, 1.05, 0.07, C.line), part(-0.4, 0.62, 0.4, 0.07, 1.05, 0.07, C.line), part(0.4, 0.62, 0.4, 0.07, 1.05, 0.07, C.line), part(0, 0.6, -0.05, 0.42, 0.55, 0.32, C.warn), part(0, 1.16, -0.05, 0.27, 0.27, 0.27, C.pale), part(-0.32, 0, 0.55, 0.09, Math.max(1.75, fork + 0.6), 0.09, C.mid), part(0.32, 0, 0.55, 0.09, Math.max(1.75, fork + 0.6), 0.09, C.mid), part(-0.25, fork, 1.0, 0.13, 0.07, 0.85, C.pale), part(0.25, fork, 1.0, 0.13, 0.07, 0.85, C.pale)]
        for (const [lx, lz] of [[-0.45, -0.5], [0.45, -0.5], [-0.45, 0.3], [0.45, 0.3]]) parts.push(part(lx, 0, lz, 0.16, 0.32, 0.34, C.black))
        if (held) parts.push({ z: 1.02 * c, up: fork, go: () => roomCase(g, cam, t.x, fork + 0.07, t.z + 1.02, DEPT()[job.c], y) })
        parts.sort((a, b) => b.z - a.z || a.up - b.up).forEach((p) => p.go()); solid(g, cam, t.x, 1.67, t.z + 0.05, 0.95, 0.07, 0.9, mix(C.you, C.black, 0.1), y)
      }])
      things.sort((a, b) => b[0] - a[0]).forEach((o) => o[1]())
      hud(g, `Put away ${n}`, `${Math.max(0, Math.ceil(time))} s`, time / 80, time < 12 ? C.bad : C.you)
      if (dock) { const [x, y] = cam.at(bayX(job.b), SHELF[job.l] + 0.02, D), lvl = Math.abs(fork - SHELF[job.l]) < 0.25; line(g, [[x - 62, y], [x + 62, y]], C.good, 2); const [, fy] = cam.at(bayX(job.b), fork, D); for (const s of [-1, 1]) poly(g, [[x + s * 50, fy], [x + s * 64, fy - 7], [x + s * 64, fy + 7]], lvl ? C.good : C.warn) }
      if (drag) { g.beginPath(); g.arc(drag.x0, drag.y0, 46, 0, 7); g.strokeStyle = al(C.fg, 0.35); g.lineWidth = 2; g.stroke(); disc(g, drag.x, drag.y, 17, al(C.fg, 0.4)) }
      const said = dock ? (api.touch ? 'Tap when it’s level' : 'Space or a click when it’s level') : held ? 'Take it to the bay that’s lit' : 'Drive into the lit case'; if (!L.low) body(g, said, w / 2, h - 15, 14, C.fg); else if (dock || n < 2) body(g, said, w / 2, 27, 14, C.fg)
    },
  }
}

/* 15. Fly the rig. Seen from the floor, looking up at the grid the motors hang from. */
function makeRig() {
  const GRID = 11.5
  let rnd = 0, life = 3, n, spots, m, trim, time, worst, T = 0, flown = 0, limit, sec = 99, creak = 0, tick = 0, still0 = 0
  const pressed = new Map()
  const next = () => { rnd++; n = rnd < 3 ? 2 : rnd < 5 ? 3 : 4; spots = n === 2 ? [[-3.6, 0.6], [3.6, 0.6]] : n === 3 ? [[-3.7, -1], [3.7, -1], [0, 2.6]] : [[-3.7, -1.2], [3.7, -1.2], [3.7, 2.6], [-3.7, 2.6]]; const base = 0.78 + Math.min(0.75, rnd * 0.055), wide = Math.min(0.36, 0.11 + rnd * 0.02); const order = spots.map((_, i) => i / (n - 1) - 0.5).sort(() => Math.random() - 0.5); m = order.map((o) => ({ h: 1.1, on: false, v: base * (1 + o * 2 * wide * R(0.8, 1.1)), ph: R(0, 6) })); trim = R(7, 9); time = 24 + n * 3 - Math.min(12, rnd); limit = Math.max(0.75, 1.35 - rnd * 0.05); worst = 0; flown = 0; sec = 99 }
  const L = () => { const w = api.w, h = api.h, low = h < 430, W = Math.min(w - 24, 620), x0 = (w - W) / 2; if (low) { const bw = (W - 8 * n) / (n + 1.4), y = h - 66; return { w, h, low, top: y - 6, b: spots.map((_, i) => ({ x: x0 + i * (bw + 8), y, w: bw, h: 54 })), all: { x: x0 + n * (bw + 8), y, w: bw * 1.4, h: 54 } } } const bw = (W - 8 * (n - 1)) / n, y = h - 146; return { w, h, low, top: y - 8, b: spots.map((_, i) => ({ x: x0 + i * (bw + 8), y, w: bw, h: 78 })), all: { x: x0, y: h - 58, w: W, h: 46 } } }
  // Drawn left to right as they hang: the back two are the far ones.
  const near = (h) => Math.abs(h - trim) <= 0.2
  const run = (i, on) => { if (m[i].on !== on) { m[i].on = on; m[i].dir = m[i].h > trim + 0.05 ? -1 : 1; beep(on ? 240 : 170, 0.06, 'square', 0.04); vib(6) } }
  const every = () => { const on = !m.some((a) => a.on); m.forEach((_, i) => run(i, on)) }
  const strike = (say) => { life--; sBad(); api.shake(10); api.flash(C.bad); vib(60); api.float(say, api.w / 2, L().top * 0.55, C.bad, 21); const mean = Math.min(trim - 1.2, m.reduce((a, b) => a + b.h, 0) / n); m.forEach((a) => { a.on = false; a.h = Math.max(1.1, mean) }); worst = limit; if (life <= 0) api.end('The rigger has sent you home', `${rnd - 1} rig${rnd === 2 ? '' : 's'} flown.`) }
  next()
  return {
    update(dt) {
      T += dt; if (flown) { if ((flown -= dt) <= 0) next(); return }
      time -= dt; if (time < 6 && Math.ceil(time) < sec) { sec = Math.ceil(time); sTick() }
      let any = false; for (const a of m) if (a.on) { any = true; a.h += a.dir * a.v * (1 + Math.sin(T * 1.3 + a.ph) * 0.15) * dt; if (a.dir < 0 && a.h < trim - 0.1) a.on = false }
      if (any && (tick -= dt) <= 0) { tick = 0.09; beep(95 + rnd * 2, 0.05, 'square', 0.014) }
      const hs = m.map((a) => a.h), tilt = Math.max(...hs) - Math.min(...hs); worst = Math.max(worst, tilt)
      if (tilt > limit * 0.7 && (creak -= dt) <= 0) { creak = 0.4; beep(210, 0.12, 'sawtooth', 0.025) }
      if (tilt > limit) return strike('Too far out of level')
      if (Math.max(...hs) > trim + 1) return strike('Too high')
      if (!any && hs.every(near)) { const lev = Math.round(40 * (1 - worst / limit)), left = Math.max(0, Math.floor(time)), pts = 30 + n * 10 + lev + left; flown = 2; api.add(pts); sBig(); vib(25); api.float(`Flown  +${pts}`, api.w / 2, L().top * 0.5, C.good, 26); if (lev >= 24) api.float('and level all the way', api.w / 2, L().top * 0.5 + 30, C.good, 16); return }
      if (time <= 0) { time = 14; strike('Doors are waiting') }
    },
    down(x, y, id) { if (flown) return; const l = L(), i = l.b.findIndex((b) => inR(x, y, { ...b, h: b.h + 4 })); if (i >= 0) { run(i, !m[i].on); pressed.set(id, i) } else if (inR(x, y, l.all)) { every(); pressed.set(id, 'all') } },
    up(x, y, id) { pressed.delete(id) },
    key(k) { if (flown) return; if (k === ' ' || k === 'Enter') return void every(); const i = +k - 1; if (!(i >= 0 && i < n)) return false; run(i, !m[i].on) },
    draw(g) {
      const l = L(), { w, h, top, low } = l, still = calm(), cam = camera(0, 1.6, -8.5, -0.42).fit([[-4.9, low ? 9.6 : GRID, 0], [4.9, low ? 9.6 : GRID, 0], [-4.4, 0, 0], [4.4, 0, 0]], { x: 6, y: 44, w: w - 12, h: top - 50 }), mean = m.reduce((a, b) => a + b.h, 0) / n
      g.save(); g.beginPath(); g.rect(0, 0, w, top); g.clip(); g.fillStyle = fade(g, 0, top, C.black, mix(C.video, C.black, 0.86)); g.fillRect(0, 0, w, top)
      // The roof, the grid under it, and the far wall.
      const P = (x, y, z) => cam.at(x, y, z); for (let i = -6; i <= 6; i += 2) line(g, [P(i, GRID + 0.4, -3), P(i, GRID + 0.4, 9)], C.raise, 5); for (let i = -2; i <= 8; i += 2) line(g, [P(-7, GRID + 0.4, i), P(7, GRID + 0.4, i)], C.raise, 5)
      for (const z of [...new Set(spots.map((s) => s[1]))]) { const a = P(-6, GRID, z), b = P(6, GRID, z); line(g, [a, b], C.mid, Math.max(3, a[2] * 0.14)); line(g, [a, b], C.muted, Math.max(1, a[2] * 0.05)) }
      poly(g, [P(-9, 0, 9), P(9, 0, 9), P(9, 0, -7), P(-9, 0, -7)], fade(g, P(0, 0, 9)[1], top, mix(C.mid, C.black, 0.72), mix(C.mid, C.black, 0.5)))
      const at = spots.map(([x, z], i) => P(x, m[i].h, z)), pairs = n === 2 ? [[0, 1]] : n === 3 ? [[0, 2], [1, 2], [0, 1]] : [[2, 3], [1, 2], [3, 0], [0, 1]]
      const hs = m.map((a) => a.h), tilt = Math.max(...hs) - Math.min(...hs), warn = tilt > limit * 0.7
      // Where it's to stop: a green line round the room at trim.
      { const c = spots.map(([x, z]) => P(x * 1.12, trim, z)); for (const [a, b] of pairs) { g.setLineDash([9, 7]); line(g, [c[a], c[b]], C.good, 2.5); g.setLineDash([]) } const c0 = P(spots[0][0] * 1.12, trim, spots[0][1]); mono(g, 'trim', Math.max(24, c0[0]), c0[1] - 11, 12, C.good, 'center') }
      const lamps = [], cols = [C.audio, C.you, C.video, C.light]
      for (const [a, b] of pairs) for (const k of n === 2 ? [0.12, 0.31, 0.5, 0.69, 0.88] : [0.25, 0.5, 0.75]) lamps.push({ x: spots[a][0] + (spots[b][0] - spots[a][0]) * k, z: spots[a][1] + (spots[b][1] - spots[a][1]) * k, h: m[a].h + (m[b].h - m[a].h) * k, c: cols[lamps.length % 4] })
      if (flown) for (const o of lamps) { const a = P(o.x, o.h - 0.5, o.z), s = still ? 0 : Math.sin(T * 2 + o.x) * 2, b = P(o.x + s - 0.9, 0, o.z - 0.6), c = P(o.x + s + 0.9, 0, o.z - 0.6); poly(g, [a, b, c], al(o.c, 0.17)); oval(g, (b[0] + c[0]) / 2, b[1], (c[0] - b[0]) / 2, 7, al(o.c, 0.3)) }
      spots.forEach(([x, z], i) => { const a = P(x, GRID, z), b = at[i]; line(g, [a, b], m[i].on ? C.pale : C.muted, 2) })
      // The truss: two chords and the lacing between, near sides over far.
      const beam = (a, b) => { const A = spots[a], B = spots[b], len = Math.hypot(A[0] - B[0], A[1] - B[1]), k = Math.round(len / 0.55), q = (i, y) => P(A[0] + ((B[0] - A[0]) * i) / k, m[a].h + ((m[b].h - m[a].h) * i) / k + y, A[1] + ((B[1] - A[1]) * i) / k), s = (at[a][2] + at[b][2]) / 2, lo = []; for (let i = 0; i <= k; i++) lo.push(q(i, i % 2 ? 0 : -0.42)); line(g, lo, mix(C.pale, C.black, 0.45), Math.max(1, s * 0.045)); for (const y of [0, -0.42]) { line(g, [q(0, y), q(k, y)], mix(C.pale, C.black, 0.35), Math.max(2, s * 0.09)); line(g, [q(0, y), q(k, y)], C.pale, Math.max(1, s * 0.035)) } }
      pairs.forEach(([a, b]) => beam(a, b))
      for (const o of lamps) { const [x, y, s] = P(o.x, o.h - 0.42, o.z); box(g, x - s * 0.13, y, s * 0.26, s * 0.17, 2, C.line); poly(g, [[x - s * 0.13, y + s * 0.15], [x + s * 0.13, y + s * 0.15], [x + s * 0.2, y + s * 0.5], [x - s * 0.2, y + s * 0.5]], C.panel, C.mid); if (flown) glow(g, x, y + s * 0.48, s * 0.8, o.c, 0.7); oval(g, x, y + s * 0.49, s * 0.19, s * 0.07, flown ? C.white : mix(o.c, C.black, 0.45)) }
      spots.forEach((_, i) => { const [x, y, s] = at[i], a = m[i], b = clamp(s * 0.62, 13, 34); box(g, x - b * 0.5, y - b * 1.35, b, b * 1.2, 4, fade(g, y - b * 1.35, y, mix(C.warn, C.white, 0.15), mix(C.warn, C.black, 0.35)), C.black); if (a.on) glow(g, x, y - b * 0.75, b * 1.4, C.good, 0.45); text(g, String(i + 1), x, y - b * 0.72, b * 0.72, C.black, 'center', 800) })
      const px = P(-1.7, 0, 0); person(g, px[0], Math.min(top - 26, px[1]), clamp(px[2] * 1.7, 30, 90), C.you, { arms: flown ? [[-1.5, -2], [1.5, -2]] : [[-0.4, 1.4], [1.2, 0.2]] })
      g.restore()
      g.fillStyle = fade(g, 0, 44, al(C.bg, 0.9), al(C.bg, 0)); g.fillRect(0, 0, w, 44); hud(g, `Rig ${rnd}  ·  ${Math.max(0, Math.ceil(time))} s`, { lives: life }, time / 36, time < 6 ? C.bad : C.you)
      // How far out of level it is, against how far it may go.
      { const bw = Math.min(180, w * 0.42), x = w / 2 - bw / 2, y = top - 15; box(g, x - 7, y - 19, bw + 14, 29, 6, al(C.black, 0.65)); mono(g, warn ? 'out of level' : 'level', w / 2, y - 10, 11, warn ? C.bad : C.fg, 'center'); box(g, x, y, bw, 5, 2.5, C.line); const k = clamp(tilt / limit, 0, 1); if (k > 0.02) box(g, x, y, bw * k, 5, 2.5, warn ? C.bad : k > 0.4 ? C.warn : C.good) }
      m.forEach((a, i) => { const b = l.b[i], ok = near(a.h), col = a.on ? C.you : C.muted, d = a.on ? 2 : 0; box(g, b.x, b.y + 3, b.w, b.h, 9, C.black); box(g, b.x, b.y + d, b.w, b.h, 9, fade(g, b.y, b.y + b.h, a.on ? mix(C.you, C.black, 0.45) : C.raise, a.on ? mix(C.you, C.black, 0.65) : C.panel), col, 2)
        const off = a.h - mean, cx = b.x + b.w / 2 - 8, bx = b.x + b.w - 15, by = b.y + 9 + d, bh = b.h - 18; text(g, String(i + 1), cx, b.y + b.h * (l.low ? 0.36 : 0.33) + d, l.low ? 18 : 23, C.fg, 'center', 800); body(g, ok ? (a.on ? 'Stop now' : 'On trim') : a.on ? 'Stop' : a.h > trim ? 'Lower' : 'Start', cx, b.y + b.h * 0.72 + d, Math.min(13, b.w * 0.17), ok ? C.good : C.fg, 'center', 600)
        box(g, bx, by, 5, bh, 2.5, C.black); line(g, [[bx - 2, by + bh / 2], [bx + 7, by + bh / 2]], C.muted, 1.5); disc(g, bx + 2.5, by + bh / 2 - clamp(off / limit, -1, 1) * bh * 0.45, 5, Math.abs(off) > limit * 0.35 ? C.warn : C.good) })
      const going = m.some((a) => a.on); button(g, l.all.x, l.all.y, l.all.w, l.all.h, going ? 'Stop all' : l.low ? 'Start all' : 'Start all of them', !going, [...pressed.values()].includes('all'))
    },
  }
}

/* 16. Cable run. The floor, and whether it can be done, come from shared/src/games.ts. */
function makeRun() {
  let rnd = 0, F, path, time = 75, T = 0, won = 0, drag = false, no = 0, sec = 99
  const next = () => { rnd++; F = cableFloor(rnd); path = [F.from]; won = 0; drag = false }
  const lay = () => { const w = api.w, h = api.h, low = h < 430, side = low ? 170 : 0, foot = low ? 12 : 82, s = Math.floor(Math.min((w - 28 - side) / F.cols, (h - 44 - foot) / F.rows, 84)), W = s * F.cols, H = s * F.rows, x = (w - side - W) / 2, y = 44 + Math.max(0, (h - 44 - foot - H) / 2); return { w, h, low, s, W, H, x, y, again: low ? { x: w - side + 4, y: h - 62, w: side - 20, h: 46 } : { x: w / 2 + 14, y: h - 62, w: Math.min(150, w / 2 - 30), h: 46 }, drum: low ? { x: w - side + 78, y: 120 } : { x: Math.max(52, w / 2 - 120), y: h - 40 } } }
  const mid = (i, L) => [L.x + ((i % F.cols) + 0.5) * L.s, L.y + (Math.floor(i / F.cols) + 0.5) * L.s]
  const cell = (x, y, L) => { const a = Math.floor((x - L.x) / L.s), b = Math.floor((y - L.y) / L.s); return a >= 0 && b >= 0 && a < F.cols && b < F.rows ? b * F.cols + a : -1 }
  const left = () => F.cable - (path.length - 1)
  const say = (s) => { if (no > 0) return; no = 0.8; const L = lay(); api.float(s, L.w / 2, L.y + L.H * 0.42, C.warn, 17); beep(160, 0.08, 'square', 0.03); vib(12) }
  const to = (j) => {
    if (won || j < 0) return false
    const end = path[path.length - 1], k = path.indexOf(j); if (j === end) return true
    if (k >= 0) { if (k === path.length - 2 || drag) { path.length = k + 1; beep(300, 0.03, 'sine', 0.03); return true } say('It can’t cross itself'); return false }
    if (!cableGoes(F, end, j)) { if (Math.abs(end - j) === F.cols || Math.abs(end - j) === 1) say(Math.floor(j / F.cols) === F.walkway ? 'Only at a ramp' : 'The set’s in the way'); return false }
    if (left() <= 0) { say('Out of cable'); return false }
    path.push(j)
    if (F.lights.includes(j)) { sGood(); vib(12); const L = lay(), [x, y] = mid(j, L); api.burst(x, y, C.warn, 12) } else beep(420 + path.length * 9, 0.035, 'triangle', 0.035)
    if (F.lights.every((i) => path.includes(i))) { const spare = left(), pts = 20 + F.lights.length * 6 + spare * 4, L = lay(); won = 1.5; drag = false; api.add(pts); time = Math.min(90, time + Math.max(0, 15 - rnd)); sBig(); vib(25); api.float(`All lit  +${pts}`, L.w / 2, L.y + L.H * 0.42, C.good, 25); if (spare) api.float(`${spare} m left over`, L.w / 2, L.y + L.H * 0.42 + 30, C.good, 16) }
    return true
  }
  /** A finger moves faster than the squares: every one it went over is gone through, in turn. */
  const trail = (x, y) => { const L = lay(), j = cell(x, y, L); if (j < 0) return; for (let i = 0; i < 16; i++) { const end = path[path.length - 1]; if (end === j) return; if (path.includes(j)) return void to(j); const a = (j % F.cols) - (end % F.cols), b = Math.floor(j / F.cols) - Math.floor(end / F.cols), one = [end + Math.sign(a), end + Math.sign(b) * F.cols], first = Math.abs(a) >= Math.abs(b) ? 0 : 1; const step = [first, 1 - first].find((k) => (k ? b : a) && !path.includes(one[k]) && cableGoes(F, end, one[k])); if (step === undefined) { if (Math.abs(a) + Math.abs(b) === 1) to(j); return } if (!to(one[step])) return } }
  const again = () => { if (won) return; path = [F.from]; beep(220, 0.08, 'triangle', 0.04) }
  next()
  return {
    oneFinger: true,
    update(dt) { T += dt; no = Math.max(0, no - dt); if (won) { if ((won -= dt) <= 0) next(); return } time -= dt; if (time < 10 && Math.ceil(time) < sec) { sec = Math.ceil(time); sTick() } if (time > 10) sec = 99; if (time <= 0) api.end('Focus has started', `${rnd - 1} floor${rnd === 2 ? '' : 's'} cabled.`) },
    down(x, y) { const L = lay(); if (inR(x, y, L.again)) return again(); const j = cell(x, y, L); if (j < 0) return; drag = true; if (path.includes(j)) to(j); else trail(x, y) },
    move(x, y) { if (drag && !won) trail(x, y) },
    up() { drag = false }, cancel() { drag = false },
    key(k) { const end = path[path.length - 1], c = end % F.cols; if (k === 'Backspace') { if (path.length > 1 && !won) to(path[path.length - 2]); return } if (k === '0') return again(); const j = { ArrowLeft: c ? end - 1 : -1, ArrowRight: c < F.cols - 1 ? end + 1 : -1, ArrowUp: end - F.cols, ArrowDown: end + F.cols < F.cols * F.rows ? end + F.cols : -1 }[k]; if (j === undefined) return false; to(j) },
    draw(g) {
      const L = lay(), { w, s, W, H, x, y } = L, still = calm(); ground(g, 0.5, 0.4, C.raise, 0.7)
      box(g, x - 7, y - 7, W + 14, H + 14, 8, fade(g, y, y + H, mix(C.warn, C.black, 0.78), mix(C.warn, C.black, 0.84)), C.line)
      for (let j = 0; j < F.rows * 2; j++) { g.fillStyle = al(C.black, j % 2 ? 0.2 : 0.07); g.fillRect(x - 6, y + (j * s) / 2, W + 12, s / 2 - 1) }
      for (let i = 0; i < F.cols * F.rows; i++) if (Math.floor(i / F.cols) !== F.walkway) { const [cx, cy] = mid(i, L); disc(g, cx, cy, 1.8, al(C.fg, 0.2)) }
      if (F.walkway !== undefined) { const wy = y + F.walkway * s; box(g, x - 6, wy + 2, W + 12, s - 4, 0, mix(C.mid, C.black, 0.35)); for (const e of [wy + 2, wy + s - 6]) { g.fillStyle = al(C.white, 0.75); g.fillRect(x - 6, e, W + 12, 3) } for (let i = 0; i < F.cols; i++) { const cx = x + (i + 0.5) * s, cy = wy + s / 2; if (F.ramps.includes(F.walkway * F.cols + i)) { box(g, cx - s * 0.36, wy + 1, s * 0.72, s - 2, 3, C.warn, C.black); for (const e of [-1, 1]) for (let a = 0; a < 4; a++) line(g, [[cx + e * s * 0.31, wy + s * (0.2 + a * 0.2)], [cx + e * s * 0.19, wy + s * (0.13 + a * 0.2)]], C.black, s * 0.05); box(g, cx - s * 0.13, wy + 1, s * 0.26, s - 2, 0, C.black) } else line(g, [[cx - s * 0.1, cy - s * 0.14], [cx + s * 0.08, cy], [cx - s * 0.1, cy + s * 0.14]], al(C.white, 0.35), 2.5) } }
      for (const i of F.set) { const [cx, cy] = mid(i, L), k = (i * 7 + Math.floor(i / F.cols)) % 3, r = s * 0.4; box(g, cx - r + 2, cy - r + 4, r * 2, r * 2, 5, al(C.black, 0.5)); if (k === 0) { box(g, cx - r, cy - r, r * 2, r * 2, 4, fade(g, cy - r, cy + r, C.line, C.raise), C.mid); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { disc(g, cx + a * r * 0.46, cy + b * r * 0.46, r * 0.36, C.black); disc(g, cx + a * r * 0.46, cy + b * r * 0.46, r * 0.14, C.mid) } } else if (k === 1) { disc(g, cx, cy, r, C.muted); disc(g, cx, cy, r * 0.86, fade(g, cy - r, cy + r, C.pale, C.muted)); disc(g, cx, cy, r * 0.3, al(C.white, 0.5)); for (let a = 0; a < 6; a++) disc(g, cx + Math.cos(a * 1.047) * r * 0.93, cy + Math.sin(a * 1.047) * r * 0.93, 2, C.mid) } else caseBox(g, cx - r, cy - r, r * 2, r * 2, C.muted) }
      const lit = (i) => path.includes(i)
      for (const i of F.lights) { const [cx, cy] = mid(i, L); if (lit(i)) glow(g, cx, cy, s * (won && !still ? 1.5 + Math.sin(T * 14) * 0.15 : 1.15), C.warn, won ? 0.75 : 0.5) }
      // The cable: its shadow, itself, and the light along the top of it.
      const pts = path.map((i) => mid(i, L)); if (pts.length > 1) { line(g, pts.map(([a, b]) => [a + 1.5, b + 3]), al(C.black, 0.55), s * 0.2); line(g, pts, mix(C.you, C.black, 0.25), s * 0.19); line(g, pts.map(([a, b]) => [a, b - s * 0.03]), mix(C.you, C.white, 0.35), s * 0.055) }
      for (const i of F.lights) { const [cx, cy] = mid(i, L), r = s * 0.3, on = lit(i); box(g, cx - r * 1.12, cy - r * 0.2, r * 2.24, r * 0.4, 3, C.muted); disc(g, cx, cy, r, C.black); disc(g, cx, cy, r * 0.86, on ? C.warn : mix(C.warn, C.black, 0.6)); disc(g, cx, cy, r * 0.5, on ? C.white : mix(C.warn, C.black, 0.25)); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.strokeStyle = on ? C.warn : mix(C.warn, C.white, 0.25); g.lineWidth = 2.5; g.stroke() }
      { const [cx, cy] = mid(F.from, L), r = s * 0.36; box(g, cx - r, cy - r, r * 2, r * 2, 5, fade(g, cy - r, cy + r, C.you, mix(C.you, C.black, 0.4)), C.pale, 1.5); poly(g, [[cx + r * 0.16, cy - r * 0.66], [cx - r * 0.42, cy + r * 0.1], [cx - r * 0.02, cy + r * 0.1], [cx - r * 0.16, cy + r * 0.66], [cx + r * 0.42, cy - r * 0.1], [cx + r * 0.02, cy - r * 0.1]], C.white) }
      if (!won) { const [cx, cy] = pts[pts.length - 1], k = still ? 0.5 : (T * 1.1) % 1; g.beginPath(); g.arc(cx, cy, s * (0.34 + k * 0.2), 0, 7); g.strokeStyle = al(C.fg, 0.9 * (1 - k)); g.lineWidth = 2.5; g.stroke(); if (path.length > 1 && !F.lights.includes(path[path.length - 1])) disc(g, cx, cy, s * 0.14, C.pale) }
      hud(g, `Floor ${rnd}`, `${Math.max(0, Math.ceil(time))} s`, time / 90, time < 12 ? C.bad : C.you)
      const n = left(), { x: dx, y: dy } = L.drum, col = n === 0 ? C.bad : n < 4 ? C.warn : C.fg; disc(g, dx, dy, 25, C.line); for (let i = 0; i < 4; i++) { const r = 10 + i * 4; if (n / F.cable > i / 4) { g.beginPath(); g.arc(dx, dy, r, 0, 7); g.strokeStyle = i % 2 ? C.you : mix(C.you, C.black, 0.25); g.lineWidth = 4; g.stroke() } } disc(g, dx, dy, 7, C.black); text(g, `${n} m`, L.low ? dx : dx + 36, L.low ? dy + 45 : dy - 7, 21, col, L.low ? 'center' : 'left', 800); mono(g, 'on the drum', L.low ? dx : dx + 36, L.low ? dy + 65 : dy + 13, 11, C.muted, L.low ? 'center' : 'left')
      button(g, L.again.x, L.again.y, L.again.w, L.again.h, 'Start again', false)
    },
  }
}

/** A race at Get to the gig: what the table gives the game, and what the game tells it (Race.tsx). */
export const makeGigRace = (race): MakeGame => () => makeGig(race)
export const GIG_VENUES = VENUES
export const GAMES_C: Record<string, MakeGame> = { gig: () => makeGig(), drive: makeDrive, forklift: makeForklift, rig: makeRig, run: makeRun }
