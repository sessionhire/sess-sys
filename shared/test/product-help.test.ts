import { describe, expect, it } from 'vitest'
import { hasHelp, manualLink, manualWhere, model, pastFixes, stockCommandSchemas } from '../src/index.ts'

const fault = (over: Partial<Parameters<typeof pastFixes>[0][number]>) => ({
  id: 'f1',
  kind: 'damaged',
  modelId: 'm1',
  assetId: 'a1',
  note: 'No output on channel 2',
  repair: 'Reseated the ribbon cable inside',
  outcome: 'fixed',
  closedAt: '2026-11-02T10:00:00.000Z',
  at: '2026-11-01T10:00:00.000Z',
  ...over,
})

describe('help on site (ADR 0248)', () => {
  it('takes a web address for a manual, or none', () => {
    expect(manualLink.parse('')).toBe('')
    expect(manualLink.parse(' https://www.shure.com/sm58.pdf ')).toBe('https://www.shure.com/sm58.pdf')
    expect(manualLink.safeParse('javascript:alert(1)').success).toBe(false)
    expect(manualLink.safeParse('shure.com').success).toBe(false)
    expect(manualLink.safeParse('https://the blue folder').success).toBe(false)
    expect(manualLink.safeParse('https://the%20blue%20folder/').success).toBe(false)
    expect(manualLink.safeParse('https://pubs.shure.com:443/guide/SM58?x=1#top').success).toBe(true)
  })

  it('says where a manual goes without fetching it', () => {
    expect(manualWhere('https://www.shure.com/docs/sm58.PDF')).toBe('a PDF on shure.com')
    expect(manualWhere('https://manuals.d-and-b.com/y10p')).toBe('manuals.d-and-b.com')
    expect(manualWhere('nonsense')).toBe('')
  })

  it("keeps a product made before it without a manual or set-up notes, and changes each on its own", () => {
    const m = model.parse({ id: 'm1', name: 'Shure SM58', department: 'audio', category: 'Microphones', tracking: 'bulk', isCase: false, valueCents: null, notes: '' })
    expect([m.manualLink, m.setupNotes]).toEqual(['', ''])
    expect(stockCommandSchemas['model.update'].parse({ id: 'm1', setupNotes: ' Phantom off first. ' }).setupNotes).toBe('Phantom off first.')
    expect(stockCommandSchemas['model.update'].safeParse({ id: 'm1', manualLink: 'not a link' }).success).toBe(false)
    expect(stockCommandSchemas['model.update'].parse({ id: 'm1', manualLink: '' }).manualLink).toBe('')
  })

  it('shows what fixed a product before, newest first, only where both what was wrong and what was done are written', () => {
    const fixes = pastFixes(
      [
        fault({}),
        fault({ id: 'f2', closedAt: '2026-12-01T10:00:00.000Z', outcome: 'not-faulty', note: 'Dead', repair: 'The fuse in the IEC inlet had gone' }),
        fault({ id: 'f3', repair: '' }),
        fault({ id: 'f4', kind: 'missing', outcome: 'found' }),
        fault({ id: 'f5', outcome: 'written-off' }),
        fault({ id: 'f6', outcome: null, closedAt: null }),
        fault({ id: 'f7', modelId: 'm2' }),
      ],
      'm1'
    )
    expect(fixes.map((f) => f.id)).toEqual(['f2', 'f1'])
    expect(fixes[0]).toMatchObject({ note: 'Dead', repair: 'The fuse in the IEC inlet had gone', assetId: 'a1' })
  })

  it('has help when there is a manual, notes or a past fix', () => {
    expect(hasHelp({ manualLink: '', setupNotes: ' ' }, [])).toBe(false)
    expect(hasHelp({ manualLink: 'https://x.ie/m' }, [])).toBe(true)
    expect(hasHelp({ setupNotes: 'Phantom off' }, [])).toBe(true)
    expect(hasHelp({}, pastFixes([fault({})], 'm1'))).toBe(true)
  })
})
