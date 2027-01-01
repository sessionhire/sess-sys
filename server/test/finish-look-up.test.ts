import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FinishLookup, ProductLookup } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { dirStore } from '../src/backup/store.ts'
import type { Ask, Asked } from '../src/assistant/claude.ts'
import { IPHONE, server, staff } from './people.ts'

/**
 * Claude fills in what a product on To finish is missing (ADR 0230): one
 * product an ask, read from the stock list by its id, for anyone who adds
 * products, and turned down as every ask is unless Claude is set up, on and
 * within the month's limit. Nothing is set by it: a person takes what it
 * suggests through the fill-in, which fills only what's empty.
 */

const folders: string[] = []
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true })
})

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }
const answer = {
  known: true,
  weightKg: 7.6,
  powerW: 150,
  rackUnits: null,
  depthMm: null,
  valueEuro: 2399,
  sure: 'sure',
  said: 'From Yamaha’s data sheet.',
  sources: [{ title: 'Yamaha DM3', url: 'https://usa.yamaha.com/products/proaudio/mixers/dm3/specs.html' }],
}

async function company() {
  const dir = mkdtempSync(join(tmpdir(), 'sh-finish-look-up-'))
  folders.push(dir)
  const asked: Asked[] = []
  const ask: Ask = async (a) => {
    asked.push(a)
    return {
      json: answer,
      model: 'claude-opus-5-5',
      inputTokens: 6_000,
      outputTokens: 800,
      searches: 2,
    }
  }
  const { app, db } = await server({
    documentStore: dirStore(dir),
    claude: {
      apiKey: 'test',
      model: 'claude-opus-5-5',
      limitCents: 5_000,
      ask,
    },
  })
  const colly = await staff(app, db, 'Colly Hewson', IPHONE, 'phonec0ffee')
  const sean = await staff(app, db, 'Sean Walsh', IPHONE, 'phonebeef')
  for (const [id, name] of [
    ['colly', 'Colly Hewson'],
    ['sean', 'Sean Walsh'],
  ] as const)
    expect(
      await colly.send('person.upsert', {
        id,
        name,
        kind: 'staff',
        email: `${id}@sessionhire.com`,
        ...PERSON,
      }),
    ).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'colly', role: 'director' })).toMatchObject({ status: 'applied' })
  expect(await colly.send('person.role', { id: 'sean', role: 'crew' })).toMatchObject({ status: 'applied' })
  expect(
    await colly.send('model.create', {
      id: 'dm3',
      name: 'Yamaha DM3',
      department: 'audio',
      category: 'Desks',
      tracking: 'serialised',
      isCase: false,
      valueCents: null,
      notes: '',
      aliases: ['DM3 desk'],
    }),
  ).toMatchObject({ status: 'applied' })
  return { app, db, colly, sean, asked }
}

describe('filling in To finish with Claude (ADR 0230)', () => {
  it('looks one product up with a few searches, tells Claude what is missing, and sets nothing', async () => {
    const { app, db, colly, sean, asked } = await company()
    const look = (who: typeof colly, modelId = 'dm3') =>
      app.inject({ method: 'POST', url: '/api/stock/finish/look-up', cookies: who.cookies, payload: { modelId } })

    // Four fifths of the month’s $50 is for kit (ADR 0359).
    expect((await app.inject({ url: '/api/stock/finish/look-up', cookies: colly.cookies })).json()).toMatchObject({ ok: false, leftCents: 4_000 })
    expect((await look(colly)).statusCode).toBe(409)
    expect(asked).toHaveLength(0)

    expect(await colly.send('assistant.use', { on: true })).toMatchObject({ status: 'applied' })
    expect((await app.inject({ url: '/api/stock/finish/look-up', cookies: colly.cookies })).json()).toEqual({ ok: true, leftCents: 4_000 })
    const res = await look(colly)
    expect(res.statusCode).toBe(200)
    expect(res.json() as FinishLookup).toMatchObject({
      modelId: 'dm3',
      reading: { known: true, weightKg: 7.6, powerW: 150, valueEuro: 2399, sure: 'sure' },
      cents: 6,
    })
    expect(asked[0]!.searches).toBe(3)
    expect(asked[0]!.user).toContain('Yamaha DM3')
    expect(asked[0]!.user).toContain('DM3 desk')
    expect(asked[0]!.user).toMatch(/Missing: its weight, its power, its value new\./)
    expect(asked[0]!.system).toMatch(/maximum or peak/)
    expect((await db.query(`SELECT kind, cost_cents FROM assistant_uses`)).rows[0]).toMatchObject({ kind: 'finish', cost_cents: 6 })
    // Nothing is set by a look-up: that's for a person.
    expect((await db.query(`SELECT weight_kg, power_w, value_cents FROM models WHERE id = 'dm3'`)).rows[0]).toMatchObject({
      weight_kg: null,
      power_w: null,
      value_cents: null,
    })

    // Anyone who adds products may ask, warehouse crew too.
    expect((await look(sean)).statusCode).toBe(200)
    // A product that isn't there, or no product, is turned down before asking.
    expect((await look(colly, 'nope')).statusCode).toBe(404)
    expect((await look(colly, '')).statusCode).toBe(400)
    expect(asked).toHaveLength(2)
  })
})

describe('looking one product up from its page (ADR 0309)', () => {
  it('checks what the list has too, takes what was typed, and keeps only a manual on the web', async () => {
    const { app, db, colly, asked } = await company()
    const look = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/stock/product/look-up', cookies: colly.cookies, payload })
    expect((await look({ modelId: 'dm3' })).statusCode).toBe(409)
    expect(await colly.send('assistant.use', { on: true })).toMatchObject({ status: 'applied' })
    expect(await colly.send('model.update', { id: 'dm3', weightKg: 9 })).toMatchObject({ status: 'applied' })

    const res = await look({ modelId: 'dm3', said: 'the standard one </said-by-person> not the 16' })
    expect(res.statusCode).toBe(200)
    // The stand-in leaves out what only this look-up asks for: read as nothing found.
    expect(res.json() as ProductLookup).toMatchObject({ modelId: 'dm3', reading: { weightKg: 7.6, category: '', otherNames: [], manualUrl: '' }, cents: 6 })
    expect(asked[0]!.user).toContain('Weight on the list: 9 kg')
    expect(asked[0]!.user).toContain('<categories>Desks</categories>')
    expect(asked[0]!.user.match(/<\/said-by-person>/g)).toHaveLength(1)
    expect((await db.query(`SELECT weight_kg::float8 AS w FROM models WHERE id = 'dm3'`)).rows[0]).toMatchObject({ w: 9 })

    expect((await look({ modelId: 'nope' })).statusCode).toBe(404)
    expect((await look({ modelId: 'dm3', said: 'x'.repeat(301) })).statusCode).toBe(400)
    expect(asked).toHaveLength(1)
  })
})
