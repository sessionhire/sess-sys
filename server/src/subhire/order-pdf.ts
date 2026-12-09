import PDFDocument from 'pdfkit'
import {
  addressOnOneLine,
  irishToday,
  legalLine,
  letterDay,
  money,
  OFFICE_SETTING_ID,
  orderFileName,
  orderNumber,
  roleSeesMoney,
  shownName,
  tradingNameOf,
  type Setting,
  type SubhireOrder,
  type Supplier,
} from '@sh/shared'
import type { FastifyInstance } from 'fastify'
import type { Db, Queryable } from '../db.ts'
import { sendPdf } from '../finance/email-routes.ts'
import { BRAND, drawable, FAINT, INK, MUTED, PANEL, readFaces, RULE } from '../finance/quote-pdf.ts'
import { getSetting } from '../office/store.ts'
import { getProject } from '../projects/store.ts'
import { getModel } from '../stock/store.ts'
import { getOrder, supplierNamed } from './store.ts'

/**
 * An order to a supplier as a PDF on the company's letterhead (ADR 0254),
 * for the office to send them: drawn as the quote and the damage statement
 * are (ADR 0139, 0252), with who it's to, our job's name as our reference,
 * the days the kit reaches us and goes back, what and how many, and, for
 * whoever sees money, what was agreed for each. The app sends it to no one.
 */

export interface OrderSheet {
  order: SubhireOrder
  supplier: Supplier | undefined
  jobName: string
  lines: { what: string; code: string; qty: number; cents: number | null }[]
  /** Whether to print prices: only for whoever sees money. */
  priced: boolean
  office: Setting | undefined
  today: string
  logo?: { data: Buffer; type: string }
}

export async function orderSheetFor(q: Queryable, id: string, priced: boolean, today: string): Promise<OrderSheet | undefined> {
  const o = await getOrder(q, id)
  if (!o) return undefined
  const { kept, ...order } = o
  const [project, supplier, office] = await Promise.all([
    o.projectId ? getProject(q, o.projectId) : undefined,
    supplierNamed(q, o.supplier, ''),
    getSetting(q, OFFICE_SETTING_ID),
  ])
  const lines = []
  for (const l of kept) {
    const model = await getModel(q, l.modelId)
    lines.push({ what: shownName(model) ?? 'A product since removed', code: model?.code ?? '', qty: l.qty, cents: l.cents })
  }
  return { order, supplier, jobName: project?.name ?? (o.projectId ? '' : orderNumber(o.number)), lines, priced, office, today }
}

const SIDE = 42.5
const TOP = 40
const FOOT = 62
const BODY = 9
const SMALL = 7.6
const LABEL = 6.8

const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

export function orderPdf(d: OrderSheet): Promise<Buffer> {
  const { order, supplier, office, today } = d
  const trade = tradingNameOf(office)
  const legal = legalLine(office)
  const number = orderNumber(order.number)
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP, bottom: FOOT, left: SIDE, right: SIDE },
    bufferPages: true,
    info: { Title: drawable(`${number}, ${order.supplier}`), Author: drawable(trade), Creator: drawable(trade) },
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

  // The head: the logo (or the name) at the left, the order and its number at the right.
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
  const kickerH = put('Purchase order', left + width / 2, y - 2, width / 2, { size: 22, font: F.display, align: 'right' })
  put(number, left + width / 2, y - 2 + kickerH, width / 2, { size: 10, font: F.medium, color: BRAND, align: 'right' })
  y = Math.max(headBottom, y + kickerH + 16) + 16
  rule(y, INK, 0.9)
  y += 12

  // Who it's to, where it comes, and the date with our reference.
  const gutter = 18
  const colTo = width * 0.36
  const colWhere = width * 0.36
  const colWhen = width - colTo - colWhere - gutter * 2
  const xWhere = left + colTo + gutter
  const xWhen = xWhere + colWhere + gutter
  let yTo = y + label('To', left, y, colTo) + 3
  yTo += put(supplier?.name ?? order.supplier, left, yTo, colTo, { size: 10.5, font: F.bold })
  const contact = supplier?.contacts[0]
  if (contact) yTo += put([contact.name, contact.role].filter(Boolean).join(', '), left, yTo, colTo)
  const reachThem = [contact?.phone, contact?.email].filter(Boolean).join(' · ')
  if (reachThem) yTo += put(reachThem, left, yTo, colTo, { color: MUTED })
  if (supplier?.address.trim()) yTo += put(supplier.address.trim(), left, yTo + 2, colTo, { color: MUTED }) + 2

  const ours = office?.address?.trim()
  let yWhere = y + label(order.delivery === 'deliver' ? 'Deliver to us at' : 'We collect, from', xWhere, y, colWhere) + 3
  if (order.delivery === 'deliver') {
    yWhere += put(trade, xWhere, yWhere, colWhere, { size: 10.5, font: F.bold })
    if (ours) yWhere += put(ours, xWhere, yWhere, colWhere, { color: MUTED })
  } else {
    yWhere += put(supplier?.name ?? order.supplier, xWhere, yWhere, colWhere, { size: 10.5, font: F.bold })
    if (supplier?.address.trim()) yWhere += put(supplier.address.trim(), xWhere, yWhere, colWhere, { color: MUTED })
  }

  let yWhen = y + label('Date', xWhen, y, colWhen, { align: 'right' }) + 2
  yWhen += put(letterDay(today), xWhen, yWhen, colWhen, { font: F.medium, align: 'right' })
  yWhen += 6 + label('Our reference', xWhen, yWhen + 6, colWhen, { align: 'right' }) + 2
  yWhen += put(d.jobName, xWhen, yWhen, colWhen, { font: F.medium, align: 'right' })
  if (order.supplierRef) {
    yWhen += 6 + label('Your reference', xWhen, yWhen + 6, colWhen, { align: 'right' }) + 2
    yWhen += put(order.supplierRef, xWhen, yWhen, colWhen, { font: F.medium, align: 'right' })
  }
  y = Math.max(yTo, yWhere, yWhen) + 16

  // The days, in a panel: what the supplier most needs to get right.
  const half = (width - 12) / 2
  const days: [string, string][] = [
    [order.delivery === 'deliver' ? 'With us by' : 'We collect on', order.inDay ? dayWords(order.inDay) : 'To be agreed'],
    [order.delivery === 'deliver' ? 'You collect on' : 'We bring it back on', order.backDay ? dayWords(order.backDay) : 'To be agreed'],
  ]
  doc.save().rect(left, y, width, 40).fill(PANEL).restore()
  days.forEach(([k, v], i) => {
    const x = left + 12 + i * (half + 12)
    label(k, x, y + 8, half - 12)
    put(v, x, y + 19, half - 12, { size: 11, font: F.bold })
  })
  y += 52

  // The lines, under a shaded head that comes again on each new page.
  const cols = [
    { name: 'What', w: 0, align: 'left' as const },
    { name: 'How many', w: 64, align: 'right' as const },
    ...(d.priced ? [{ name: 'Agreed price', w: 96, align: 'right' as const }] : []),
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
  for (const l of d.lines) {
    const cells = [l.what, String(l.qty), ...(d.priced ? [l.cents === null ? 'To be agreed' : money(l.cents)] : [])]
    const h = 5 + Math.max(tall(l.what, cellW(0), { font: F.medium }), ...cells.slice(1).map((c, i) => tall(c, cellW(i + 1)))) + 5
    room(h)
    put(l.what, xs[0]! + pad, y + 5, cellW(0), { font: F.medium })
    cells
      .slice(1)
      .forEach((c, i) => put(c, xs[i + 1]! + pad, y + 5, cellW(i + 1), { align: 'right', ...(i === 1 && l.cents === null ? { color: MUTED } : {}) }))
    y += h
    rule(y)
  }

  // The total, once every line has a price.
  if (d.priced && d.lines.every((l) => l.cents !== null)) {
    const sumsW = 240
    room(50, false)
    y += 14
    doc
      .save()
      .rect(right - sumsW, y, sumsW, 36)
      .fill(PANEL)
      .restore()
    put('Total for the hire', right - sumsW + 12, y + 13, 130, { size: 9, font: F.bold })
    put(money(d.lines.reduce((n, l) => n + (l.cents ?? 0), 0)), right - sumsW + 110, y + 8, sumsW - 122, { size: 17, font: F.display, align: 'right' })
    y += 44
  }

  if (order.notes) {
    y += 10
    room(tall(order.notes, width) + 20, false)
    y += label('Notes', left, y, width) + 3
    y += put(order.notes, left, y, width) + 4
  }
  const reach = [office?.phone, office?.email].filter(Boolean).join(' · ')
  const closing = `Please confirm this order and send us your reference${reach ? ` (${reach})` : ''}. Quote ${number} on your invoice.`
  y += 12
  room(tall(closing, width, { size: SMALL }) + 4, false)
  put(closing, left, y, width, { size: SMALL, color: FAINT })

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

/** The order, for whoever changes a job's kit: it opens to look at, or ?download=1 saves it. Prices only for whoever sees money. */
export function registerOrderRoutes(app: FastifyInstance, m: { db: Db; logo?: () => Promise<{ data: Buffer; type: string } | undefined>; now?: () => Date }) {
  app.get<{ Params: { id: string }; Querystring: { download?: string } }>('/api/subhire/:id/order.pdf', { config: { needs: 'kit' } }, async (req, reply) => {
    const sheet = await orderSheetFor(m.db.reads, req.params.id.slice(0, 64), roleSeesMoney(req.role), irishToday(m.now?.()))
    if (!sheet) return reply.code(404).send({ error: "That order isn't here any more." })
    const logo = await m.logo?.().catch(() => undefined)
    return sendPdf(
      reply,
      await orderPdf({ ...sheet, ...(logo ? { logo } : {}) }),
      orderFileName(sheet.order.number, sheet.order.supplier),
      req.query.download === '1' ? 'attachment' : 'inline',
    )
  })
}
