import { readFile } from 'node:fs/promises'
import {
  PTOUCH_PROBLEMS,
  PTOUCH_RELAY_PATH,
  ptouchLongest,
  ptouchPrint,
  ptouchShortest,
  PTOUCH_TAPES,
  unpackDots,
  type PtouchDots,
  type PtouchRelayPrinted,
  ptouchModel,
  ptouchStatusRequest,
  readPtouchStatus,
  type PtouchRelayAnswer,
  type PtouchRelayCheck,
  type PtouchRelayHello,
  type PtouchRelaySetup,
  type PtouchRelayState,
} from '@sh/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Db } from '../db.ts'
import { clientAddress, Knocks, publicOrigin, tooMany, WRONG_KEYS } from '../http.ts'
import { hashSecret, newSecret, secretMatches } from '../printer/setup.ts'
import { forgetPrinter, getPrinter, pairPrinter, RELAY_ID, relaySeen, setPrinterUsed } from '../printer/store.ts'
import { RelayAway, RelayHub, type RelayHubOptions } from './relay.ts'

/**
 * The Brother relay (ADR 0278). Admin › Connections › Brother relay turns it
 * on and makes the relay program, with the app's address and a new key in it;
 * anyone signed in sees how it is, and can have it check the printer. The
 * relay itself asks at PTOUCH_RELAY_PATH, open to the internet the way the
 * Zebra's way in is, and is let in only with the key from its program, and
 * only while the relay is on.
 */

/** Asking every 25 seconds, and once a step while printing: a busy run of labels is a few hundred a minute. */
const RELAY_LIMIT = { max: 600, timeWindow: 60_000 }

const PROGRAM = new URL('./relay-program.mjs', import.meta.url)
/** The line in the program that the app's address and the key go in. */
const SETUP_LINE = /^const SETUP = null\b.*$/m

export interface PtouchRelayOptions extends Omit<RelayHubOptions, 'seen'> {
  db: Db
}

const bearer = (header: string | undefined) => (header && /^Bearer\s+(\S+)$/i.exec(header)?.[1]) || ''

const helloFrom = (v: unknown): PtouchRelayHello | undefined => {
  if (!v || typeof v !== 'object') return undefined
  const h = v as Record<string, unknown>
  const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
  const name = text(h.name, 80)
  if (!name) return undefined
  return { name, printer: text(h.printer, 120), version: text(h.version, 20), platform: text(h.platform, 20) }
}

const answerFrom = (v: unknown): PtouchRelayAnswer | undefined => {
  if (!v || typeof v !== 'object') return undefined
  const a = v as Record<string, unknown>
  if (typeof a.id !== 'string') return undefined
  if (a.ok === true) return { id: a.id, ok: true, ...(typeof a.data === 'string' ? { data: a.data } : {}) }
  return { id: a.id, ok: false, error: typeof a.error === 'string' ? a.error.slice(0, 300) : 'It went wrong on the relay.' }
}

/** The program as it is downloaded: the app's address and the key on the line kept for them. */
export async function relayProgram(app: string, key: string): Promise<string> {
  const source = await readFile(PROGRAM, 'utf8')
  return source.replace(SETUP_LINE, `const SETUP = ${JSON.stringify({ app, key })}`)
}

export function registerPtouchRelayRoutes(app: FastifyInstance, { db, ...options }: PtouchRelayOptions): RelayHub {
  const hub = new RelayHub({ ...options, seen: (hello) => relaySeen(db, hello.name) })
  let check: PtouchRelayCheck | undefined
  app.addHook('onClose', async () => hub.close())

  const state = async (req: FastifyRequest): Promise<PtouchRelayState> => {
    const row = await getPrinter(db.reads, RELAY_ID)
    const live = hub.snapshot()
    const connected = row.used && !!row.secretHash && live.connected
    const lastSeen = live.lastSeen ?? row.lastSeen ?? undefined
    return {
      on: row.used,
      paired: !!row.secretHash,
      address: publicOrigin(req),
      ...(row.pairedOrigin ? { pairedAddress: row.pairedOrigin } : {}),
      connected,
      ...(lastSeen ? { lastSeen } : {}),
      ...(connected && live.relay ? { relay: live.relay } : {}),
      ...(row.used && row.secretHash && check ? { check } : {}),
    }
  }

  const wrong = new Knocks(WRONG_KEYS.max, WRONG_KEYS.windowMs)
  const letIn = async (req: FastifyRequest, reply: FastifyReply) => {
    const row = await getPrinter(db.reads, RELAY_ID)
    if (!row.used) return reply.code(503).send({ error: 'The Brother relay is off in the app: turn it on under Admin › Connections.' })
    // An address that keeps giving a key that isn't the one waits out the minute (ADR 0388).
    const from = clientAddress(req)
    const wait = wrong.wait(from)
    if (wait) return reply.code(429).header('retry-after', String(wait)).send({ error: tooMany(wait) })
    if (!(await secretMatches(bearer(req.headers.authorization), row.secretHash))) {
      wrong.add(from)
      return reply.code(401).send({ error: 'This relay program’s key isn’t the one the app has: download it again from Admin › Connections.' })
    }
  }

  app.post<{ Body: { hello?: unknown; answer?: unknown } }>(
    PTOUCH_RELAY_PATH,
    // The relay program, let in by its key (ADR 0358).
    { preValidation: letIn, config: { public: true, rateLimit: RELAY_LIMIT, anySite: true }, bodyLimit: 64 * 1024 },
    async (req, reply) => {
      const hello = helloFrom(req.body?.hello)
      if (!hello) return reply.code(400).send({ error: 'Say which relay this is.' })
      const gone = new AbortController()
      req.raw.on('close', () => gone.abort())
      reply.raw.on('close', () => gone.abort())
      const op = await hub.next(hello, answerFrom(req.body?.answer), gone.signal)
      return op ? { op } : {}
    }
  )

  app.get('/api/ptouch/relay', async (req): Promise<PtouchRelayState> => state(req))

  app.post<{ Body: { on?: unknown } }>('/api/ptouch/relay/use', { config: { needs: 'settings' } }, async (req, reply) => {
    if (typeof req.body?.on !== 'boolean') return reply.code(400).send({ error: 'Say on or off.' })
    await setPrinterUsed(db, req.body.on, RELAY_ID)
    if (!req.body.on) {
      hub.dropAll()
      check = undefined
    }
    return state(req)
  })

  // A new program, with a new key: the old program stops being let in. The key is in the answer and nowhere else.
  app.post('/api/ptouch/relay/pair', { config: { needs: 'settings' } }, async (req, reply): Promise<PtouchRelaySetup | undefined> => {
    const origin = publicOrigin(req)
    const url = new URL(origin)
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
      return reply.code(400).send({ error: `The app's address (${origin}) isn't https, and the relay only connects securely. Set PUBLIC_URL.` })
    const key = newSecret()
    await pairPrinter(db, hashSecret(key), origin, RELAY_ID)
    hub.dropAll('A new relay program was made.')
    check = undefined
    return { program: await relayProgram(origin, key), state: await state(req) }
  })

  app.post('/api/ptouch/relay/forget', { config: { needs: 'settings' } }, async (req) => {
    await forgetPrinter(db, RELAY_ID)
    hub.dropAll('The relay was forgotten.')
    check = undefined
    return state(req)
  })

  // Asks the printer how it is, through the relay: proves the whole way from the app to the printer.
  app.post('/api/ptouch/relay/check', async (req, reply) => {
    const row = await getPrinter(db.reads, RELAY_ID)
    if (!row.used || !row.secretHash) return reply.code(409).send({ error: 'Set the Brother relay up under Admin › Connections first.' })
    check = await checkPrinter(hub)
    return state(req)
  })

  // Labels through the relay: a run of them checked and printed as the apps print them (shared/src/ptouch-print.ts).
  app.post<{ Body: { tape?: unknown; labels?: unknown } }>(
    '/api/ptouch/relay/print',
    { config: { needs: 'stock' }, bodyLimit: 16 * 1024 * 1024 },
    async (req, reply): Promise<PtouchRelayPrinted | undefined> => {
      const tape = PTOUCH_TAPES.find((t) => t.id === req.body?.tape && t.model === 'p900w')
      const labels = tape ? labelsFrom(req.body?.labels, tape) : undefined
      if (!tape || !labels) return reply.code(400).send({ error: 'Those are not labels for the PT-P900W.' })
      const row = await getPrinter(db.reads, RELAY_ID)
      if (!row.used || !row.secretHash) return reply.code(409).send({ error: 'The Brother relay is off: set it up under Admin › Connections.' })
      try {
        const out = await hub.session((link) =>
          ptouchPrint(link, 'The PT-P900W', labels, tape, {
            unreachable: (e) => `The relay couldn’t reach the printer: ${e instanceof Error ? e.message : String(e)}.`,
          })
        )
        return out.ok
          ? { ok: true, ...(out.loaded ? { loaded: out.loaded.id } : {}) }
          : { ok: false, words: out.words, ...(out.loaded ? { loaded: out.loaded.id } : {}), ...(out.printed ? { printed: out.printed } : {}) }
      } catch (e) {
        if (e instanceof RelayAway) return { ok: false, words: e.message }
        throw e
      }
    }
  )

  return hub
}

/** The most labels in one request: the app sends ten at a time. */
const MAX_LABELS = 50

/** Labels as the app sends them, one bit a dot, checked against the tube: as wide as its pins, as long as it may be. */
function labelsFrom(v: unknown, tape: (typeof PTOUCH_TAPES)[number]): PtouchDots[] | undefined {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_LABELS) return undefined
  const out: PtouchDots[] = []
  for (const l of v as unknown[]) {
    const { width, height, bits } = (l ?? {}) as Record<string, unknown>
    if (typeof width !== 'number' || typeof height !== 'number' || typeof bits !== 'string') return undefined
    if (!Number.isInteger(width) || height !== tape.pins || width < ptouchShortest(tape) || width > ptouchLongest(tape)) return undefined
    const bytes = Buffer.from(bits, 'base64')
    if (bytes.length !== Math.ceil((width * height) / 8)) return undefined
    out.push(unpackDots({ width, height, bits: new Uint8Array(bytes) }))
  }
  return out
}

/** Opens the printer through the relay, asks its status and reads it into words. */
export async function checkPrinter(hub: RelayHub): Promise<PtouchRelayCheck> {
  const at = () => new Date().toISOString()
  try {
    return await hub.session(async (link) => {
      try {
        await link.open()
      } catch (e) {
        return { at: at(), reached: false, words: `The relay couldn’t reach the printer: ${e instanceof Error ? e.message : String(e)}` }
      }
      await link.write(ptouchStatusRequest('p900w'))
      const status = readPtouchStatus(await link.read(32, 2500))
      if (!status) return { at: at(), reached: true, words: 'The printer took the question but gave no status. It may not be a P-touch.' }
      return {
        at: at(),
        reached: true,
        model: status.model,
        ...(status.tape ? { loaded: status.tape.name } : {}),
        ...(status.problems.length
          ? { words: PTOUCH_PROBLEMS[status.problems[0]!] }
          : status.model !== 'p900w'
            ? { words: `It says it is a ${ptouchModel(status.model).name}.` }
            : {}),
      }
    })
  } catch (e) {
    return { at: at(), reached: false, words: e instanceof RelayAway ? e.message : 'The link to the printer dropped.' }
  }
}
