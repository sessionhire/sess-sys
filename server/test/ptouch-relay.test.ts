import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type Socket, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PTOUCH_RELAY_PATH, ptouchRelayWords, type PtouchRelaySetup, type PtouchRelayState } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { RelayAway, RelayHub } from '../src/ptouch/relay.ts'
import { relayProgram } from '../src/ptouch/routes.ts'
import { server, staff, WINDOWS } from './people.ts'

/**
 * The Brother relay (ADR 0278): the real relay program, run as the warehouse computer would run it, asks the app for
 * steps and carries them to a pretend PT-P900W on a TCP port, which answers a status request as the printer does.
 */

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

/** A pretend PT-P900W on the network: keeps what it's sent, and answers ESC i S with its 32-byte status. */
function pretendP900w(tape = { width: 9, kind: 0x11 }) {
  const got: number[] = []
  const sockets = new Set<Socket>()
  const srv: Server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('data', (chunk) => {
      got.push(...chunk)
      const end = got.slice(-3)
      if (end[0] === 0x1b && end[1] === 0x69 && end[2] === 0x53) {
        const s = Buffer.alloc(32)
        s.set([0x80, 0x20, 0x42, 0x30, 0x6f])
        s[10] = tape.width
        s[11] = tape.kind
        socket.write(s)
      }
    })
  })
  stops.push(() => {
    for (const s of sockets) s.destroy()
    srv.close()
  })
  return new Promise<{ port: number; got: number[] }>((resolve) =>
    srv.listen(0, '127.0.0.1', () => resolve({ port: (srv.address() as AddressInfo).port, got })),
  )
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
    expect(on.relay).toMatchObject({ printer: `127.0.0.1:${printer.port}`, version: '1.0' })
    expect(ptouchRelayWords(on)).toMatchObject({ tone: 'confirmed', pill: 'Connected' })

    const { status, body } = await call<PtouchRelayState>('POST', '/api/ptouch/relay/check')
    expect(status).toBe(200)
    expect(body.check).toMatchObject({ reached: true, model: 'p900w', loaded: expect.stringContaining('8.8') })
    expect(body.check?.words).toBeUndefined()
    // What the printer got: the P900W's 200 nulls, initialise, and the status request.
    expect(printer.got.slice(0, 200).every((b) => b === 0)).toBe(true)
    expect(printer.got.slice(200)).toEqual([0x1b, 0x40, 0x1b, 0x69, 0x53])
  })

  it('says when the relay is up but the printer isn’t there', async () => {
    const gone = await pretendP900w()
    const { call, until, pair, relay } = await setUp()
    const { key } = await pair()
    stops.shift()!() // the printer is switched off
    await relay(key, `127.0.0.1:${gone.port}`)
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
