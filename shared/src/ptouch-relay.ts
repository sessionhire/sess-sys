import type { PtouchModelId } from './ptouch.ts'

/**
 * The Brother relay (ADR 0278): a small program on a spare computer on the
 * warehouse network (a Raspberry Pi, an old Mac or a Windows PC) that keeps
 * asking the app over the internet whether there is anything for the
 * PT-P900W, and carries the bytes to the printer's address on the network
 * and its answers back. It connects out, as the Zebra does (ADR 0191), so
 * nothing on the network is opened to the internet, and it does no thinking
 * of its own: what is said to the printer and what its answers mean stay in
 * shared/src/ptouch.ts, said by the app.
 */

/** Where the relay asks for its next step, under the app's address. */
export const PTOUCH_RELAY_PATH = '/api/ptouch/relay/next'

/** The name the relay program is downloaded as. */
export const PTOUCH_RELAY_FILE = 'session-hire-relay.mjs'

/** How long the app holds the relay's question open when there's nothing to do, before it asks again. */
export const PTOUCH_RELAY_HOLD_MS = 25_000

/** One step for the relay: the same five calls the apps' Ptouch plugin has, to the printer it was set up for. */
export type PtouchRelayOp =
  | { id: string; op: 'open' }
  | { id: string; op: 'write'; data: string }
  | { id: string; op: 'read'; bytes: number; timeoutMs: number }
  | { id: string; op: 'close' }

/** How a step went: bytes read come back as base64. */
export type PtouchRelayAnswer = { id: string; ok: true; data?: string } | { id: string; ok: false; error: string }

/** What the relay says of itself each time it asks. */
export interface PtouchRelayHello {
  /** The computer's name on the network. */
  name: string
  /** The printer's address it was set up for, such as 192.168.1.50 or 192.168.1.50:9100. */
  printer: string
  /** The relay program's own version. */
  version: string
  /** linux, darwin or win32. */
  platform: string
}

/** What the last check of the printer through the relay found. */
export interface PtouchRelayCheck {
  /** When, as an ISO time. */
  at: string
  /** The printer answered. */
  reached: boolean
  /** What it is, when it said. */
  model?: PtouchModelId
  /** What's in it, in words, such as "8.8 mm heat-shrink tube (2:1)". */
  loaded?: string
  /** What's wrong with it, or why it couldn't be reached, in the crew's words. */
  words?: string
}

/** What Admin and, later, the Print buttons are told: never the key. */
export interface PtouchRelayState {
  /** Admin › Connections › Brother relay: whether a relay may connect at all. */
  on: boolean
  /** A relay program has been made with a key, so one can connect. */
  paired: boolean
  /** The app's address now, which the relay program is made for. */
  address: string
  /** The app's address when the program was made; a different one now means the relay needs a new program. */
  pairedAddress?: string
  /** Asking now, or within the last minute. */
  connected: boolean
  /** When it last asked, as an ISO time. */
  lastSeen?: string
  /** What it said of itself, while connected. */
  relay?: PtouchRelayHello
  /** The last check of the printer through it, since the app started. */
  check?: PtouchRelayCheck
}

/** The relay program, made once with a new key: the key isn't kept anywhere it can be read back. */
export interface PtouchRelaySetup {
  /** The program, with the app's address and the key in it, to save as PTOUCH_RELAY_FILE. */
  program: string
  state: PtouchRelayState
}

/** How the relay reads on its card, in a pill and a line. */
export function ptouchRelayWords(state: Pick<PtouchRelayState, 'on' | 'paired' | 'connected' | 'check'>): {
  tone: 'confirmed' | 'pending' | 'bad' | 'cancelled'
  pill: string
  help?: string
} {
  if (!state.on) return { tone: 'cancelled', pill: 'Off' }
  if (!state.paired) return { tone: 'pending', pill: 'Not set up', help: 'Make the relay program and run it on the computer by the printer.' }
  if (!state.connected) return { tone: 'bad', pill: 'Not connected', help: 'Check the relay computer is on, and on the internet.' }
  if (state.check && !state.check.reached) return { tone: 'bad', pill: 'Printer not reached', help: state.check.words }
  if (state.check?.words) return { tone: 'bad', pill: 'Printer needs a look', help: state.check.words }
  return { tone: 'confirmed', pill: 'Connected' }
}

/**
 * The relay program's version as the app now makes it (server/src/ptouch/relay-program.mjs says the same). A relay
 * that says an older one still works, and Admin says there's a newer program to put on its computer.
 * 1.1 (12 December 2026): on Windows, the installed copy, which holds the key, is shut to other users.
 */
export const PTOUCH_RELAY_VERSION = '1.1'
