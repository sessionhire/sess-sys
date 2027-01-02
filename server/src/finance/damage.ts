import PDFDocument from 'pdfkit'
import {
  addressOnOneLine,
  DAMAGE_VAT_PERCENT,
  damageFileName,
  damageOf,
  damageSums,
  irishToday,
  legalLine,
  letterDay,
  money,
  OFFICE_SETTING_ID,
  shownName,
  spanLabel,
  tradingNameOf,
  venueLabel,
  type Client,
  type Damage,
  type DamageFault,
  type Setting,
  type Venue,
} from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db, Queryable } from '../db.ts'
import { getSetting } from '../office/store.ts'
import { getClient, getProject, getVenue } from '../projects/store.ts'
import { getAsset, getModel } from '../stock/store.ts'
import { sendPdf } from './email-routes.ts'
import { spanOf } from './quote-email.ts'
import { damageChargesFor, getDamageStatement } from './store.ts'
import { FileGone, FileLocked, type DocumentFiles } from '../documents/files.ts'
import { BRAND, BRAND_INK, drawable, FAINT, INK, MUTED, PANEL, readFaces, RULE } from './quote-pdf.ts'

/**
 * A job's damage and loss statement (ADR 0252): the kit that came back from
 * it damaged, or didn't come back, with what each costs to replace, as a
 * PDF on the company's letterhead for the office to send the client. Read
 * from the job's faults when asked; nothing is stored. Drawn as the quote's
 * PDF is (ADR 0139): the brand's band, the logo, who it's for and the job,
 * the lines under a shaded head, and the company along the foot.
 */

export interface DamageSheet {
  damage: Damage
  job: { name: string; span: { start: string; end: string } | undefined; venue: Pick<Venue, 'name' | 'address'> | undefined; client: Client | undefined }
  office: Setting | undefined
  /** Today in Ireland: the statement's date. */
  today: string
  /** Whether VAT is added to the charges. */
  vat: boolean
  /** Photos of the damage (step 2), in the order of the lines, each with what it shows: their small copies. */
  photos?: { what: string; data: Buffer }[]
  logo?: { data: Buffer; type: string }
}

/** The faults reported against a job, with their items' numbers and their products' names and values. */
export async function damageFaultsOf(q: Queryable, projectId: string): Promise<DamageFault[]> {
  const { rows } = await q.query<{
    id: string
    kind: DamageFault['kind']
    asset_id: string | null
    model_id: string
    qty: number
    note: string
    outcome: DamageFault['outcome']
    at: string
  }>(
    `SELECT id, kind, asset_id, model_id, qty, note, outcome, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
       FROM faults WHERE project_id = $1`,
    [projectId],
  )
  const charges = await damageChargesFor(
    q,
    rows.map((r) => r.id),
  )
  const models = new Map<string, Awaited<ReturnType<typeof getModel>>>()
  const out: DamageFault[] = []
  for (const r of rows) {
    if (!models.has(r.model_id)) models.set(r.model_id, await getModel(q, r.model_id))
    const model = models.get(r.model_id)
    const asset = r.asset_id ? await getAsset(q, r.asset_id) : undefined
    out.push({
      id: r.id,
      kind: r.kind,
      assetId: r.asset_id,
      number: asset?.number || null,
      name: shownName(model) ?? 'A product since removed',
      qty: r.qty,
      note: r.note,
      outcome: r.outcome,
      at: r.at,
      valueCents: model?.valueCents ?? null,
      charge: charges.get(r.id) ?? null,
    })
  }
  return out
}

/** Everything the statement shows; undefined when the job isn't there or nothing on it came back wrong. */
/** How many photos a statement prints, so a job with a lot of damage still makes a PDF that goes by email. */
export const DAMAGE_PHOTOS_PRINTED = 24

/** The photos of the job's damage that are on its lines, in the lines' order, as their small copies; those that can't be read are left out. */
async function damagePhotosOf(q: Queryable, files: DocumentFiles | undefined, projectId: string, lines: Damage['lines']) {
  if (!files?.on) return []
  const { rows } = await q.query<{ fault_id: string; thumb_key: string }>(
    'SELECT fault_id, thumb_key FROM job_photos WHERE project_id = $1 AND fault_id IS NOT NULL ORDER BY added_at, id',
    [projectId],
  )
  const order = new Map(lines.map((l, i) => [l.faultId, i]))
  const kept = rows.filter((r) => order.has(r.fault_id)).sort((a, b) => order.get(a.fault_id)! - order.get(b.fault_id)!)
  const out: { what: string; data: Buffer }[] = []
  for (const r of kept.slice(0, DAMAGE_PHOTOS_PRINTED)) {
    try {
      out.push({ what: lines[order.get(r.fault_id)!]!.what, data: await files.read(r.thumb_key) })
    } catch (err) {
      if (!(err instanceof FileGone || err instanceof FileLocked)) throw err
    }
  }
  return out
}

export async function damageSheetFor(q: Queryable, projectId: string, today: string, files?: DocumentFiles): Promise<DamageSheet | undefined> {
  const project = await getProject(q, projectId)
  if (!project) return undefined
  const damage = damageOf(await damageFaultsOf(q, projectId))
  if (!damage) return undefined
  const [client, venue, office, span, statement] = await Promise.all([
    project.clientId ? getClient(q, project.clientId) : undefined,
    project.venueId ? getVenue(q, project.venueId) : undefined,
    getSetting(q, OFFICE_SETTING_ID),
    spanOf(q, projectId),
    getDamageStatement(q, projectId),
  ])
  const photos = await damagePhotosOf(q, files, projectId, damage.lines)
  return { damage, job: { name: project.name, span, venue: venue ?? undefined, client: client ?? undefined }, office, today, vat: !!statement?.vat, photos }
}

/** 15 mm at the sides; the foot keeps the bottom 22 mm for the letterhead, as on the quote. */
const SIDE = 42.5
const TOP = 40
const FOOT = 62
const BODY = 9
const SMALL = 7.6
const LABEL = 6.8

export function damagePdf(d: DamageSheet): Promise<Buffer> {
  const { damage, job, office, today } = d
  const sums = damageSums(damage.askedCents, d.vat)
  const trade = tradingNameOf(office)
  const legal = legalLine(office)
  const title = `Damage and loss, ${job.name}`
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP, bottom: FOOT, left: SIDE, right: SIDE },
    bufferPages: true,
    info: { Title: drawable(title), Author: drawable(trade), Creator: drawable(trade) },
  })
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const read = readFaces()
  const F = read
    ? (doc.registerFont('plex', read.regular),
      doc.registerFont('plex-medium', read.medium),
      doc.registerFont('plex-bold', read.bold),
      doc.registerFont('archivo', read.display),
      { regular: 'plex', medium: 'plex-medium', bold: 'plex-bold', display: 'archivo' })
    : { regular: 'Helvetica', medium: 'Helvetica', bold: 'Helvetica-Bold', display: 'Helvetica-Bold' }

  const pageW = doc.page.width
  const pageH = doc.page.height
  const left = SIDE
  const width = pageW - SIDE * 2
  const right = left + width
  const legalH = legal ? doc.font(F.regular).fontSize(SMALL).heightOfString(drawable(legal), { width, lineGap: 1.2 }) : 0
  const foot = FOOT + (legal ? Math.ceil(legalH) + 2 : 0)
  doc.page.margins.bottom = foot
  ;(doc.options.margins as { bottom: number }).bottom = foot
  const floor = pageH - foot

  type Style = { size?: number; font?: string; color?: string; align?: 'left' | 'right'; spacing?: number }
  const style = ({ size = BODY, font = F.regular, color = INK }: Style) => doc.font(font).fontSize(size).fillColor(color)
  const opts = ({ align = 'left', spacing = 0 }: Style, w: number): PDFKit.Mixins.TextOptions => ({ width: w, align, characterSpacing: spacing, lineGap: 1.2 })
  const put = (s: string, x: number, y: number, w: number, st: Style = {}) => {
    const words = drawable(s)
    if (!words) return 0
    style(st)
    const h = doc.heightOfString(words, opts(st, w))
    doc.text(words, x, y, opts(st, w))
    return h
  }
  const tall = (s: string, w: number, st: Style = {}) => {
    const words = drawable(s)
    if (!words) return 0
    style(st)
    return doc.heightOfString(words, opts(st, w))
  }
  const label = (s: string, x: number, y: number, w: number, st: Style = {}) =>
    put(s.toUpperCase(), x, y, w, { size: LABEL, font: F.bold, color: FAINT, spacing: 0.7, ...st })
  const rule = (y: number, color = RULE, weight = 0.6) => doc.save().moveTo(left, y).lineTo(right, y).lineWidth(weight).strokeColor(color).stroke().restore()
  const band = () => doc.save().rect(0, 0, pageW, 7).fill(BRAND).restore()

  // The head: the logo (or the name) at the left, what the page is at the right.
  band()
  let y = TOP
  let headBottom = y
  let drawn = false
  const logo = d.logo && (d.logo.type === 'png' || d.logo.type === 'jpeg') ? d.logo.data : undefined
  if (logo) {
    try {
      doc.image(logo, left, y, { fit: [190, 54] })
      headBottom = y + 54
      drawn = true
    } catch {
      // A file pdfkit can't read: the name in words, as with none.
    }
  }
  if (!drawn) headBottom = y + put(trade, left, y + 4, width / 2, { size: 22, font: F.display }) + 4
  const kickerH = put('Damage and loss', left + width / 2, y - 2, width / 2, { size: 22, font: F.display, align: 'right' })
  put('Statement', left + width / 2, y - 2 + kickerH, width / 2, { size: 10, font: F.medium, color: BRAND_INK, align: 'right' })
  y = Math.max(headBottom, y + kickerH + 16) + 16
  rule(y, INK, 0.9)
  y += 12

  // Who it's for, the job, and the date.
  const gutter = 18
  const colFor = width * 0.33
  const colJob = width * 0.4
  const colWhen = width - colFor - colJob - gutter * 2
  const xJob = left + colFor + gutter
  const xWhen = xJob + colJob + gutter
  let yFor = y
  if (job.client) {
    yFor += label('Prepared for', left, yFor, colFor) + 3
    yFor += put(job.client.name, left, yFor, colFor, { size: 10.5, font: F.bold })
    if (job.client.address?.trim()) yFor += put(job.client.address.trim(), left, yFor + 2, colFor, { color: MUTED }) + 2
  }
  let yJob = y + label('The job', xJob, y, colJob) + 3
  yJob += put(job.name, xJob, yJob, colJob, { size: 10.5, font: F.bold })
  if (job.span) yJob += put(spanLabel(job.span), xJob, yJob, colJob)
  if (job.venue) yJob += put(venueLabel(job.venue), xJob, yJob + 2, colJob, { color: MUTED }) + 2
  let yWhen = y + label('Date', xWhen, y, colWhen, { align: 'right' }) + 2
  yWhen += put(letterDay(today), xWhen, yWhen, colWhen, { font: F.medium, align: 'right' })
  y = Math.max(yFor, yJob, yWhen) + 18

  y += put("The kit from this job that came back to us damaged, or didn't come back, as it was checked in.", left, y, width, { color: MUTED }) + 12

  // The lines, under a shaded head that comes again on each new page.
  // What each costs to replace, and what the client is asked for it (step 2): the value, an amount, or nothing.
  const cols = [
    { name: 'What', w: 0, align: 'left' as const },
    { name: 'How many', w: 60, align: 'right' as const },
    { name: 'Replacement value', w: 100, align: 'right' as const },
    { name: 'Charge', w: 92, align: 'right' as const },
  ]
  const pad = 6
  cols[0]!.w = width - cols.slice(1).reduce((s, c) => s + c.w, 0)
  const xs = cols.reduce<number[]>((a, c, i) => [...a, i ? a[i - 1]! + cols[i - 1]!.w : left], [])
  const cellW = (i: number) => cols[i]!.w - pad * 2
  const head = () => {
    doc.save().rect(left, y, width, 20).fill(PANEL).restore()
    cols.forEach((c, i) => label(c.name, xs[i]! + pad, y + 7, cellW(i), { align: c.align, color: MUTED }))
    y += 20
  }
  const room = (h: number, withHead = true) => {
    if (y + h <= floor) return
    doc.addPage()
    band()
    y = TOP
    if (withHead) head()
  }
  head()
  for (const l of damage.lines) {
    // Where it stands, then what's wrong or where it was last seen, on one line under its name.
    const under = [l.state, l.note].filter(Boolean).join(' · ')
    // A line not yet decided says so; one asked at a value we don't have, the same, as it isn't on the total either.
    const charge = l.askedCents === null ? 'To be confirmed' : l.ask === 'none' ? 'No charge' : money(l.askedCents)
    const cells: [string, Style][] = [
      [String(l.qty), { color: MUTED }],
      [l.valueCents === null ? 'Not on our list' : money(l.valueCents), { color: MUTED }],
      [charge, l.askedCents ? { font: F.medium } : { color: MUTED }],
    ]
    const nameH = tall(l.what, cellW(0), { font: F.medium })
    const firstH = nameH + tall(under, cellW(0), { size: SMALL }) + 1
    const h = 5 + Math.max(firstH, ...cells.map(([c, st], i) => tall(c, cellW(i + 1), st))) + 5
    room(h)
    put(l.what, xs[0]! + pad, y + 5, cellW(0), { font: F.medium })
    put(under, xs[0]! + pad, y + 6 + nameH, cellW(0), { size: SMALL, color: MUTED })
    cells.forEach(([c, st], i) => put(c, xs[i + 1]! + pad, y + 5, cellW(i + 1), { align: 'right', ...st }))
    y += h
    rule(y)
  }

  // What the charges come to, in the brand's red as the quote's total is; what isn't in it yet said under it.
  const sumsW = 260
  const open = damage.lines.filter((l) => l.askedCents === null).length
  const notYet = open ? `${open === 1 ? 'One line is' : `${open} lines are`} to be confirmed, so ${open === 1 ? "isn't" : "aren't"} in the total yet.` : ''
  room(60 + (notYet ? 20 : 0) + (d.vat ? 36 : 0), false)
  y += 14
  // With VAT, what the charges come to before it and the VAT on them, as the quote's sums sit above its total.
  if (d.vat) {
    for (const [label, cents] of [
      ['Charges before VAT', sums.net],
      [`VAT at ${DAMAGE_VAT_PERCENT}%`, sums.vat],
    ] as const) {
      put(label, right - sumsW + 12, y, 150, { color: MUTED })
      put(money(cents), right - sumsW + 90, y, sumsW - 102, { align: 'right' })
      y += 16
    }
    y += 4
  }
  doc
    .save()
    .rect(right - sumsW, y, sumsW, 36)
    .fill(BRAND)
    .restore()
  // White on the brand red wants large words (quote-pdf.ts): 14 point where the word is short enough to clear the figure.
  put(d.vat ? 'Total with VAT' : 'Total', right - sumsW + 12, y + (d.vat ? 13 : 11), 120, { size: d.vat ? 10 : 14, font: F.bold, color: '#ffffff' })
  put(money(sums.gross), right - sumsW + 90, y + 8, sumsW - 102, { size: 17, font: F.display, color: '#ffffff', align: 'right' })
  y += 44
  if (notYet) y += put(notYet, right - sumsW, y, sumsW, { size: SMALL, color: MUTED, align: 'right' }) + 4
  const reach = [office?.phone, office?.email].filter(Boolean).join(' · ')
  const closing = `Amounts are in euro. Replacement value is what one of each costs to replace, times how many; the charge is what we ask for it${d.vat ? '' : ', with no VAT added'}.${reach ? ` Questions: ${reach}.` : ''}`
  y += 10
  room(tall(closing, width, { size: SMALL }) + 4, false)
  y += put(closing, left, y, width, { size: SMALL, color: FAINT })

  // Photos of the damage, three to a row, each with what it shows under it.
  const photos = d.photos ?? []
  if (photos.length) {
    const gap = 10
    const perRow = 3
    const w = (width - gap * (perRow - 1)) / perRow
    const h = w * 0.75
    y += 20
    room(16 + h + 30, false)
    y += label('Photos', left, y, width) + 6
    for (let i = 0; i < photos.length; i += perRow) {
      const row = photos.slice(i, i + perRow)
      const capH = Math.max(...row.map((p) => tall(p.what, w, { size: SMALL })))
      room(h + 4 + capH + gap, false)
      row.forEach((p, j) => {
        const x = left + j * (w + gap)
        try {
          doc.image(p.data, x, y, { fit: [w, h], align: 'center', valign: 'center' })
        } catch {
          // A file pdfkit can't read: its words alone.
        }
        put(p.what, x, y + h + 4, w, { size: SMALL, color: MUTED })
      })
      y += h + 4 + capH + gap
    }
  }

  // The letterhead along the foot of every page.
  const address = addressOnOneLine(office?.address)
  const vat = office?.vatNumber?.trim()
  const from = [trade, address].filter(Boolean).join(' · ')
  const reachVat = [reach, vat && `VAT number ${vat}`].filter(Boolean).join(' · ')
  const pages = doc.bufferedPageRange()
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i)
    const bottom = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    const yf = pageH - foot + 22
    rule(yf - 8)
    const where = pages.count > 1 ? `Page ${i + 1} of ${pages.count}` : ''
    const textW = width - (where ? 140 : 0)
    style({ size: SMALL, font: F.medium })
    doc.text(drawable(from), left, yf, { width: textW, lineBreak: false, ellipsis: true })
    if (reachVat) {
      style({ size: SMALL, color: MUTED })
      doc.text(drawable(reachVat), left, yf + 11, { width: textW, lineBreak: false, ellipsis: true })
    }
    if (legal) {
      style({ size: SMALL, color: MUTED })
      doc.text(drawable(legal), left, yf + 22, { width, lineGap: 1.2 })
    }
    if (where) {
      style({ size: SMALL, color: MUTED })
      doc.text(drawable(where), right - 140, yf, { width: 140, align: 'right', lineBreak: false })
    }
    doc.page.margins.bottom = bottom
  }
  doc.end()
  return done
}

/** The statement, for whoever sees money: it opens to look at, or ?download=1 saves it. */
export function registerDamageRoutes(app: FastifyInstance, m: { db: Db; files?: DocumentFiles; logo?: () => Promise<{ data: Buffer; type: string } | undefined>; now?: () => Date }) {
  app.get<{ Params: { id: string }; Querystring: { download?: string } }>('/api/jobs/:id/damage.pdf', { config: { needs: 'money' } }, async (req, reply) => {
    const sheet = await damageSheetFor(m.db.reads, req.params.id.slice(0, 64), irishToday(m.now?.()), m.files)
    if (!sheet) return reply.code(404).send({ error: 'Nothing on that job came back damaged or missing.' })
    const logo = await m.logo?.().catch(() => undefined)
    return sendPdf(
      reply,
      await damagePdf({ ...sheet, ...(logo ? { logo } : {}) }),
      damageFileName(sheet.job.name),
      req.query.download === '1' ? 'attachment' : 'inline',
    )
  })
}
