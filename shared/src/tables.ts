/**
 * A table: a few people playing a hidden game together, each on their own device (ADR 0339). One person opens it and
 * gets a four-letter code; the rest join with the code or the link that carries it. The server holds a table in its
 * memory while it's in use and nowhere else (server/src/achievements/tables.ts), and decides what happened; a device
 * says what its player did and draws what it's told. What they say to each other is here.
 *
 * The first game on it is a race at Get to the gig: the same venue for everyone, each running their own, the others
 * drawn where they last said they were.
 */
import { z } from 'zod'

/** The letters a table's code is made of: no vowels, so it never spells anything, and none that read as another. */
export const TABLE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
export const TABLE_CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/
/** A code as typed or pasted: spaces out, capitals in. Empty when it isn't one. */
export const tableCode = (typed: string): string => {
  const code = typed.replace(/\s+/g, '').toUpperCase()
  return TABLE_CODE.test(code) ? code : ''
}

/** How many race at one table. More ghosts than this and a phone's screen is all ghosts. */
export const TABLE_SEATS = 6
/** How long a seat is kept for a device that dropped off: a tunnel, a call, the app put away. */
export const SEAT_HELD_MS = 60_000
/** From Start to Go, so everyone has the venue drawn and a thumb ready. */
export const RACE_COUNT_MS = 4_000
/** The longest a race runs: doors open, wherever anyone is. */
export const RACE_LIMIT_MS = 120_000
/** Once someone is on stage, the rest have this long. */
export const RACE_AFTER_FIRST_MS = 20_000
/** How often a device says where its player is, and the server passes it on. */
export const RACE_SAYS_MS = 125

export type TableState = 'lobby' | 'count' | 'race' | 'result'

export interface TableSeat {
  /** The seat's number at this table, from 1, in the order people sat down. */
  n: number
  name: string
  /** Connected now. A seat whose device dropped off is kept for a minute, and shown as away. */
  here: boolean
  /** Races won at this table. */
  wins: number
  /** In the race that's on, or the one whose result is up: someone who sat down mid-race is in the next one. */
  racing: boolean
}

export interface TablePlace {
  n: number
  /** Start to stage, in thousandths of a second, by the server's clock. None for someone who didn't get there. */
  ms?: number
  /** How far along the venue they were, in metres, when the doors opened. */
  metres: number
}

/** The whole of a table, sent to everyone at it each time anything about it changes. Times are from the moment it's sent. */
export interface TableSaid {
  t: 'table'
  code: string
  /** The seat this device has. */
  you: number
  /** The seat that starts races: whoever has been at the table longest and is here. */
  host: number
  state: TableState
  seats: TableSeat[]
  /** The race being counted in or run, or the one just over. */
  race?: {
    /** The first race at a table is 1. */
    no: number
    /** Which venue, as Get to the gig counts them: they get harder. */
    level: number
    /** What the venue is built from, so it's the same on every device and new to all of them. */
    seed: number
    /** Until Go; under nothing once it's running, by how long it has been. */
    startsIn: number
    /** Until the doors open. */
    endsIn: number
  }
  /** Who came where, once it's over: those who reached the stage by time, then the rest by how far they got. */
  places?: TablePlace[]
}

/** Where the others are, several times a second while a race runs: seat, x and y in the venue's tiles, and what they're doing. */
export interface TableAt {
  t: 'at'
  a: [n: number, x: number, y: number, f: number][]
}
/** What a runner is doing, as bits of `f`. */
export const AT_FACES_RIGHT = 1
export const AT_ON_THE_GROUND = 2
export const AT_ON_STAGE = 4

/** The table can't be joined, or has shut: said once, and then the connection closes. */
export interface TableNo {
  t: 'no'
  /** `gone` is a code no table has (it shut, or was mistyped); `full` has no seat left; `busy` is too many tables at once; `who` is someone the server can't name. */
  why: 'gone' | 'full' | 'busy' | 'who'
}

/** Said every so often while nothing else is, so a device can tell a quiet table from a dead connection. */
export interface TableBeat {
  t: 'beat'
}

export type TableHeard = TableSaid | TableAt | TableNo | TableBeat

/** What a device says. Anything else is ignored. */
export const tableMessage = z.discriminatedUnion('t', [
  /** Start a race: the host's alone. */
  z.object({ t: z.literal('start') }),
  z.object({ t: z.literal('at'), x: z.number().min(-10).max(5000), y: z.number().min(-100).max(100), f: z.number().int().min(0).max(7) }),
  /** On stage. The time is the server's, from when it hears this. */
  z.object({ t: z.literal('done') }),
  /** Leaving for good: the seat is given up now rather than held. */
  z.object({ t: z.literal('leave') }),
])
export type TableTold = z.infer<typeof tableMessage>

/** A race's time as it's read: "24.6 s". */
export const raceTime = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/** "1st", "2nd", "3rd", "4th". */
export const placeName = (place: number): string => `${place}${place === 1 ? 'st' : place === 2 ? 'nd' : place === 3 ? 'rd' : 'th'}`
