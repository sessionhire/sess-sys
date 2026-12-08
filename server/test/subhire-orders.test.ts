import {
  agreedCost,
  MemoryStorage,
  SyncClient,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type SubhireOrder,
  type SubhireOrderCost,
  type Transport,
} from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { orderPdf, orderSheetFor } from '../src/subhire/order-pdf.ts'
import { IPHONE, server, staff, WINDOWS } from './people.ts'

/**
 * Orders to suppliers (ADR 0254): one standing order a supplier a job,
 * numbered by the server; prices travel apart, said and seen only by those
 * who see money; an order not sent yet can be taken away, one sent is
 * cancelled; combining products and merging jobs carry orders with them.
 */

const PERSON = { phone: null, skills: [], dayRateCents: null, notes: '' }
const product = (id: string, name: string) => ({
  id,
  name,
  department: 'lighting' as const,
  category: '',
  tracking: 'bulk' as const,
  isCase: false,
  valueCents: null,
  notes: '',
})

async function office() {
  const { app, db } = await server()
  const colly = await staff(app, db, 'Colly Hewson', WINDOWS, 'office-c0ffee')
  const aoife = await staff(app, db, 'Aoife Byrne', IPHONE, 'phone-a1b2c3')
  await colly.send('person.upsert', { id: 'colly', name: 'Colly Hewson', kind: 'staff', email: 'colly@sessionhire.com', ...PERSON })
  await colly.send('person.upsert', { id: 'aoife', name: 'Aoife Byrne', kind: 'staff', email: 'aoife@sessionhire.com', ...PERSON })
  await colly.send('model.create', product('spiider', 'Robe Spiider'))
  await colly.send('model.create', product('hazer', 'MDG ATMe'))
  await colly.send('project.create', {
    id: 'kormac',
    name: 'Kormac',
    clientId: null,
    venueId: null,
    status: 'confirmed',
    notes: '',
    prepDays: 0,
    returnDays: 0,
  })
  return { app, db, colly, aoife }
}

const order = (extra: Record<string, unknown> = {}) => ({
  id: 'po1',
  projectId: 'kormac',
  supplier: '  Murt   Hire ',
  delivery: 'deliver' as const,
  inDay: '2026-12-14',
  backDay: '2026-12-16',
  lines: [
    { modelId: 'spiider', qty: 4, cents: 32000 },
    { modelId: 'hazer', qty: 1 },
  ],
  notes: 'Deliver to the back gate.',
  ...extra,
})

describe('orders to suppliers', () => {
  it('numbers an order as it is made, keeps its prices apart, and refuses a second to the same supplier for the job', async () => {
    const { colly } = await office()
    expect(await colly.send('subhireOrder.create', order())).toMatchObject({ status: 'applied' })
    expect(await colly.record<SubhireOrder>('subhireOrder', 'po1')).toEqual({
      id: 'po1',
      projectId: 'kormac',
      supplier: 'Murt Hire',
      number: 1,
      status: 'draft',
      delivery: 'deliver',
      inDay: '2026-12-14',
      backDay: '2026-12-16',
      lines: [
        { modelId: 'spiider', qty: 4 },
        { modelId: 'hazer', qty: 1 },
      ],
      supplierRef: '',
      notes: 'Deliver to the back gate.',
      got: [],
    })
    expect(await colly.record<SubhireOrderCost>('subhireOrderCost', 'po1')).toEqual({
      id: 'po1',
      lines: [
        { modelId: 'spiider', cents: 32000 },
        { modelId: 'hazer', cents: null },
      ],
    })
    expect(await colly.send('subhireOrder.create', order({ id: 'po2', supplier: 'murt hire' }))).toMatchObject({
      status: 'rejected',
      reason: { message: 'This job already has PO 0001 to Murt Hire. Change that one instead.' },
    })
    expect(await colly.send('subhireOrder.create', order({ id: 'po3', supplier: 'Lightco', inDay: '2026-12-20' }))).toMatchObject({
      status: 'rejected',
      reason: { message: 'The kit goes back on or after the day it comes in.' },
    })
    expect(await colly.send('subhireOrder.create', order({ id: 'po4', supplier: 'Lightco', lines: [{ modelId: 'gone', qty: 1 }] }))).toMatchObject({
      status: 'rejected',
      reason: { message: "Something on the order isn't one of our products any more." },
    })
    expect(await colly.send('subhireOrder.create', order({ id: 'po5', supplier: 'Lightco' }))).toMatchObject({ status: 'applied' })
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po5')).number).toBe(2)
  })

  it('moves an order on, keeps prices when lines change, and cancels rather than takes away one that has gone', async () => {
    const { colly } = await office()
    await colly.send('subhireOrder.create', order())
    // A new line, the Spiiders' price left out: it keeps what it was.
    expect(
      await colly.send('subhireOrder.update', {
        id: 'po1',
        lines: [
          { modelId: 'spiider', qty: 6 },
          { modelId: 'hazer', qty: 2, cents: 9000 },
        ],
      }),
    ).toMatchObject({ status: 'applied' })
    expect((await colly.record<SubhireOrderCost>('subhireOrderCost', 'po1')).lines).toEqual([
      { modelId: 'spiider', cents: 32000 },
      { modelId: 'hazer', cents: 9000 },
    ])
    expect(await colly.send('subhireOrder.update', { id: 'po1', backDay: '2026-12-10' })).toMatchObject({
      status: 'rejected',
      reason: { message: 'The kit goes back on or after the day it comes in.' },
    })
    await colly.send('subhireOrder.update', { id: 'po1', status: 'ordered' })
    await colly.send('subhireOrder.update', { id: 'po1', status: 'confirmed', supplierRef: ' MH-2291 ' })
    expect(await colly.record<SubhireOrder>('subhireOrder', 'po1')).toMatchObject({ status: 'confirmed', supplierRef: 'MH-2291' })
    expect(await colly.send('subhireOrder.remove', { id: 'po1' })).toMatchObject({
      status: 'rejected',
      reason: { message: 'PO 0001 has gone to Murt Hire, so cancel it instead.' },
    })
    await colly.send('subhireOrder.update', { id: 'po1', status: 'cancelled' })
    expect(await colly.send('subhireOrder.update', { id: 'po1', notes: 'again' })).toMatchObject({
      status: 'rejected',
      reason: { message: 'PO 0001 was cancelled. Make a new order instead.' },
    })
    // With that one cancelled a new one can be made, and its number is the next, not the cancelled one's.
    await colly.send('subhireOrder.create', order({ id: 'po2' }))
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po2')).number).toBe(2)
    expect(await colly.send('subhireOrder.remove', { id: 'po2' })).toMatchObject({ status: 'applied' })
    await colly.send('subhireOrder.create', order({ id: 'po3' }))
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po3')).number).toBe(3)

    const said = (await colly.history()).entries.filter((e) => e.command.startsWith('subhireOrder.') && e.outcome === 'done').map((e) => e.what)
    expect(said).toEqual([
      'Made an order to Murt Hire for Kormac',
      'Took away an order not sent yet',
      'Made an order to Murt Hire for Kormac',
      'Cancelled PO 0001 to Murt Hire',
      'Marked PO 0001 to Murt Hire as confirmed, their reference MH-2291',
      'Marked PO 0001 to Murt Hire as ordered',
      'Changed PO 0001 to Murt Hire',
      'Made an order to Murt Hire for Kormac',
    ])
  })

  it('lets a head make and change orders without prices, and sends them none', async () => {
    const { app, colly, aoife } = await office()
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('person.role', { id: 'aoife', role: 'head' })
    await colly.send('subhireOrder.create', order())
    expect(await aoife.send('subhireOrder.create', order({ id: 'po2', supplier: 'Lightco' }))).toMatchObject({
      status: 'rejected',
      reason: { code: 'forbidden', message: "Only those who see money can say what we're paying for sub-hire." },
    })
    const { cents: _, ...noPrice } = order().lines[0]!
    expect(await aoife.send('subhireOrder.create', order({ id: 'po2', supplier: 'Lightco', lines: [noPrice] }))).toMatchObject({ status: 'applied' })
    // Her change to the lines keeps what Colly agreed.
    expect(await aoife.send('subhireOrder.update', { id: 'po1', lines: [{ modelId: 'spiider', qty: 5 }] })).toMatchObject({ status: 'applied' })
    expect((await colly.record<SubhireOrderCost>('subhireOrderCost', 'po1')).lines).toEqual([{ modelId: 'spiider', cents: 32000 }])
    const hers = (await app.inject({ url: '/api/sync/pull?after=0', cookies: aoife.cookies })).json().changes as { entity: string }[]
    expect(hers.some((c) => c.entity === 'subhireOrder')).toBe(true)
    expect(hers.some((c) => c.entity === 'subhireOrderCost')).toBe(false)
  })

  it('books their kit in, out and back with the job, and back to them with what was short or damaged', async () => {
    const { colly, aoife } = await office()
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('person.role', { id: 'aoife', role: 'crew' })
    await colly.send('subhireOrder.create', order())
    await colly.send('subhireOrder.update', { id: 'po1', status: 'confirmed' })
    const count = (stage: 'in' | 'out' | 'back' | 'returned', lines: { modelId: string; qty: number; damaged?: number; note?: string }[]) =>
      colly.send('subhireOrder.count', { id: 'po1', stage, lines })
    // Crew without the warehouse can't count it.
    expect(await aoife.send('subhireOrder.count', { id: 'po1', stage: 'in', lines: [{ modelId: 'spiider', qty: 4 }] })).toMatchObject({
      status: 'rejected',
      reason: { code: 'forbidden' },
    })
    expect(await count('out', [{ modelId: 'spiider', qty: 1 }])).toMatchObject({
      status: 'rejected',
      reason: { message: "Robe Spiider hasn't come in from them yet. Book it in first." },
    })
    // Three of four Spiiders came in, and the hazer.
    expect(
      await count('in', [
        { modelId: 'spiider', qty: 3 },
        { modelId: 'hazer', qty: 1 },
      ]),
    ).toMatchObject({ status: 'applied' })
    expect(await count('out', [{ modelId: 'spiider', qty: 4 }])).toMatchObject({
      status: 'rejected',
      reason: { message: 'Only 3 × Robe Spiider came in from them.' },
    })
    expect(
      await count('out', [
        { modelId: 'spiider', qty: 3 },
        { modelId: 'hazer', qty: 1 },
      ]),
    ).toMatchObject({ status: 'applied' })
    // Saying it again changes nothing: counts are all told.
    expect(await count('out', [{ modelId: 'spiider', qty: 3 }])).toMatchObject({ status: 'applied' })
    expect(await count('in', [{ modelId: 'spiider', qty: 2 }])).toMatchObject({
      status: 'rejected',
      reason: { message: '3 × Robe Spiider went out with the job, so at least 3 came in.' },
    })
    expect(
      await count('back', [
        { modelId: 'spiider', qty: 3 },
        { modelId: 'hazer', qty: 1 },
      ]),
    ).toMatchObject({ status: 'applied' })
    // Can't be cancelled or taken away with their kit still here.
    expect(await colly.send('subhireOrder.update', { id: 'po1', status: 'cancelled' })).toMatchObject({
      status: 'rejected',
      reason: { message: "4 of Murt Hire's kit on PO 0001 hasn't gone back to them yet. Send it back before cancelling." },
    })
    expect(await count('returned', [{ modelId: 'spiider', qty: 3, damaged: 4 }])).toMatchObject({
      status: 'rejected',
      reason: { message: 'Only 3 × Robe Spiider are going back, so no more than 3 are damaged.' },
    })
    expect(
      await count('returned', [
        { modelId: 'spiider', qty: 3, damaged: 1, note: ' Cracked lens on one ' },
        { modelId: 'hazer', qty: 1 },
      ]),
    ).toMatchObject({ status: 'applied' })
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po1')).got).toEqual([
      { modelId: 'spiider', in: 3, out: 3, back: 3, returned: 3, damaged: 1, note: 'Cracked lens on one' },
      { modelId: 'hazer', in: 1, out: 1, back: 1, returned: 1, damaged: 0, note: '' },
    ])
    // Changing the order's lines leaves what was counted.
    await colly.send('subhireOrder.update', { id: 'po1', lines: [{ modelId: 'spiider', qty: 4 }] })
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po1')).got).toHaveLength(2)
    const said = (await colly.history()).entries.filter((e) => e.command === 'subhireOrder.count' && e.outcome === 'done').map((e) => e.what)
    expect(said).toEqual([
      'Sent the kit on PO 0001 from Murt Hire back to them',
      'Counted back the kit on PO 0001 from Murt Hire from the job',
      'Counted out the kit on PO 0001 from Murt Hire with the job',
      'Counted out the kit on PO 0001 from Murt Hire with the job',
      'Booked in the kit on PO 0001 from Murt Hire',
    ])
  })

  it('goes with the job kept when jobs are merged, and with the product kept when products are combined', async () => {
    const { colly } = await office()
    await colly.send('project.create', {
      id: 'kormac-lx',
      name: 'Kormac LX',
      clientId: null,
      venueId: null,
      status: 'confirmed',
      notes: '',
      prepDays: 0,
      returnDays: 0,
    })
    await colly.send('model.create', product('spiider-2', 'Spiider'))
    await colly.send(
      'subhireOrder.create',
      order({
        projectId: 'kormac-lx',
        lines: [
          { modelId: 'spiider', qty: 4, cents: 32000 },
          { modelId: 'spiider-2', qty: 2, cents: 16000 },
        ],
      }),
    )
    expect(await colly.send('model.merge', { id: 'spiider', from: ['spiider-2'] })).toMatchObject({ status: 'applied' })
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po1')).lines).toEqual([{ modelId: 'spiider', qty: 6 }])
    expect((await colly.record<SubhireOrderCost>('subhireOrderCost', 'po1')).lines).toEqual([{ modelId: 'spiider', cents: 48000 }])
    expect(await colly.send('project.merge', { id: 'kormac', from: ['kormac-lx'], name: 'Kormac' })).toMatchObject({ status: 'applied' })
    expect((await colly.record<SubhireOrder>('subhireOrder', 'po1')).projectId).toBe('kormac')
  })

  it('prints as a PDF on the letterhead, with prices only for whoever sees money', async () => {
    const { app, db, colly, aoife } = await office()
    await colly.send('supplier.upsert', {
      id: 'murt',
      name: 'Murt Hire',
      contacts: [{ name: 'Ciarán Murphy', role: 'Hire desk', email: 'hire@murt.example', phone: null }],
      address: 'Unit 4\nDublin 12',
      website: '',
      hires: '',
      notes: '',
    })
    await colly.send('subhireOrder.create', order())
    const sheet = (await orderSheetFor(db.reads, 'po1', true, '2026-12-08'))!
    expect(sheet.supplier?.contacts[0]?.name).toBe('Ciarán Murphy')
    expect(sheet.lines).toEqual([
      { what: 'Robe Spiider', code: expect.any(String), qty: 4, cents: 32000 },
      { what: 'MDG ATMe', code: expect.any(String), qty: 1, cents: null },
    ])
    expect((await orderPdf(sheet)).subarray(0, 5).toString()).toBe('%PDF-')
    const many = { ...sheet, lines: Array.from({ length: 80 }, (_, i) => ({ what: `Item ${i}`, code: '', qty: 1, cents: 100 })) }
    expect((await orderPdf(many)).subarray(0, 5).toString()).toBe('%PDF-')

    const res = await app.inject({ method: 'GET', url: '/api/subhire/po1/order.pdf?download=1', cookies: colly.cookies })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toContain('attachment; filename="PO 0001 Murt Hire.pdf"')
    expect((await app.inject({ method: 'GET', url: '/api/subhire/nope/order.pdf', cookies: colly.cookies })).statusCode).toBe(404)
    // A head gets the order without the prices.
    await colly.send('person.role', { id: 'colly', role: 'director' })
    await colly.send('person.role', { id: 'aoife', role: 'head' })
    expect((await app.inject({ method: 'GET', url: '/api/subhire/po1/order.pdf', cookies: aoife.cookies })).statusCode).toBe(200)
    expect((await orderSheetFor(db.reads, 'po1', false, '2026-12-08'))!.priced).toBe(false)
  })

  it('makes a sub-hire over several shows with no job, which needs both its days and goes out with each job, not on the order', async () => {
    // ADR 0258: kit hired in for a stretch, used on whatever jobs fall in it.
    const { db, colly } = await office()
    const long = (extra: Record<string, unknown> = {}) => order({ id: 'long1', projectId: null, inDay: '2026-12-10', backDay: '2027-01-20', ...extra })
    expect(await colly.send('subhireOrder.create', long({ backDay: null }))).toMatchObject({
      status: 'rejected',
      reason: { message: 'A sub-hire for several shows needs the day it comes in and the day it goes back.' },
    })
    expect(await colly.send('subhireOrder.create', long())).toMatchObject({ status: 'applied' })
    // Two to the same supplier is fine: neither is for one job.
    expect(await colly.send('subhireOrder.create', long({ id: 'long2' }))).toMatchObject({ status: 'applied' })
    expect(await colly.record<SubhireOrder>('subhireOrder', 'long1')).toMatchObject({
      projectId: null,
      supplier: 'Murt Hire',
      number: 1,
      inDay: '2026-12-10',
      backDay: '2027-01-20',
    })
    // Its days can move, not go.
    expect(await colly.send('subhireOrder.update', { id: 'long1', backDay: null })).toMatchObject({
      status: 'rejected',
      reason: { message: 'A sub-hire for several shows needs the day it comes in and the day it goes back.' },
    })
    expect(await colly.send('subhireOrder.update', { id: 'long1', backDay: '2027-01-27', status: 'confirmed' })).toMatchObject({ status: 'applied' })
    expect(await colly.send('subhireOrder.count', { id: 'long1', stage: 'in', lines: [{ modelId: 'spiider', qty: 4 }] })).toMatchObject({ status: 'applied' })
    expect(await colly.send('subhireOrder.count', { id: 'long1', stage: 'out', lines: [{ modelId: 'spiider', qty: 2 }] })).toMatchObject({
      status: 'rejected',
      reason: { message: "The kit on PO 0001 goes out and comes back with each job's own kit, on its pick list." },
    })
    expect(await colly.send('subhireOrder.count', { id: 'long1', stage: 'returned', lines: [{ modelId: 'spiider', qty: 4 }] })).toMatchObject({
      status: 'applied',
    })
    // Printed with its own number as our reference.
    expect((await orderSheetFor(db.reads, 'long1', true, '2026-12-08'))!.jobName).toBe('PO 0001')
  })

  it('shows a job what it hires from each supplier against the order, what differs, and the cost a quote line takes from it', async () => {
    const { app, colly } = await office()
    await colly.send('phase.add', { id: 'show', projectId: 'kormac', name: 'Show', start: '2026-12-15', end: '2026-12-15', venueId: null, notes: '' })
    await colly.send('kit.add', { id: 'k1', projectId: 'kormac', phaseId: null, modelId: 'spiider', qty: 8, subhireQty: 6, supplier: 'murt hire', notes: '' })
    await colly.send('kit.add', { id: 'k2', projectId: 'kormac', phaseId: null, modelId: 'hazer', qty: 1, subhireQty: 1, supplier: '', notes: '' })
    const transport: Transport = {
      push: async (req: PushRequest): Promise<PushResponse> =>
        (await app.inject({ method: 'POST', url: '/api/sync/push', payload: req, cookies: colly.cookies })).json(),
      pull: async (after: number): Promise<PullResponse> =>
        (await app.inject({ method: 'GET', url: `/api/sync/pull?after=${after}`, cookies: colly.cookies })).json(),
    }
    const device = await new SyncClient({ storage: new MemoryStorage(), transport, now: () => new Date('2026-12-08T09:00:00Z') }).open()
    await device.sync()
    let job = device.view().subhire.job('kormac')
    expect(job.unnamed.map((l) => l.id)).toEqual(['k2'])
    expect(job.suppliers.map((s) => [s.name, s.wanted.map((w) => w.qty), s.order, s.span])).toEqual([
      ['murt hire', [6], undefined, { start: '2026-12-15', end: '2026-12-15' }],
    ])

    // Made on the device with no signal: shown at once, waiting for its number.
    await device.mutate('subhireOrder.create', order({ lines: [{ modelId: 'spiider', qty: 4, cents: 32000 }] }))
    job = device.view().subhire.job('kormac')
    expect(job.suppliers[0]!.order).toMatchObject({ number: null, pending: true, totalCents: 32000 })
    await device.sync()
    job = device.view().subhire.job('kormac')
    expect(job.suppliers[0]!.order).toMatchObject({ number: 1, pending: false, supplier: 'Murt Hire' })
    expect(job.suppliers[0]!.differs.map((d) => [d.modelId, d.kit, d.ordered])).toEqual([['spiider', 6, 4]])
    // A quote line hiring in 2 of the 4 costs half what was agreed.
    expect(agreedCost(job, 'Murt Hire', 'spiider', 2)?.cents).toBe(16000)
    expect(agreedCost(job, 'Lightco', 'spiider', 2)).toBeUndefined()
  })
})
