import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  packDots,
  PTOUCH_RELAY_PATH,
  PTOUCH_RELAY_VERSION,
  ptouchRelayWords,
  ptouchTape,
  type PtouchDots,
  type PtouchRelayPrinted,
  type PtouchRelaySetup,
  type PtouchRelayState,
} from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { TOO_MANY, WRONG_KEYS } from '../src/http.ts'
import { RelayAway, RelayHub } from '../src/ptouch/relay.ts'
import { relayProgram } from '../src/ptouch/routes.ts'
import { FakeP900w } from './fake-p900w.ts'
import { server, staff, WINDOWS } from './people.ts'

/**
 * The Brother relay (ADR 0278): the real relay program, run as the warehouse computer would run it, asks the app for
 * steps and carries them to a pretend PT-P900W on a TCP port, which answers a status request as the printer does.
 */

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

/** A pretend PT-P900W on the network, switched off at the end. */
async function pretendP900w() {
  const p = await new FakeP900w().listen()
  stops.push(() => p.close())
  return p
}

async function setUp() {
  const { app, db } = await server({ ptouchRelay: { holdMs: 300, pickUpMs: 2_000, stepMs: 3_000 } })
  await app.listen({ port: 0, host: '127.0.0.1' })
  const origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await app.inject({ method, url, cookies: colly.cookies, ...(payload === undefined ? {} : { payload }) } as const)
    return { status: res.statusCode, body: res.json() as T }
  }
  const state = async () => (await call<PtouchRelayState>('GET', '/api/ptouch/relay')).body
  const until = async (test: (s: PtouchRelayState) => boolean) => {
    for (let i = 0; i < 150; i++) {
      const s = await state()
      if (test(s)) return s
      await new Promise((r) => setTimeout(r, 40))
    }
    throw new Error(`Never came: ${JSON.stringify(await state())}`)
  }
  /** Turns it on and makes the program; the key is read out of it, as the relay computer would have it. */
  const pair = async () => {
    await call('POST', '/api/ptouch/relay/use', { on: true })
    const { body } = await call<PtouchRelaySetup>('POST', '/api/ptouch/relay/pair')
    const key = /^const SETUP = (\{.*\})$/m.exec(body.program)![1]!
    return { setup: body, key: (JSON.parse(key) as { key: string }).key }
  }
  /** Runs the real program, made for this app's address, against a printer address. */
  const relay = async (key: string, printer: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'relay-'))
    const file = join(dir, 'session-hire-relay.mjs')
    writeFileSync(file, await relayProgram(origin, key))
    const child: ChildProcess = spawn(process.execPath, [file, printer], { stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    child.stdout!.on('data', (d) => (said += String(d)))
    child.stderr!.on('data', (d) => (said += String(d)))
    stops.push(() => child.kill())
    return { child, said: () => said }
  }
  return { app, call, state, until, pair, relay }
}

describe('the Brother relay', () => {
  it('runs the downloaded program, which connects out and checks the printer for the app', async () => {
    const printer = await pretendP900w()
    const { call, until, pair, relay } = await setUp()
    const { setup, key } = await pair()
    expect(setup.program).toContain('const SETUP = {"app":"http://localhost:80"')
    expect(setup.state).toMatchObject({ on: true, paired: true, connected: false })
    expect(JSON.stringify(setup.state)).not.toContain(key)

    await relay(key, `127.0.0.1:${printer.port}`)
    const on = await until((s) => s.connected)
    expect(on.relay).toMatchObject({ printer: `127.0.0.1:${printer.port}`, version: PTOUCH_RELAY_VERSION })
    expect(ptouchRelayWords(on)).toMatchObject({ tone: 'confirmed', pill: 'Connected' })

    const { status, body } = await call<PtouchRelayState>('POST', '/api/ptouch/relay/check')
    expect(status).toBe(200)
    expect(body.check).toMatchObject({ reached: true, model: 'p900w', loaded: expect.stringContaining('8.8') })
    expect(body.check?.words).toBeUndefined()
    // What the printer got: the P900W's 200 nulls, initialise, and the status request.
    expect(printer.got.slice(0, 200).every((b) => b === 0)).toBe(true)
    expect(printer.got.slice(200)).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
  })

  it('says the version the app says it makes', async () => {
    expect(await relayProgram('https://app.example', 'k')).toContain(`const VERSION = '${PTOUCH_RELAY_VERSION}'`)
  })

  it('says when the relay is up but the printer isn’t there', async () => {
    const gone = await pretendP900w()
    const { call, until, pair, relay } = await setUp()
    const { key } = await pair()
    stops.shift()!() // the printer is switched off
    await relay(key, gone.address)
    await until((s) => s.connected)
    const { body } = await call<PtouchRelayState>('POST', '/api/ptouch/relay/check')
    expect(body.check).toMatchObject({ reached: false, words: expect.stringContaining('couldn’t reach the printer') })
    expect(ptouchRelayWords(body).pill).toBe('Printer not reached')
  })

  it('lets in only the latest key, and only while it is on', async () => {
    const { app, call, pair, state } = await setUp()
    const ask = (key: string) =>
      app.inject({
        method: 'POST',
        url: PTOUCH_RELAY_PATH,
        headers: { authorization: `Bearer ${key}` },
        payload: { hello: { name: 'pi', printer: '10.0.0.9' } },
      })
    const first = await pair()
    expect((await ask('wrong')).statusCode).toBe(401)
    expect((await ask(first.key)).json()).toEqual({})
    const second = await pair()
    expect((await ask(first.key)).statusCode).toBe(401)
    expect((await ask(second.key)).statusCode).toBe(200)
    await call('POST', '/api/ptouch/relay/use', { on: false })
    expect((await ask(second.key)).statusCode).toBe(503)
    expect((await state()).connected).toBe(false)
    await call('POST', '/api/ptouch/relay/use', { on: true })
    await call('POST', '/api/ptouch/relay/forget')
    expect((await ask(second.key)).statusCode).toBe(401)
    expect(await state()).toMatchObject({ on: true, paired: false })
    // Checking needs one set up.
    expect((await call('POST', '/api/ptouch/relay/check')).status).toBe(409)
  })

  it('has an address that keeps giving a key that isn’t the one wait out the minute, and lets the relay in from its own (ADR 0388)', async () => {
    const { app, pair } = await setUp()
    const ask = (key: string, from: string) =>
      app.inject({
        method: 'POST',
        url: PTOUCH_RELAY_PATH,
        headers: { authorization: `Bearer ${key}`, 'x-forwarded-for': from },
        payload: { hello: { name: 'pi', printer: '10.0.0.9' } },
      })
    const { key } = await pair()
    // Let in, again and again: the second time on the digest of the key found right, with no slow sum.
    for (let i = 0; i < 3; i++) expect((await ask(key, '203.0.113.5')).statusCode).toBe(200)
    for (let i = 0; i < WRONG_KEYS.max; i++) expect((await ask(`wrong-${i}`, '198.51.100.9')).statusCode).toBe(401)
    const shut = await ask('wrong-again', '198.51.100.9')
    expect(shut.statusCode).toBe(429)
    expect(Number(shut.headers['retry-after'])).toBeGreaterThan(0)
    expect(shut.json().error).toBe(TOO_MANY)
    // Not even the right key from there, for the rest of the minute; the relay's own address is let in as before.
    expect((await ask(key, '198.51.100.9')).statusCode).toBe(429)
    expect((await ask(key, '203.0.113.5')).statusCode).toBe(200)
  })
})

describe('printing through the relay', () => {
  const tube = ptouchTape('p900w:hs2-8.8')
  /** A label as the app sends it: one bit a dot, as base64. */
  const label = (width: number): object => {
    const dots: PtouchDots = { width, height: tube.pins, data: new Uint8Array(width * tube.pins).map((_, i) => (i % 7 === 0 ? 1 : 0)) }
    const packed = packDots(dots)
    return { width, height: packed.height, bits: Buffer.from(packed.bits).toString('base64') }
  }

  it('checks the printer, sends the labels and waits for each to be printed', async () => {
    const printer = await pretendP900w()
    const { call, until, pair, relay } = await setUp()
    const { key } = await pair()
    await relay(key, printer.address)
    await until((s) => s.connected)
    const { status, body } = await call<PtouchRelayPrinted>('POST', '/api/ptouch/relay/print', { tape: tube.id, labels: [label(400), label(500), label(450)] })
    expect(status).toBe(200)
    expect(body).toEqual({ ok: true, loaded: 'p900w:hs2-8.8' })
    expect(printer.printed).toEqual([400, 500, 450])
  })

  it('says how many came out when the tube runs out part way', async () => {
    const printer = await pretendP900w()
    printer.left = 2
    const { call, until, pair, relay } = await setUp()
    const { key } = await pair()
    await relay(key, printer.address)
    await until((s) => s.connected)
    const { body } = await call<PtouchRelayPrinted>('POST', '/api/ptouch/relay/print', { tape: tube.id, labels: [label(400), label(500), label(450)] })
    expect(body).toEqual({ ok: false, words: expect.stringContaining('has run out'), loaded: 'p900w:hs2-8.8', printed: 2 })
    expect(printer.printed).toEqual([400, 500])
  })

  it('stops before printing when the tube in it is another, and says which', async () => {
    const printer = await pretendP900w()
    printer.media = { width: 24, kind: 0x11 }
    const { call, until, pair, relay } = await setUp()
    const { key } = await pair()
    await relay(key, printer.address)
    await until((s) => s.connected)
    const { body } = await call<PtouchRelayPrinted>('POST', '/api/ptouch/relay/print', { tape: tube.id, labels: [label(400)] })
    expect(body).toMatchObject({ ok: false, loaded: 'p900w:hs2-23.6', words: expect.stringContaining('23.6 mm') })
    expect(printer.printed).toEqual([])
  })

  it('turns away labels that don’t fit the tube, and says when the relay is away', async () => {
    const { call, pair } = await setUp()
    expect((await call('POST', '/api/ptouch/relay/print', { tape: tube.id, labels: [label(400)] })).status).toBe(409)
    await pair()
    const wrong = { width: 400, height: tube.pins + 8, bits: Buffer.alloc((400 * (tube.pins + 8)) / 8).toString('base64') }
    expect((await call('POST', '/api/ptouch/relay/print', { tape: tube.id, labels: [wrong] })).status).toBe(400)
    expect((await call('POST', '/api/ptouch/relay/print', { tape: 'e560bt:hs2-8.8', labels: [label(400)] })).status).toBe(400)
    const away = await call<PtouchRelayPrinted>('POST', '/api/ptouch/relay/print', { tape: tube.id, labels: [label(400)] })
    expect(away.body).toMatchObject({ ok: false, words: expect.stringContaining('isn’t connected') })
  })
})

describe('the hub', () => {
  const hello = { name: 'pi', printer: '10.0.0.9', version: '1.0', platform: 'linux' }
  const never = new AbortController().signal

  it('says the relay is away when it isn’t asking', async () => {
    const hub = new RelayHub({ seen: async () => undefined, holdMs: 50, pickUpMs: 50, stepMs: 50 })
    await expect(hub.session((link) => link.open())).rejects.toBeInstanceOf(RelayAway)
  })

  it('keeps one conversation with the printer at a time, in turn', async () => {
    const hub = new RelayHub({ seen: async () => undefined, holdMs: 200, pickUpMs: 500, stepMs: 500 })
    const done: string[] = []
    // A pretend relay: does each step at once, writing down what it was asked.
    let running = true
    void (async () => {
      let answer
      while (running) {
        const op = await hub.next(hello, answer, never)
        answer = op && { id: op.id, ok: true as const, ...(op.op === 'read' ? { data: Buffer.from([op.bytes]).toString('base64') } : {}) }
        if (op) done.push(op.op)
      }
    })()
    const talk = (n: number) =>
      hub.session(async (link) => {
        await link.open()
        await link.write(new Uint8Array([n]))
        return (await link.read(n, 100))[0]
      })
    const [a, b] = await Promise.all([talk(3), talk(7)])
    running = false
    expect([a, b]).toEqual([3, 7])
    expect(done).toEqual(['open', 'write', 'read', 'close', 'open', 'write', 'read', 'close'])
    hub.close()
  })
})
