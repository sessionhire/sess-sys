import { describe, expect, it } from 'vitest'
import { attachmentDetails, attachmentFileTypeOf, attachmentKindLabel, type Attachment } from '../src/attachments.ts'
import { sheetDocuments } from '../src/callsheet.ts'
import { fileTypeOf } from '../src/documents.ts'
import { ARRAYCALC_GOES, NOT_A_RIGGING_PLOT, plotToReplace, replacedPlots } from '../src/rigging-plot.ts'

/** A job's rigging plot (ADR 0342): which files it takes, and which of several crew see. */

const head = (s: string) => new TextEncoder().encode(s)
const onJob = (h: Uint8Array, name?: string) => attachmentFileTypeOf('rigging', h, { owner: 'job', name })
// Not how a real one starts: d&b don't say, and nothing here depends on it.
const MADE_UP = head('made up for a test\u0000\u0001')

const plot = (id: string, at: string, over: Partial<Attachment> = {}): Attachment => ({
  id, owner: 'job', ownerId: 'j', kind: 'rigging', title: 'Rigging plot', link: null, file: { type: 'pdf', bytes: 2048, at }, crew: true, addedAt: at, ...over,
})
const arrayCalc = (id: string, at: string, over: Partial<Attachment> = {}) => plot(id, at, { file: { type: 'dbev', bytes: 2048, at }, ...over })

describe('the files a rigging plot takes', () => {
  it('takes an ArrayCalc file by its name, keeping which of the two it is', () => {
    expect(onJob(MADE_UP, 'Main PA.dbev')).toEqual({ type: 'dbev' })
    expect(onJob(MADE_UP, 'MAIN PA v2.DBPR')).toEqual({ type: 'dbpr' })
    // One written as XML is still one: it's only ever sent on as a download.
    expect(onJob(head('<?xml version="1.0"?><project>'), 'a.dbpr')).toEqual({ type: 'dbpr' })
  })
  it('goes by what a PDF or a photo is, whatever its name says, and refuses a web page or anything else', () => {
    expect(onJob(head('%PDF-1.7 '), 'plot.dbev')).toEqual({ type: 'pdf' })
    expect(onJob(head('<!DOCTYPE html><script>'), 'a.dbev')).toHaveProperty('refused')
    expect(onJob(head('\n <svg onload=x>'), 'a.dbpr')).toHaveProperty('refused')
    expect(onJob(MADE_UP, 'show.xmlp')).toEqual({ refused: NOT_A_RIGGING_PLOT })
    expect(onJob(MADE_UP)).toEqual({ refused: NOT_A_RIGGING_PLOT })
    expect(onJob(new Uint8Array(), 'a.dbev')).toHaveProperty('refused')
  })
  it("takes one nowhere else: not on another kind, a venue, a client or a person, and says where it goes", () => {
    expect(attachmentFileTypeOf('rider', MADE_UP, { owner: 'job', name: 'a.dbev' })).toEqual({ refused: ARRAYCALC_GOES })
    expect(attachmentFileTypeOf('rigging', MADE_UP, { owner: 'venue', name: 'a.dbev' })).toEqual({ refused: ARRAYCALC_GOES })
    expect(fileTypeOf(MADE_UP)).toHaveProperty('refused')
  })
  it('is a kind for a job, called what it is there', () => {
    const d = { id: 'a', owner: 'job', ownerId: 'j', kind: 'rigging', title: 'Rigging plot', link: null }
    expect(attachmentDetails.safeParse(d).success).toBe(true)
    expect(attachmentDetails.safeParse({ ...d, owner: 'client' }).success).toBe(false)
    expect(attachmentKindLabel('rigging', 'job')).toBe('Rigging plot')
    expect(attachmentKindLabel('rigging', 'venue')).toBe('Rigging')
  })
})

describe('the latest rigging plot', () => {
  const ids = (docs: Attachment[]) => sheetDocuments(docs).map((d) => d.id)
  it('is the newest PDF and the newest ArrayCalc file of the same title, with when it was added', () => {
    const docs = [plot('old', '2026-12-28T09:00:00.000Z'), plot('new', '2026-12-30T14:05:00.000Z', { title: ' rigging  PLOT ' }), arrayCalc('ac1', '2026-12-28T09:01:00.000Z'), arrayCalc('ac2', '2026-12-29T10:00:00.000Z', { file: { type: 'dbpr', bytes: 1, at: '2026-12-29T10:00:00.000Z' } })]
    expect(ids(docs).sort()).toEqual(['ac2', 'new'])
    expect(sheetDocuments(docs).find((d) => d.id === 'new')?.added).toBe('added Wed 30 Dec, 14:05')
    expect([...replacedPlots(docs)].map(([id, by]) => [id, by.id]).sort()).toEqual([['ac1', 'ac2'], ['old', 'new']])
  })
  it('goes by the file, so an older one given a new file is the latest', () => {
    expect(ids([plot('a', '2026-12-30T12:00:00.000Z', { addedAt: '2026-12-01T09:00:00.000Z' }), plot('b', '2026-12-29T12:00:00.000Z')])).toEqual(['a'])
  })
  it("never hides another stage's, a venue's, another kind's, or crew's one behind a newer one kept for the office", () => {
    const b = plot('b', '2026-12-30T12:00:00.000Z', { title: 'Rigging plot, B stage' })
    expect(ids([plot('a', '2026-12-29T12:00:00.000Z'), b]).sort()).toEqual(['a', 'b'])
    expect(ids([plot('a', '2026-12-29T12:00:00.000Z'), plot('draft', '2026-12-30T12:00:00.000Z', { crew: false })])).toEqual(['a'])
    expect(ids([1, 2].map((n) => plot(`v${n}`, `2026-12-0${n}T12:00:00.000Z`, { owner: 'venue' })))).toHaveLength(2)
    expect(ids([1, 2].map((n) => plot(`s${n}`, `2026-12-0${n}T12:00:00.000Z`, { kind: 'stage-plot' })))).toHaveLength(2)
  })
  it('is the same on every device when two came at once', () => {
    const two = [plot('a', '2026-12-29T12:00:00.000Z'), plot('b', '2026-12-29T12:00:00.000Z')]
    expect([ids(two), ids(two.reverse())]).toEqual([['b'], ['b']])
  })
  it('is known before a new one is added: the one now there, of the same title and form', () => {
    const docs = [plot('old', '2026-12-28T09:00:00.000Z'), plot('new', '2026-12-30T09:00:00.000Z')]
    expect(plotToReplace(docs, { title: 'rigging plot', arrayCalc: false })?.id).toBe('new')
    expect(plotToReplace(docs, { title: 'Rigging plot', arrayCalc: true })).toBeUndefined()
    expect(plotToReplace(docs, { title: 'B stage', arrayCalc: false })).toBeUndefined()
    expect(plotToReplace([docs[1]!], { id: 'new', title: 'Rigging plot', arrayCalc: false })).toBeUndefined()
  })
})
