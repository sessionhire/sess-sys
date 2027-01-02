import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { cannotReach, dbFromEnv, faultForLog, pgliteDb, postgresDb, reachWatch, RECHECK_MS, startUpWaitMs, waitForDatabase, type Db } from '../src/db.ts'

/**
 * A deploy must never look healthy while quietly keeping its data in
 * memory. These pin down which database each setting gives, that the
 * health check says so, and that a connection failing, idle in the pool or
 * in the middle of a transaction, is heard rather than left to stop the
 * server (audit finding 20).
 */

let opened: Db[] = []
afterEach(async () => {
  for (const db of opened) await db.close()
  opened = []
})

async function open(env: NodeJS.ProcessEnv) {
  const db = await dbFromEnv(env)
  opened.push(db)
  return db
}

describe('choosing the database', () => {
  it('uses memory for local development with nothing set', async () => {
    expect((await open({})).kind).toBe('memory')
  })

  it('uses Postgres when DATABASE_URL is set', async () => {
    // The pool connects lazily, so no server is needed to check the choice.
    expect((await open({ DATABASE_URL: 'postgresql://nobody@127.0.0.1:1/none', NODE_ENV: 'production' })).kind).toBe('postgres')
  })

  it('uses a file database when DATA_DIR is set, even on a host', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sh-db-'))
    try {
      expect((await open({ DATA_DIR: dir, RAILWAY_ENVIRONMENT_NAME: 'production' })).kind).toBe('file')
    } finally {
      for (const db of opened.splice(0)) await db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it.each([{ RAILWAY_ENVIRONMENT_NAME: 'production' }, { RAILWAY_ENVIRONMENT: 'production' }, { NODE_ENV: 'production' }])(
    'refuses to start on a host without a database (%o)',
    async (env) => {
      await expect(dbFromEnv(env)).rejects.toThrow('No database configured')
    }
  )

  it('reports the database in the health check', async () => {
    const app = await buildApp({ db: await open({}) })
    try {
      const health = (await app.inject('/api/health/full')).json()
      expect(health).toMatchObject({ ok: true, db: 'memory', cursor: 0 })
    } finally {
      await app.close()
    }
  })
})

describe('a connection that fails while idle', () => {
  it('is logged and reported, not left to stop the server', () => {
    // Proves: the pool raises the failure as an event, and the event has a listener; without one it would end the process.
    const on = vi.spyOn(pg.Pool.prototype, 'on')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const heard: Error[] = []
      opened.push(postgresDb('postgresql://nobody@127.0.0.1:1/none', (err) => heard.push(err)))
      const handler = on.mock.calls.find(([event]) => event === 'error')?.[1] as ((err: Error) => void) | undefined
      expect(handler).toBeDefined()
      handler!(new Error('terminating connection due to administrator command'))
      expect(heard.map((e) => e.message)).toEqual(['terminating connection due to administrator command'])

      // By default it goes to the log, with the error reporter told too.
      opened.push(postgresDb('postgresql://nobody@127.0.0.1:1/none'))
      const byDefault = on.mock.calls.filter(([event]) => event === 'error').at(-1)?.[1] as (err: Error) => void
      expect(() => byDefault(new Error('connection reset'))).not.toThrow()
      expect(log).toHaveBeenCalledWith(expect.stringContaining('failed while idle'), 'connection reset')
    } finally {
      on.mockRestore()
      log.mockRestore()
    }
  })
})

describe('a connection that fails in the middle of a transaction', () => {
  it('fails that transaction, not the server', async () => {
    // Proves: out of the pool, pg raises the failure as an event too; with nobody listening it would end the process.
    const pretend = await pretendPostgres()
    const db = postgresDb(pretend.url, () => {})
    opened.push(db)
    const uncaught: unknown[] = []
    const heard = (err: unknown) => void uncaught.push(err)
    process.on('uncaughtException', heard)
    try {
      const work = db.transaction(async (tx) => {
        await tx.query('SELECT 1')
        await tx.query('SELECT 2 -- the connection drops here')
      })
      await expect(work).rejects.toThrow('Connection terminated unexpectedly')
      await new Promise((r) => setTimeout(r, 50))
      expect(uncaught).toEqual([])
      // The time limits go with BEGIN, in the same trip (audit finding 7).
      expect(pretend.queries).toEqual([
        'BEGIN; SET LOCAL statement_timeout = 60000; SET LOCAL lock_timeout = 30000; SET LOCAL idle_in_transaction_session_timeout = 60000',
        'SELECT 1',
        'SELECT 2 -- the connection drops here',
      ])
    } finally {
      process.off('uncaughtException', heard)
    }
  })
})

/**
 * Just enough of a Postgres server for pg to connect and run plain
 * statements, each answered as done; one that says "drops" ends the
 * connection mid-statement, as a database restarting would.
 */
async function pretendPostgres() {
  const queries: string[] = []
  const sockets = new Set<Socket>()
  const message = (type: string, body: string | Buffer) => {
    const data = typeof body === 'string' ? Buffer.from(body) : body
    const head = Buffer.alloc(5)
    head.write(type)
    head.writeInt32BE(data.length + 4, 1)
    return Buffer.concat([head, data])
  }
  const server = createServer((socket) => {
    sockets.add(socket)
    let started = false
    let buffered = Buffer.alloc(0)
    socket.on('data', (data) => {
      buffered = Buffer.concat([buffered, data])
      while (buffered.length >= (started ? 5 : 4)) {
        const length = started ? buffered.readInt32BE(1) + 1 : buffered.readInt32BE(0)
        if (buffered.length < length) return
        const [type, body] = started ? [String.fromCharCode(buffered[0]!), buffered.subarray(5, length)] : ['', buffered.subarray(4, length)]
        buffered = buffered.subarray(length)
        if (!started) {
          // pg asks for TLS first (that code), and is told no; then it is signed in at once, and ready.
          if (body.readInt32BE(0) === 80877103) socket.write('N')
          else {
            started = true
            socket.write(Buffer.concat([message('R', Buffer.alloc(4)), message('Z', 'I')]))
          }
        } else if (type === 'Q') {
          const sql = body.toString('utf8', 0, body.length - 1)
          queries.push(sql)
          if (sql.includes('drops')) return void socket.destroy()
          socket.write(Buffer.concat([message('C', `${sql.split(' ')[0]}\0`), message('Z', sql === 'COMMIT' || sql === 'ROLLBACK' ? 'I' : 'T')]))
        }
      }
    })
    socket.on('error', () => {})
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const close = () => {
    for (const s of sockets) s.destroy()
    return new Promise<void>((resolve) => server.close(() => resolve()))
  }
  opened.push({ close } as Db)
  return { url: `postgresql://nobody:x@127.0.0.1:${(server.address() as AddressInfo).port}/none`, queries }
}

describe('a database error in the log', () => {
  it('says which kind, on which table, and where in the code, but not the row it was about', async () => {
    // Proves: Postgres's detail ("Key (email)=(…)") and PGlite's query values never reach the log Railway keeps (audit, P3).
    const db = await pgliteDb()
    opened.push(db)
    await db.exec('CREATE TABLE crew (email text PRIMARY KEY)')
    await db.query('INSERT INTO crew VALUES ($1)', ['aoife.byrne@example.ie'])
    const err = await db.query('INSERT INTO crew VALUES ($1)', ['aoife.byrne@example.ie']).catch((e: unknown) => e)
    expect((err as { detail?: string }).detail).toContain('aoife.byrne@example.ie')
    const logged = faultForLog(err) as Record<string, unknown>
    expect(logged).toMatchObject({ code: '23505', table: 'crew', constraint: 'crew_pkey', message: 'duplicate key value violates unique constraint "crew_pkey"' })
    expect(JSON.stringify(logged)).not.toContain('aoife')
    // Any other error is left as it is.
    const plain = new Error('Nothing to do with the database')
    expect(faultForLog(plain)).toBe(plain)
  })
})

describe('a database that is not answering', () => {
  /** An error as Postgres sends one: its own, with a five-character code. */
  const fromPostgres = (code: string, message = 'said by the database') => Object.assign(new Error(message), { severity: 'ERROR', code })

  it('is told from a database that answered with a fault', () => {
    // Proves: only the database being out of reach counts against it, never a mistake in what was asked.
    expect(cannotReach(new Error('connect ECONNREFUSED 127.0.0.1:5432'))).toBe(true)
    expect(cannotReach(new Error('timeout exceeded when trying to connect'))).toBe(true)
    expect(cannotReach(fromPostgres('08006'))).toBe(true)
    // How Neon refuses once a plan's quota is used up, as on 29 November 2026.
    expect(cannotReach(fromPostgres('53300'))).toBe(true)
    expect(cannotReach(fromPostgres('57P03'))).toBe(true)
    // A row that broke a rule, a statement stopped by its own time limit: the database answered.
    expect(cannotReach(fromPostgres('23505'))).toBe(false)
    expect(cannotReach(fromPostgres('57014'))).toBe(false)
  })

  it('is noted from the queries made anyway, and asked again only while it is failing', async () => {
    // Proves: the uptime check learns the database is down with no query of its own while all is well (audit of 3 December 2026, R7).
    let clock = Date.parse('2026-12-03T09:00:00Z')
    let answers = true
    let asked = 0
    const { reach, seen } = reachWatch(
      async () => {
        asked++
        if (!answers) throw new Error('connect ECONNREFUSED')
      },
      () => clock
    )
    await seen(Promise.resolve('rows'))
    expect(reach.state()).toEqual({})
    expect(await reach.recheck()).toEqual({})
    expect(asked).toBe(0)

    // A fault in what was asked leaves it well; a refused connection does not, and the error still reaches the caller.
    await expect(seen(Promise.reject(fromPostgres('23505')))).rejects.toThrow('said by the database')
    expect(reach.state()).toEqual({})
    answers = false
    await expect(seen(Promise.reject(new Error('connect ECONNREFUSED postgresql://app:hunter2@db.example/none')))).rejects.toThrow('ECONNREFUSED')
    expect(reach.state().failingSince).toBe('2026-12-03T09:00:00.000Z')
    // What it says never carries the password.
    expect(reach.state().problem).not.toContain('hunter2')

    // While failing it asks, once, and not again until RECHECK_MS has passed; "since" stays the first failure.
    clock += 30_000
    await reach.recheck()
    await reach.recheck()
    expect(asked).toBe(1)
    clock += RECHECK_MS
    expect((await reach.recheck()).failingSince).toBe('2026-12-03T09:00:00.000Z')
    expect(asked).toBe(2)

    // The moment anything is answered, it is well again.
    answers = true
    clock += RECHECK_MS
    expect(await reach.recheck()).toEqual({})
    expect(asked).toBe(3)
  })

  it('is seen by the real connection, from a query that could not connect', async () => {
    const db = postgresDb('postgresql://nobody@127.0.0.1:1/none', () => {})
    opened.push(db)
    expect(db.reach?.state()).toEqual({})
    await expect(db.reads.query('select 1')).rejects.toThrow()
    expect(db.reach?.state().failingSince).toBeDefined()
    await expect(db.transaction(async () => {})).rejects.toThrow()
    // PGlite runs inside the server: there is nothing to lose touch with.
    expect((await open({})).reach).toBeUndefined()
  })

  it('is waited for at start-up, however long it takes', async () => {
    // Proves: a copy that starts while the database refuses connections waits and then starts, rather than stopping
    // at the first refusal as on 29 November 2026 (audit of 3 December 2026, R1).
    let refusals = 4
    const waits: number[] = []
    const said: string[] = []
    const first: unknown[] = []
    const tries = await waitForDatabase(
      {
        query: async () => {
          if (refusals-- > 0) throw new Error('connect ECONNREFUSED postgresql://app:hunter2@db.example/none')
          return { rows: [] }
        },
        exec: async () => {},
      },
      { sleep: async (ms) => void waits.push(ms), log: { warn: (m: string) => void said.push(m), info: (m: string) => void said.push(m) }, onFirstFailure: (err) => void first.push(err) }
    )
    expect(tries).toBe(4)
    expect(waits).toEqual([1_000, 2_000, 4_000, 8_000])
    // Reported once, logged each time without the password, and said when it is back.
    expect(first).toHaveLength(1)
    expect(said).toHaveLength(5)
    expect(said.join(' ')).not.toContain('hunter2')
    expect(said.at(-1)).toContain('answering again')
    // The wait stops growing at half a minute.
    expect(startUpWaitMs(5)).toBe(30_000)
    expect(startUpWaitMs(500)).toBe(30_000)
  })

  it('costs nothing when it answers at once', async () => {
    const db = await open({})
    const said: string[] = []
    expect(await waitForDatabase(db, { log: { warn: (m: string) => void said.push(m), info: (m: string) => void said.push(m) } })).toBe(0)
    expect(said).toEqual([])
  })
})
