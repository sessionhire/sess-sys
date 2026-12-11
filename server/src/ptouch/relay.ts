import { randomUUID } from 'node:crypto'
import { PTOUCH_RELAY_HOLD_MS, type PtouchRelayAnswer, type PtouchRelayHello, type PtouchRelayOp } from '@sh/shared'

/**
 * The app's side of the Brother relay (ADR 0278). The relay keeps a question
 * open at PTOUCH_RELAY_PATH: the answer is its next step, or nothing after
 * PTOUCH_RELAY_HOLD_MS, and it asks again at once, bringing how the step it
 * was given went. Asking over plain HTTPS rather than a WebSocket means the
 * program runs on any Node.js from 18, which is what an old Mac and a
 * Raspberry Pi's own packages have, and needs nothing installed beside it.
 *
 * One conversation with the printer at a time: `session` queues the rest, so
 * two prints never mix their bytes.
 */

/** Something to tell the person: the relay isn't asking, or didn't answer. */
export class RelayAway extends Error {}

/** The five calls, as the apps' plugin has them, run on the printer through the relay. */
export interface RelayLink {
  open(): Promise<void>
  write(bytes: Uint8Array): Promise<void>
  /** Up to `bytes` read within `timeoutMs`, perhaps none. */
  read(bytes: number, timeoutMs: number): Promise<Uint8Array>
  close(): Promise<void>
}

type Step =
  | { id: string; op: 'open' }
  | { id: string; op: 'write'; data: string }
  | { id: string; op: 'read'; bytes: number; timeoutMs: number }
  | { id: string; op: 'close' }

interface Pending {
  resolve: (a: PtouchRelayAnswer) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

export interface RelayHubOptions {
  /** Heard from: at most once a minute, so asking every 25 seconds doesn't write each time. */
  seen: (hello: PtouchRelayHello) => Promise<void>
  /** How long the relay's question is held open. */
  holdMs?: number
  /** How long a step waits to be picked up by a relay that isn't asking just then. */
  pickUpMs?: number
  /** How long a step that isn't a read may take on the relay, there and back. */
  stepMs?: number
}

export class RelayHub {
  private asking?: { give: (op: PtouchRelayOp | undefined) => void; timer: NodeJS.Timeout }
  private queue: Step[] = []
  private pending = new Map<string, Pending>()
  private line: Promise<unknown> = Promise.resolve()
  private lastAsked = 0
  private lastWritten = 0
  private hello?: PtouchRelayHello
  private readonly holdMs: number
  private readonly pickUpMs: number
  private readonly stepMs: number

  constructor(private readonly options: RelayHubOptions) {
    this.holdMs = options.holdMs ?? PTOUCH_RELAY_HOLD_MS
    this.pickUpMs = options.pickUpMs ?? 8_000
    this.stepMs = options.stepMs ?? 15_000
  }

  /** Asking now, or within a little more than one hold of the last time. */
  get connected(): boolean {
    return !!this.asking || this.pending.size > 0 || Date.now() - this.lastAsked < this.holdMs + 35_000
  }

  snapshot(): { connected: boolean; lastSeen?: string; relay?: PtouchRelayHello } {
    const connected = this.connected
    return {
      connected,
      ...(this.lastAsked ? { lastSeen: new Date(this.lastAsked).toISOString() } : {}),
      ...(connected && this.hello ? { relay: this.hello } : {}),
    }
  }

  /** The relay asks, with how its last step went: the answer is its next step, or none once the hold is up. */
  async next(hello: PtouchRelayHello, answer: PtouchRelayAnswer | undefined, gone: AbortSignal): Promise<PtouchRelayOp | undefined> {
    this.lastAsked = Date.now()
    this.hello = hello
    if (Date.now() - this.lastWritten > 60_000) {
      this.lastWritten = Date.now()
      void this.options.seen(hello).catch(() => undefined)
    }
    if (answer) {
      const p = this.pending.get(answer.id)
      if (p) {
        this.pending.delete(answer.id)
        clearTimeout(p.timer)
        p.resolve(answer)
      }
    }
    // A second question (another copy of the program, or one that lost its connection without saying) takes over.
    this.release()
    const ready = this.queue.shift()
    if (ready) return ready
    if (gone.aborted) return undefined
    return new Promise((give) => {
      const timer = setTimeout(() => {
        if (this.asking?.timer === timer) this.asking = undefined
        this.lastAsked = Date.now()
        give(undefined)
      }, this.holdMs)
      this.asking = { give, timer }
      // The relay hung up: nothing is handed to a question no one is waiting on.
      gone.addEventListener('abort', () => {
        if (this.asking?.timer !== timer) return
        clearTimeout(timer)
        this.asking = undefined
        give(undefined)
      })
    })
  }

  /** Lets go of the relay's open question, with nothing for it. */
  private release(op?: PtouchRelayOp) {
    const a = this.asking
    if (!a) return false
    this.asking = undefined
    clearTimeout(a.timer)
    this.lastAsked = Date.now()
    a.give(op)
    return true
  }

  private run(step: Step, waitMs: number): Promise<PtouchRelayAnswer> {
    if (!this.connected) return Promise.reject(new RelayAway('The relay isn’t connected. Check the computer it runs on is on, and on the internet.'))
    return new Promise<PtouchRelayAnswer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(step.id)
        this.queue = this.queue.filter((s) => s !== step)
        reject(new RelayAway('The relay didn’t answer in time.'))
      }, this.pickUpMs + waitMs)
      this.pending.set(step.id, { resolve, reject, timer })
      if (!this.release(step)) this.queue.push(step)
    })
  }

  private async step(step: Step, waitMs = this.stepMs): Promise<string | undefined> {
    const a = await this.run(step, waitMs)
    if (!a.ok) throw new Error(a.error || 'The relay couldn’t do that.')
    return a.data
  }

  /** A conversation with the printer, after any already going: the link is closed at the end whatever happens. */
  session<T>(talk: (link: RelayLink) => Promise<T>): Promise<T> {
    const id = () => randomUUID()
    let opened = false
    const link: RelayLink = {
      open: async () => {
        await this.step({ id: id(), op: 'open' })
        opened = true
      },
      write: async (bytes) => void (await this.step({ id: id(), op: 'write', data: Buffer.from(bytes).toString('base64') }, this.stepMs + bytes.length / 50)),
      read: async (bytes, timeoutMs) => Buffer.from((await this.step({ id: id(), op: 'read', bytes, timeoutMs }, timeoutMs + this.stepMs)) ?? '', 'base64'),
      close: async () => {
        if (!opened) return
        opened = false
        await this.step({ id: id(), op: 'close' })
      },
    }
    const turn = this.line.then(async () => {
      try {
        return await talk(link)
      } finally {
        await link.close().catch(() => undefined)
      }
    })
    this.line = turn.catch(() => undefined)
    return turn
  }

  /** Off, a new key or forgotten: whatever is waiting gives up, and the relay's question is let go. */
  dropAll(why = 'The relay was turned off.') {
    this.queue = []
    for (const [key, p] of this.pending) {
      this.pending.delete(key)
      clearTimeout(p.timer)
      p.reject(new RelayAway(why))
    }
    this.release()
    this.lastAsked = 0
    this.hello = undefined
  }

  close() {
    this.dropAll('The app is stopping.')
  }
}
