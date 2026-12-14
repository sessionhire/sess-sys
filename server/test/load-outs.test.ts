import { addDays, newId, type CommandInput, type CommandName, type Fault, type LoadOut, type Mutation } from '@sh/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { scratchDb } from './scratch-db.ts'

/**
 * A job's load-out check from the crew chief's own link (ADR 0302): the job's kit a product a line, every line
 * answered by a person, what isn't on the van reported missing against the job, and the check kept once with their
 * name. For whoever ran the day; where nobody is named, anyone booked on the job.
 */

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Dublin' })
const m = <N extends CommandName>(name: N, args: CommandInput<N>): Mutation => ({ id: newId(), name, args, createdAt: new Date().toISOString() }) as Mutation

async function show({
  start = addDays(today, -1),
  end = today,
  contact = 'aoife' as string | null,
}: { start?: string; end?: string; contact?: string | null } = {}) {
  const db = await scratchDb()
  const app = await buildApp({ db })
  cleanup.push(async () => {
    await app.close()
    await db.close()
  })
  const send = async (...mutations: Mutation[]) => {
    const res = await app.inject({ method: 'POST', url: '/api/sync/push', payload: { clientId: 'office', mutations } })
    for (const r of res.json().results) expect(r.status === 'applied' ? 'applied' : JSON.stringify(r)).toBe('applied')
  }
  const person = (id: string, name: string) =>
    m('person.upsert', { id, name, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: 30000, notes: '' })
  const product = (id: string, name: string) =>
    m('model.create', { id, name, department: 'audio', category: '', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })
  const kit = (modelId: string, qty: number) =>
    m('kit.add', { id: newId(), projectId: 'harbour', phaseId: null, modelId, qty, subhireQty: 0, supplier: '', notes: '' })
  await send(
    m('project.create', { id: 'harbour', name: 'Harbour Lights', clientId: null, venueId: null, status: 'confirmed', kind: 'gig', notes: '' }),
    m('phase.add', { id: 'harbour-show', projectId: 'harbour', name: 'Show', start, end, venueId: null, notes: '' }),
    person('aoife', 'Aoife Brennan'),
    person('dara', 'Dara Quinn'),
    ...(contact ? [m('phase.update', { id: 'harbour-show', contactId: contact })] : []),
    m('call.create', {
      id: 'crew',
      projectId: 'harbour',
      phaseId: 'harbour-show',
      project: 'Harbour Lights',
      phase: 'Show',
      venue: '',
      role: 'Stage hand',
      start,
      end,
      callTime: '08:00',
      needed: 2,
      dayRateCents: 30000,
      details: '',
      replyBy: null,
    }),
    m('offer.send', { id: 'dara-crew', callId: 'crew', personId: 'dara', override: false }),
    m('offer.respond', { id: 'dara-crew', answer: 'accept', days: null, note: '' }),
    m('offer.confirm', { id: 'dara-crew' }),
    product('sm58', 'Shure SM58'),
    product('xlr', 'XLR 10 m'),
    product('di', 'DI box'),
    kit('sm58', 4),
    kit('xlr', 12),
    kit('di', 1),
  )
  const token = async (id: string) => (await db.query<{ link_token: string }>('SELECT link_token FROM people WHERE id = $1', [id])).rows[0]!.link_token
  const page = async (url: string) => {
    const res = await app.inject({ url })
    return { status: res.statusCode, html: res.body.replace(/&#39;/g, "'"), to: res.headers.location as string | undefined }
  }
  const post = async (url: string, form: [string, string][]) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams(form).toString(),
    })
    return { status: res.statusCode, html: res.body.replace(/&#39;/g, "'"), to: res.headers.location as string | undefined }
  }
  const kept = async () => {
    const res = await app.inject({ url: '/api/sync/pull?after=0' })
    const checks: LoadOut[] = []
    const faults: Fault[] = []
    for (const c of res.json().changes) {
      if (c.entity === 'loadOut' && c.data) checks.push(c.data)
      if (c.entity === 'fault' && c.data) faults.push(c.data)
    }
    return { checks, faults }
  }
  return { send, token, page, post, kept }
}

const out = (modelId: string, qty: number, direction: 'out' | 'in' = 'out') =>
  m('move.record', { id: newId(), projectId: 'harbour', direction, assetId: null, modelId, qty, at: new Date().toISOString() })

describe("a job's load-out check from a link", () => {
  it('is offered to whoever ran the day, and keeps a check with every line on the van', async () => {
    const { token, page, post, kept } = await show()
    const aoife = await token('aoife')
    const home = await page(`/f/${aoife}`)
    expect(home.html).toContain('Check the van at the load-out of Harbour Lights')
    const list = await page(`/f/${aoife}/loadout/harbour`)
    expect(list.html).toContain('17 pieces on our list')
    expect(list.html).toContain('<b>12 ×</b> XLR 10 m')
    // Nothing is ticked for them.
    expect(list.html).not.toMatch(/name="on" value="[^"]+" checked/)
    const done = await post(`/f/${aoife}/loadout/harbour`, [
      ['on', 'sm58'],
      ['on', 'xlr'],
      ['on', 'di'],
    ])
    expect(done.status).toBe(303)
    expect(done.to).toContain('m=loadout-all')
    const { checks, faults } = await kept()
    expect(checks).toEqual([expect.objectContaining({ id: 'harbour.loadout', jobId: 'harbour', by: 'aoife', pieces: 17, short: [] })])
    expect(faults).toEqual([])
    const after = await page(`/f/${aoife}/loadout/harbour`)
    expect(after.html).toContain('All 17 pieces on the van')
    expect(after.html).toContain('Checked by you')
    expect((await page(`/f/${aoife}`)).html).toContain('Checked · All 17 pieces on the van')
  })

  it("asks again while a line isn't answered, with what was answered kept", async () => {
    const { token, post, kept } = await show()
    const aoife = await token('aoife')
    const part = await post(`/f/${aoife}/loadout/harbour`, [
      ['on', 'sm58'],
      ['gone.xlr', '2'],
    ])
    expect(part.status).toBe(422)
    expect(part.html).toContain("1 line isn't answered yet")
    expect(part.html).toContain('value="sm58" checked')
    expect(part.html).toContain('name="gone.xlr" min="0" max="12" inputmode="numeric" placeholder="0" value="2"')
    expect((await kept()).checks).toEqual([])
    const over = await post(`/f/${aoife}/loadout/harbour`, [
      ['on', 'sm58'],
      ['on', 'xlr'],
      ['gone.di', '3'],
    ])
    expect(over.status).toBe(422)
    expect(over.html).toContain("Only 1 × DI box is with the job, so 3 can't be missing.")
  })

  it("reports what isn't on the van as missing from the job, and is made once", async () => {
    const { token, page, post, kept } = await show()
    const aoife = await token('aoife')
    const done = await post(`/f/${aoife}/loadout/harbour`, [
      ['on', 'sm58'],
      ['gone.xlr', '2'],
      ['gone.di', '1'],
    ])
    expect(done.to).toContain('m=loadout-short')
    const { checks, faults } = await kept()
    expect(checks).toEqual([
      expect.objectContaining({
        by: 'aoife',
        pieces: 17,
        short: [
          { modelId: 'di', qty: 1 },
          { modelId: 'xlr', qty: 2 },
        ],
      }),
    ])
    expect(
      faults
        .map((f) => ({ kind: f.kind, modelId: f.modelId, qty: f.qty, projectId: f.projectId, note: f.note }))
        .sort((a, b) => a.modelId.localeCompare(b.modelId)),
    ).toEqual([
      { kind: 'missing', modelId: 'di', qty: 1, projectId: 'harbour', note: 'Not on the van at the load-out of Harbour Lights, Aoife Brennan said.' },
      { kind: 'missing', modelId: 'xlr', qty: 2, projectId: 'harbour', note: 'Not on the van at the load-out of Harbour Lights, Aoife Brennan said.' },
    ])
    const after = await page(`/f/${aoife}/loadout/harbour`)
    expect(after.html).toContain('3 of 17 pieces not on the van')
    expect(after.html).toContain('<li>2 × XLR 10 m</li>')
    // A second post changes nothing: the page says what was said.
    const again = await post(`/f/${aoife}/loadout/harbour`, [
      ['on', 'sm58'],
      ['on', 'xlr'],
      ['on', 'di'],
    ])
    expect(again.status).toBe(303)
    expect(again.to).toBe(`/f/${aoife}/loadout/harbour`)
    expect((await kept()).faults).toHaveLength(2)
  })

  it('lists what was counted onto the van where the pick list was used, and leaves off what stayed behind', async () => {
    const { send, token, page } = await show()
    // 3 of the 4 mics counted out and one of them back already; the cables counted in full; the van closed without the DI box.
    await send(out('sm58', 3), out('sm58', 1, 'in'), out('xlr', 12), m('jobStep.set', { projectId: 'harbour', step: 'prep', done: true, by: null }))
    const list = await page(`/f/${await token('aoife')}/loadout/harbour`)
    expect(list.html).toContain('14 pieces on our list')
    expect(list.html).toContain('<b>2 ×</b> Shure SM58')
    expect(list.html).not.toContain('DI box')
  })

  it('is for whoever ran the day; with nobody named, for anyone booked on the job', async () => {
    const named = await show()
    const dara = await named.token('dara')
    expect((await named.page(`/f/${dara}`)).html).not.toContain('Load-out')
    expect((await named.page(`/f/${dara}/loadout/harbour`)).to).toContain('m=loadout-gone')
    expect(
      (
        await named.post(`/f/${dara}/loadout/harbour`, [
          ['on', 'sm58'],
          ['on', 'xlr'],
          ['on', 'di'],
        ])
      ).to,
    ).toContain('m=loadout-gone')
    expect((await named.kept()).checks).toEqual([])

    const nobody = await show({ contact: null })
    expect((await nobody.page(`/f/${await nobody.token('dara')}`)).html).toContain('Check the van at the load-out of Harbour Lights')
    expect((await nobody.page(`/f/${await nobody.token('aoife')}`)).html).not.toContain('Load-out')
  })

  it("isn't offered before the job starts, or long after it", async () => {
    const early = await show({ start: addDays(today, 1), end: addDays(today, 2) })
    expect((await early.page(`/f/${await early.token('aoife')}`)).html).not.toContain('Load-out')
    const late = await show({ start: addDays(today, -9), end: addDays(today, -4) })
    expect((await late.page(`/f/${await late.token('aoife')}`)).html).not.toContain('Load-out')
    const just = await show({ start: addDays(today, -9), end: addDays(today, -3) })
    expect((await just.page(`/f/${await just.token('aoife')}`)).html).toContain('Load-out')
  })
})
