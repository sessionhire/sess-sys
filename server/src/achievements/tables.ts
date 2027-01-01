import {
  boardName,
  RACE_AFTER_FIRST_MS,
  RACE_COUNT_MS,
  RACE_LIMIT_MS,
  RACE_SAYS_MS,
  SEAT_HELD_MS,
  TABLE_CODE,
  TABLE_LETTERS,
  TABLE_SEATS,
  tableMessage,
  type TableAt,
  type TableBeat,
  type TableHeard,
  type TableNo,
  type TablePlace,
  type TableSaid,
  type TableState,
} from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { randomInt } from 'node:crypto'
import type { WebSocket } from 'ws'
import { SESSION_COOKIE } from '../auth/routes.ts'
import { sessionUser } from '../auth/sessions.ts'
import { personByToken } from '../crew/store.ts'
import type { Db } from '../db.ts'
import { readCookie } from '../http.ts'

/**
 * The tables people play a hidden game at together (ADR 0339, shared/src/tables.ts). In this server's memory and
 * nowhere else, as who is in the app now is (use/here.ts): a table goes when the last person leaves it, nothing of it
 * is written down, and nothing here asks anything of the database once someone is seated. A new version going live
 * shuts the tables in play; the devices say so and offer another.
 *
 * The server is the referee. It picks the venue, says Go, times each runner by its own clock from when it hears they
 * are on stage, and opens the doors. Where a runner is, it only passes on: each device runs its own game, and the
 * others are drawn where they last said they were, so a slow signal is a late ghost and never a stutter.
 */

/** The far end of a connection, as much of it as a table needs. */
export interface Wire {
  send(text: string): void
  close(): void
}

interface Seat {
  n: number
  /** What the device came with: the same key is the same seat, however often its connection is made again. */
  key: string
  name: string
  wire: Wire | undefined
  /** When a seat nobody is connected to is given up. */
  held: ReturnType<typeof setTimeout> | undefined
  wins: number
  racing: boolean
  x: number
  y: number
  f: number
  /** The furthest along they have been this race: a fall takes a runner back, not their place. */
  far: number
  /** Said somewhere new since the others were last told. */
  moved: boolean
  doneMs: number | undefined
  /** Messages heard in the second that `since` began, to turn a flood down. */
  heard: number
  since: number
}

interface Table {
  code: string
  seats: Seat[]
  nextSeat: number
  state: TableState
  raceNo: number
  level: number
  seed: number
  /** When Go is, and when the doors open, by this server's clock. */
  startAt: number
  endAt: number
  places: TablePlace[] | undefined
  go: ReturnType<typeof setTimeout> | undefined
  doors: ReturnType<typeof setTimeout> | undefined
  saying: ReturnType<typeof setInterval> | undefined
}

/** Far more tables than a company this size plays at once: past it, something is opening them that isn't a person. */
export const MOST_TABLES = 40
/** Far longer than anything a device says here. */
const LONGEST = 200
/** A device says where it is eight times a second; three times that is a flood. */
const MOST_A_SECOND = 30
/** Nobody reaches a stage this fast: a "done" before it is a device mistaken or lying, and isn't one. */
const SOONEST_MS = 5_000
/** The venues get harder up to here and then stay. */
const HARDEST = 8

export class Tables {
  private readonly tables = new Map<string, Table>()

  /** `limitMs` is how long a race may run: shorter only for the browser tests, which can't wait two minutes for the doors. */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly limitMs = RACE_LIMIT_MS,
  ) {}

  /** How many are open, for the tests and the cap. */
  get open(): number {
    return this.tables.size
  }

  /**
   * Seats a device: at the table with this code, or at a new one when there's no code. The same key sits back down in
   * its own seat, taking it over from a connection that may not know it's dead yet. Says the table to everyone, or says
   * no to the one device and closes it.
   */
  sit(wire: Wire, who: { name: string; key: string; code?: string; numbered?: boolean }): void {
    const no = (why: TableNo['why']) => {
      wire.send(JSON.stringify({ t: 'no', why } satisfies TableNo))
      wire.close()
    }
    let table: Table | undefined
    if (who.code !== undefined) {
      table = this.tables.get(who.code)
      if (!table) return no('gone')
    } else {
      if (this.tables.size >= MOST_TABLES) return no('busy')
      table = this.openTable()
    }
    let seat = table.seats.find((s) => s.key === who.key)
    if (seat) {
      if (seat.wire && seat.wire !== wire) seat.wire.close()
      clearTimeout(seat.held)
      seat.held = undefined
    } else {
      if (table.seats.length >= TABLE_SEATS) return no('full')
      const n = table.nextSeat++
      seat = {
        n,
        key: who.key,
        name: who.numbered ? `${who.name} ${n}` : who.name,
        wire: undefined,
        held: undefined,
        wins: 0,
        racing: false,
        x: 0,
        y: 0,
        f: 0,
        far: 0,
        moved: false,
        doneMs: undefined,
        heard: 0,
        since: 0,
      }
      table.seats.push(seat)
    }
    seat.wire = wire
    this.say(table)
  }

  /** What a seated device sent. Anything that isn't one of a table's messages is ignored. */
  hear(wire: Wire, raw: string): void {
    const found = this.seatOf(wire)
    if (!found || raw.length > LONGEST) return
    const [table, seat] = found
    const now = this.now()
    if (now - seat.since >= 1000) {
      seat.since = now
      seat.heard = 0
    }
    if (++seat.heard > MOST_A_SECOND) return
    let json: unknown
    try {
      json = JSON.parse(raw)
    } catch {
      return
    }
    const message = tableMessage.safeParse(json)
    if (!message.success) return
    const told = message.data
    if (told.t === 'start') {
      if (seat.n === this.host(table) && (table.state === 'lobby' || table.state === 'result') && table.seats.filter((s) => s.wire).length >= 2)
        this.count(table)
    } else if (told.t === 'at') {
      if (table.state !== 'race' || !seat.racing || seat.doneMs !== undefined) return
      seat.x = told.x
      seat.y = told.y
      seat.f = told.f
      seat.far = Math.max(seat.far, told.x)
      seat.moved = true
    } else if (told.t === 'done') {
      const ms = now - table.startAt
      if (table.state !== 'race' || !seat.racing || seat.doneMs !== undefined || ms < SOONEST_MS) return
      seat.doneMs = ms
      const running = table.seats.filter((s) => s.racing && s.wire && s.doneMs === undefined)
      if (running.length === 0) return this.finish(table)
      // The first one on stage: the rest have a little longer, and everyone is told how long.
      if (table.seats.filter((s) => s.doneMs !== undefined).length === 1 && table.endAt > now + RACE_AFTER_FIRST_MS) {
        table.endAt = now + RACE_AFTER_FIRST_MS
        clearTimeout(table.doors)
        table.doors = setTimeout(() => this.finish(table), RACE_AFTER_FIRST_MS)
      }
      this.say(table)
    } else {
      this.leave(table, seat)
    }
  }

  /** A connection closed. Its seat is held for a minute, in case it was the signal and not the person. */
  gone(wire: Wire): void {
    const found = this.seatOf(wire)
    if (!found) return
    const [table, seat] = found
    seat.wire = undefined
    seat.held = setTimeout(() => this.leave(table, seat), SEAT_HELD_MS)
    // Everyone still running has gone: there's nobody to wait for.
    if (table.state === 'race' && !table.seats.some((s) => s.racing && s.wire && s.doneMs === undefined)) this.finish(table)
    else this.say(table)
  }

  /** Every table shut, as the server stops: the devices hear the close and say so. */
  shut(): void {
    for (const table of [...this.tables.values()]) {
      for (const seat of table.seats) seat.wire?.close()
      this.close(table)
    }
  }

  private openTable(): Table {
    let code: string
    do code = Array.from({ length: 4 }, () => TABLE_LETTERS[randomInt(TABLE_LETTERS.length)]).join('')
    while (this.tables.has(code))
    const table: Table = {
      code,
      seats: [],
      nextSeat: 1,
      state: 'lobby',
      raceNo: 0,
      level: 0,
      seed: 0,
      startAt: 0,
      endAt: 0,
      places: undefined,
      go: undefined,
      doors: undefined,
      saying: undefined,
    }
    this.tables.set(code, table)
    return table
  }

  private seatOf(wire: Wire): [Table, Seat] | undefined {
    for (const table of this.tables.values()) {
      const seat = table.seats.find((s) => s.wire === wire)
      if (seat) return [table, seat]
    }
    return undefined
  }

  /** Whoever has been at the table longest and is connected. */
  private host(table: Table): number {
    return (table.seats.find((s) => s.wire) ?? table.seats[0])?.n ?? 0
  }

  private count(table: Table) {
    const now = this.now()
    table.state = 'count'
    table.raceNo++
    table.level = Math.min(HARDEST, table.raceNo)
    table.seed = randomInt(1, 2 ** 31 - 1)
    table.startAt = now + RACE_COUNT_MS
    table.endAt = table.startAt + this.limitMs
    table.places = undefined
    for (const s of table.seats) {
      s.racing = !!s.wire
      s.doneMs = undefined
      s.x = s.y = s.f = s.far = 0
      s.moved = false
    }
    table.go = setTimeout(() => {
      table.state = 'race'
      table.saying = setInterval(() => this.sayAt(table), RACE_SAYS_MS)
      this.say(table)
    }, RACE_COUNT_MS)
    table.doors = setTimeout(() => this.finish(table), RACE_COUNT_MS + this.limitMs)
    this.say(table)
  }

  /** The race is over: those on stage by their times, then the rest by how far along they were. */
  private finish(table: Table) {
    if (table.state !== 'race' && table.state !== 'count') return
    this.stopClocks(table)
    const ran = table.seats.filter((s) => s.racing)
    const on = ran.filter((s) => s.doneMs !== undefined).sort((a, b) => a.doneMs! - b.doneMs!)
    const off = ran.filter((s) => s.doneMs === undefined).sort((a, b) => b.far - a.far)
    table.places = [...on, ...off].map((s) => ({ n: s.n, ...(s.doneMs !== undefined ? { ms: s.doneMs } : {}), metres: Math.max(0, Math.round(s.far)) }))
    // A win is a race someone else ran too, and got somewhere in.
    const first = on[0] ?? (off[0] && off[0].far > 0 ? off[0] : undefined)
    if (first && ran.length > 1) first.wins++
    table.state = 'result'
    this.say(table)
  }

  private leave(table: Table, seat: Seat) {
    clearTimeout(seat.held)
    const wire = seat.wire
    seat.wire = undefined
    table.seats = table.seats.filter((s) => s !== seat)
    wire?.close()
    if (table.seats.length === 0) return this.close(table)
    if (table.state === 'race' && !table.seats.some((s) => s.racing && s.wire && s.doneMs === undefined)) this.finish(table)
    else this.say(table)
  }

  private stopClocks(table: Table) {
    clearTimeout(table.go)
    clearTimeout(table.doors)
    clearInterval(table.saying)
    table.go = table.doors = table.saying = undefined
  }

  private close(table: Table) {
    this.stopClocks(table)
    for (const seat of table.seats) clearTimeout(seat.held)
    this.tables.delete(table.code)
  }

  private say(table: Table) {
    const now = this.now()
    const host = this.host(table)
    const said: Omit<TableSaid, 'you'> = {
      t: 'table',
      code: table.code,
      host,
      state: table.state,
      seats: table.seats.map((s) => ({ n: s.n, name: s.name, here: !!s.wire, wins: s.wins, racing: s.racing })),
      ...(table.raceNo > 0
        ? { race: { no: table.raceNo, level: table.level, seed: table.seed, startsIn: table.startAt - now, endsIn: table.endAt - now } }
        : {}),
      ...(table.state === 'result' && table.places ? { places: table.places } : {}),
    }
    for (const seat of table.seats) seat.wire?.send(JSON.stringify({ ...said, you: seat.n } satisfies TableSaid))
  }

  /** Where everyone who moved is, to everyone. Nothing is sent when nobody moved. */
  private sayAt(table: Table) {
    const a: TableAt['a'] = []
    for (const s of table.seats) {
      if (!s.moved) continue
      s.moved = false
      a.push([s.n, Math.round(s.x * 100) / 100, Math.round(s.y * 100) / 100, s.f])
    }
    if (a.length === 0) return
    const text = JSON.stringify({ t: 'at', a } satisfies TableHeard)
    for (const s of table.seats) s.wire?.send(text)
  }
}

/** The key a device makes for its seat: long enough that nobody guesses another's. */
const KEY = /^[\w-]{16,64}$/
/** How often each connection is asked if it's still there, and told this end is. */
const BEAT_MS = 15_000
/** How long a connection that was told no has to say goodbye before it's ended from this end. */
const TOLD_NO_MS = 2_000
/**
 * How often one address may ask for a seat by a page's address (ADR 0105): a phone whose signal comes and goes asks
 * again every few seconds, and a whole crew can be behind one address, so it's a generous allowance and still a floor
 * under what one address can ask of the server.
 */
const SEAT_LIMIT = { max: 240, timeWindow: 60_000 }

/**
 * The ways to a table. Staff come by `/api/games/table`, which the sign-in guards as it does every `/api` address, and
 * are named from their account. A freelancer comes by their own page's address, which is their credential everywhere
 * else too, and is named from their page. Both are shown as the boards show people: a first name and an initial.
 * `?code=` joins a table; without one a new table is opened.
 */
export function registerTables(app: FastifyInstance, db: Db, options: { signIn: boolean; beatMs?: number; raceLimitMs?: number; toldNoMs?: number }): Tables {
  const tables = new Tables(Date.now, options.raceLimitMs)
  // A phone that drops off says nothing: each connection is pinged, and one that missed the last ping is let go, which
  // starts the minute its seat is held for. The beat is the same the other way, for a device to know this end is here.
  const answered = new Map<WebSocket, boolean>()
  const beat = JSON.stringify({ t: 'beat' } satisfies TableBeat)
  const beating = setInterval(() => {
    for (const [ws, heard] of answered) {
      if (!heard) {
        ws.terminate()
        continue
      }
      answered.set(ws, false)
      if (ws.readyState !== ws.OPEN) continue
      ws.ping()
      ws.send(beat)
    }
  }, options.beatMs ?? BEAT_MS)
  beating.unref()
  app.addHook('onClose', async () => {
    clearInterval(beating)
    tables.shut()
  })

  const seat = (ws: WebSocket, req: FastifyRequest, name: string | undefined, numbered = false) => {
    const { code, key } = req.query as { code?: string; key?: string }
    if (!name || typeof key !== 'string' || !KEY.test(key) || (code !== undefined && !TABLE_CODE.test(code))) {
      // Told why, and not kept: nothing it says after this is listened to, and it's ended from here if it lingers.
      ws.send(JSON.stringify({ t: 'no', why: !name ? 'who' : 'gone' } satisfies TableNo))
      const linger = setTimeout(() => ws.terminate(), options.toldNoMs ?? TOLD_NO_MS)
      linger.unref()
      ws.on('close', () => clearTimeout(linger))
      return ws.close()
    }
    answered.set(ws, true)
    ws.on('pong', () => answered.set(ws, true))
    ws.on('message', (data) => tables.hear(ws, String(data)))
    ws.on('close', () => {
      answered.delete(ws)
      tables.gone(ws)
    })
    tables.sit(ws, { name, key, numbered, ...(code !== undefined ? { code } : {}) })
  }

  app.get('/api/games/table', { websocket: true }, async (socket, req) => {
    // With no sign-in (a copy on a laptop, the tests, a demo behind its passcode) nobody has a name of their own.
    if (req.user) seat(socket, req, boardName(req.user.name))
    else seat(socket, req, options.signIn ? undefined : 'Player', true)
  })

  // By a page's address, who it is is settled before the connection is taken, as it is for the app's own address: an
  // address that is nobody's page is answered as any other page under it is, and no connection is made.
  const named = new WeakMap<FastifyRequest['raw'], string>()
  const whose = async (req: FastifyRequest<{ Params: { token: string } }>, reply: FastifyReply) => {
    // Someone signed in to the app on this device is who is playing, as with a round played (ADR 0320).
    const session = options.signIn ? readCookie(req, SESSION_COOKIE) : undefined
    const staff = session ? (await sessionUser(db.reads, session))?.user : undefined
    const person = staff ? undefined : await personByToken(db.reads, req.params.token)
    const name = staff ? boardName(staff.name) : person ? boardName(person.name) : undefined
    if (!name) return reply.code(404).send({ error: 'Not found' })
    named.set(req.raw, name)
  }
  app.get<{ Params: { token: string } }>('/f/:token/table', { websocket: true, preValidation: whose, config: { rateLimit: SEAT_LIMIT } }, (socket, req) => {
    seat(socket, req, named.get(req.raw))
  })

  return tables
}
