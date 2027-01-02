import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import PDFDocument from 'pdfkit'
import {
  NO_CHARGE,
  addressOnOneLine,
  depositCents,
  legalLine,
  tradingNameOf,
  paymentTermsLine,
  letterDay,
  lineCents,
  lineDiscountCents,
  anyLineDiscount,
  lineSaving,
  linesByGroup,
  linesUnder,
  headsKit,
  setCents,
  groupCents,
  money,
  pctWord,
  PICTURE_WORDS,
  pictureHeading,
  quoteContact,
  clientShowsOf,
  pricesInWords,
  quoteNumberLabel,
  priceWords,
  RATE_UNIT,
  spanLabel,
  hireWhen,
  validUntil,
  VAT_LABELS,
  venueLabel,
  ownColours,
  type LineKind,
  type PrintedJob,
  type Quote,
  type QuoteLine,
  type QuoteSettings,
  type QuoteTotals,
  type Setting,
} from '@sh/shared'

/**
 * The quote as a PDF, made on the server (ADR 0101) to go with the email,
 * and the PDF the office opens to print or save (ADR 0139). It says what the
 * A4 page the device prints says (web/src/jobs/QuoteSheet.tsx), in the same
 * order and the same look: the two are kept together, so a client sent the
 * PDF and one handed the printed page read the same quote. Drawn with pdfkit
 * rather than a browser: the server has none, and a browser's print puts its
 * own address, title and date round the page.
 *
 * Laid out as a company's document (ADR 0139): the brand's red band along
 * the top, the logo and "Quote" with its number, who it's for, the job and
 * the dates in three columns, the lines under a shaded head that comes again
 * on every page, the total in the brand's red, and the company's address,
 * phone, email and VAT number along the foot of every page as letterhead.
 * In the design system's type: IBM Plex Sans to read, Archivo for the title
 * and the total.
 */

/** Everything the sheet shows, gathered by the caller. */
export interface Sheet {
  q: Quote
  totals: QuoteTotals
  job: PrintedJob
  /** Admin's office details: the address, phone, email and VAT number printed along the foot. */
  office: Setting | undefined
  quoting: Pick<QuoteSettings, 'terms' | 'bank'>
  /** Today in Ireland, for a draft's date and how long it holds. */
  today: string
  /** The picture of its LED screens in the venue (ADR 0326), a JPEG, while it's of them there. */
  picture?: Buffer
  /** The company's logo (ADR 0128): drawn in place of its name when it's a PNG or a JPEG, which is what a PDF can carry. */
  logo?: { data: Buffer; type: string }
}

const KIND_WORDS: Record<LineKind, string> = { kit: 'Kit', crew: 'Crew', other: 'Other' }

/** Session Hire's red, for what is filled or large: the band, the rule under a group's head and the total. */
export const BRAND = '#ee3744'
/**
 * The same red as small words on white: the quote's number, a group's head, a discount's note. The brand red is 4.0 to 1 there,
 * under the 4.5 small words need; this is the app's own red for words on a light page, 5.7 to 1 (audit of 1 January 2027).
 */
export const BRAND_INK = ownColours.light['accent-ink']
export const INK = '#16181d'
export const MUTED = '#5c636e'
/** The small print and the labels over a block: 4.9 to 1 on the page and 4.5 on a panel. It was #868d97, 3.35 to 1 (audit of 22 December 2026, small ones). */
export const FAINT = '#6a717b'
export const RULE = '#e2e4e8'
export const PANEL = '#f4f5f7'

/** 15 mm at the sides; the foot keeps the bottom 22 mm for the letterhead. */
const SIDE = 42.5
const TOP = 40
const FOOT = 62
/** The space between the lines of the company's registered name, number, office and directors along the foot (ADR 0181). */
const LEGAL_GAP = 1.2

/** Sizes in points: the body, a row's second line, a label in capitals. */
const BODY = 9
const SMALL = 7.6
const LABEL = 6.8

/**
 * The design system's faces, from the same @fontsource files the app bundles, so the PDF reads as the app's printed page.
 * Kept once read. Helvetica stands in if they can't be read, so a quote always goes.
 */
interface Faces { regular: string; medium: string; bold: string; display: string }
let faces: { regular: Buffer; medium: Buffer; bold: Buffer; display: Buffer } | null | undefined
export function readFaces() {
  if (faces !== undefined) return faces
  try {
    const require = createRequire(import.meta.url)
    const files = (pkg: string) => join(dirname(require.resolve(`${pkg}/LICENSE`)), 'files')
    const plex = files('@fontsource/ibm-plex-sans')
    const archivo = files('@fontsource/archivo')
    faces = {
      regular: readFileSync(join(plex, 'ibm-plex-sans-latin-400-normal.woff')),
      medium: readFileSync(join(plex, 'ibm-plex-sans-latin-500-normal.woff')),
      bold: readFileSync(join(plex, 'ibm-plex-sans-latin-600-normal.woff')),
      display: readFileSync(join(archivo, 'archivo-latin-800-normal.woff')),
    }
  } catch {
    faces = null
  }
  return faces
}

/**
 * The faces carry Latin letters, the euro sign and the usual punctuation, and nothing else: an emoji or a letter from
 * another alphabet would come out as a blank box, so it's left out rather than drawn.
 */
const ENCODABLE = /[ -~\u00a0-ÿ€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ\n\t]/u
export const drawable = (s: string) => [...s].filter((c) => ENCODABLE.test(c)).join('')

/** How a line's days read: blank once, "2 wk" by the week, else the count. */
const daysWord = (l: QuoteLine) => (l.per === 'once' ? '' : l.rate === 'weekly' ? `${l.days} wk` : l.days.toLocaleString('en-IE'))

export function quotePdf(d: Sheet): Promise<Buffer> {
  const { q, totals, job, office, quoting, today } = d
  const draft = q.status === 'draft'
  const number = quoteNumberLabel(q)
  const title = draft ? `Draft quote for ${job.name}` : `Quote ${q.number ?? ''} for ${job.name}`.replace('  ', ' ')
  // The company as Admin › Company has it (ADR 0181): what it trades as, and, when given, the company as the law asks it
  // to be named, which takes as many more lines along the foot as it needs (measured once the fonts are in).
  const trade = tradingNameOf(office)
  const legal = legalLine(office)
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
  const F: Faces = read
    ? (doc.registerFont('plex', read.regular), doc.registerFont('plex-medium', read.medium), doc.registerFont('plex-bold', read.bold), doc.registerFont('archivo', read.display), { regular: 'plex', medium: 'plex-medium', bold: 'plex-bold', display: 'archivo' })
    : { regular: 'Helvetica', medium: 'Helvetica', bold: 'Helvetica-Bold', display: 'Helvetica-Bold' }

  const pageW = doc.page.width
  const pageH = doc.page.height
  const left = SIDE
  const width = pageW - SIDE * 2
  const right = left + width
  // The legal line's whole height at the page's width, every line of it, and the foot made that much taller on every
  // page, so the directors at its end are never cut off (ADR 0181).
  const legalH = legal ? doc.font(F.regular).fontSize(SMALL).heightOfString(drawable(legal), { width, lineGap: LEGAL_GAP }) : 0
  const foot = FOOT + (legal ? Math.ceil(legalH) + 2 : 0)
  doc.page.margins.bottom = foot
  ;(doc.options.margins as { bottom: number }).bottom = foot
  /** The lowest a line of the body may sit before the foot. */
  const floor = pageH - foot

  type Style = { size?: number; font?: string; color?: string; align?: 'left' | 'right' | 'center'; spacing?: number; gap?: number }
  const style = ({ size = BODY, font = F.regular, color = INK }: Style) => doc.font(font).fontSize(size).fillColor(color)
  const opts = ({ align = 'left', spacing = 0, gap = 1.2 }: Style, w: number): PDFKit.Mixins.TextOptions => ({ width: w, align, characterSpacing: spacing, lineGap: gap })
  /** Words in a box at x, y, as wide as w: the height they took. */
  const put = (s: string, x: number, y: number, w: number, st: Style = {}) => {
    const words = drawable(s)
    if (!words) return 0
    style(st)
    const o = opts(st, w)
    const h = doc.heightOfString(words, o)
    doc.text(words, x, y, o)
    return h
  }
  const tall = (s: string, w: number, st: Style = {}) => {
    const words = drawable(s)
    if (!words) return 0
    style(st)
    return doc.heightOfString(words, opts(st, w))
  }
  /** A label in small capitals, as a column's or a block's name. */
  const label = (s: string, x: number, y: number, w: number, st: Style = {}) => put(s.toUpperCase(), x, y, w, { size: LABEL, font: F.bold, color: FAINT, spacing: 0.7, ...st })
  const rule = (y: number, color = RULE, weight = 0.6, x0 = left, x1 = right) => {
    doc.save().moveTo(x0, y).lineTo(x1, y).lineWidth(weight).strokeColor(color).stroke().restore()
  }
  /** The brand's band along the top edge of a page. */
  const band = () => doc.save().rect(0, 0, pageW, 7).fill(BRAND).restore()

  // The head: the logo (or the name) at the left, "Quote" and its number at the right.
  band()
  let y = TOP
  const logo = d.logo && (d.logo.type === 'png' || d.logo.type === 'jpeg') ? d.logo.data : undefined
  let headBottom = y
  let drawn = false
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
  const kicker = draft ? 'Draft quote' : 'Quote'
  const titleH = put(kicker, left + width / 2, y - 2, width / 2, { size: 26, font: F.display, align: 'right' })
  put(number || (draft ? 'Not sent yet' : ''), left + width / 2, y - 2 + titleH, width / 2, { size: 10, font: F.medium, color: draft ? MUTED : BRAND_INK, align: 'right' })
  y = Math.max(headBottom, y + titleH + 16) + 16
  rule(y, INK, 0.9)
  y += 12

  // Who it's for, the job, and the quote's dates: three columns under the head.
  const gutter = 18
  const colFor = width * 0.33
  const colJob = width * 0.4
  const colWhen = width - colFor - colJob - gutter * 2
  const xJob = left + colFor + gutter
  const xWhen = xJob + colJob + gutter
  const client = job.client
  const contact = client ? quoteContact(client.contacts, q.forName) : undefined
  let yFor = y
  if (client) {
    yFor += label('Prepared for', left, yFor, colFor) + 3
    yFor += put(client.name, left, yFor, colFor, { size: 10.5, font: F.bold })
    if (contact) yFor += put(contact.name, left, yFor, colFor)
    if (client.address?.trim()) yFor += put(client.address.trim(), left, yFor + 2, colFor, { color: MUTED }) + 2
  }
  let yJob = y
  yJob += label('The job', xJob, yJob, colJob) + 3
  yJob += put(job.name, xJob, yJob, colJob, { size: 10.5, font: F.bold })
  // A dry hire's days with their times, From and To or Collection and Return, and where it's delivered (ADR 0183).
  const when = hireWhen(job, job.span)
  if (when.length) for (const w of when) yJob += put(`${w.label} ${w.text}`, xJob, yJob, colJob, w.label === 'Delivered to' ? { color: MUTED } : {})
  else if (job.span) yJob += put(spanLabel(job.span), xJob, yJob, colJob)
  if (job.venue) yJob += put(venueLabel(job.venue), xJob, yJob + 2, colJob, { color: MUTED }) + 2
  let yWhen = y
  const fact = (name: string, value: string) => {
    yWhen += label(name, xWhen, yWhen, colWhen, { align: 'right' }) + 2
    yWhen += put(value, xWhen, yWhen, colWhen, { font: F.medium, align: 'right' }) + 7
  }
  fact('Date', letterDay(q.sentOn ?? today))
  fact('Valid until', letterDay(validUntil(q, today)))
  // The client's own reference, given with their yes on their link (user flows of 24 November 2026, gap 13).
  if (q.acceptedOnline?.ref) fact('Your reference', q.acceptedOnline.ref)
  y = Math.max(yFor, yJob, yWhen) + 18

  // The lines, grouped as on the page, under a shaded head that comes again at the top of each new page.
  // A Discount column, before the amount, only when a line has a discount of its own (Colly, 26 November 2026): what it takes
  // off and by how much, so the amount reads as the price after it. A quote with none keeps the five columns it had.
  // What the client is shown (ADR 0295): each line with its price, each line without it, or each group's total alone.
  const shows = clientShowsOf(q)
  const prices = shows === 'prices'
  const discounts = shows !== 'totals' && anyLineDiscount(q.lines)
  const cols =
    shows === 'totals'
      ? [
          { name: 'What', w: 0, align: 'left' as const },
          { name: 'Amount', w: 90, align: 'right' as const },
        ]
      : [
          { name: 'What', w: 0, align: 'left' as const },
          { name: 'How many', w: 58, align: 'right' as const },
          { name: 'Days', w: 34, align: 'right' as const },
          ...(prices ? [{ name: 'Price', w: discounts ? 80 : 84, align: 'right' as const }] : []),
          { name: 'VAT', w: 34, align: 'right' as const },
          ...(discounts ? [{ name: 'Discount', w: 62, align: 'right' as const }] : []),
          { name: 'Amount', w: discounts ? 72 : 76, align: 'right' as const },
        ]
  /** The Price cell, when each line's price is shown. */
  const priceCell = (c: Cell): Cell[] => (prices ? [c] : [])
  /** A line's discount cell: the percentage, and what it takes off under it; empty for a line with none. */
  const discountCell = (l: QuoteLine, st: Style = {}): Cell[] => {
    if (!discounts) return []
    const off = lineDiscountCents(l)
    // The percentage first: a minus sign before the amount would let a long one break after it.
    return [off ? { s: `${pctWord(l.discountPct!)} off\n${money(off)}`, st: { color: BRAND_INK, ...st } } : { s: '' }]
  }
  const pad = 6
  cols[0]!.w = width - cols.slice(1).reduce((s, c) => s + c.w, 0)
  const xs = cols.reduce<number[]>((a, c, i) => [...a, i ? a[i - 1]! + cols[i - 1]!.w : left], [])
  const cellW = (i: number) => cols[i]!.w - pad * 2
  const head = () => {
    doc.save().rect(left, y, width, 20).fill(PANEL).restore()
    cols.forEach((c, i) => label(c.name, xs[i]! + pad, y + 7, cellW(i), { align: c.align, color: MUTED }))
    y += 20
  }
  /** Room for h more on this page, or a new page with the band and the head again. */
  const room = (h: number, withHead = true) => {
    if (y + h <= floor) return
    doc.addPage()
    band()
    y = TOP
    if (withHead) head()
  }
  head()

  type Cell = { s: string; st?: Style }
  /** One row: each cell's words, a column each, and the second line under the first cell. */
  const row = (cells: Cell[], under: Cell[] = [], o: { indent?: number; top?: number; line?: boolean } = {}) => {
    const indent = o.indent ?? 0
    const top = o.top ?? 5
    const firstW = cellW(0) - indent
    const heights = cells.map((c, i) => (i ? tall(c.s, cellW(i), { align: 'right', ...c.st }) : tall(c.s, firstW, c.st)))
    const underH = under.reduce((s, c) => s + tall(c.s, firstW, { size: SMALL, color: MUTED, ...c.st }) + 1, 0)
    const h = top + Math.max(heights[0]! + underH, ...heights.slice(1)) + 5
    room(h)
    if (indent) doc.save().moveTo(left + pad + 2, y + 3).lineTo(left + pad + 2, y + h - 3).lineWidth(1).strokeColor(RULE).stroke().restore()
    cells.forEach((c, i) => {
      if (!c.s) return
      const x = xs[i]! + pad + (i ? 0 : indent)
      put(c.s, x, y + top, i ? cellW(i) : firstW, { align: i ? 'right' : 'left', ...c.st })
    })
    let yu = y + top + heights[0]!
    for (const c of under) yu += put(c.s, xs[0]! + pad + indent, yu + 1, firstW, { size: SMALL, color: MUTED, ...c.st }) + 1
    y += h
    if (o.line !== false) rule(y)
  }

  const groups = linesByGroup(q.lines)
  // Each group's total alone (ADR 0295): a row a group, its name and what it comes to, the lines in it left out.
  const groupRows = shows === 'totals' ? groups.filter((g) => g.lines.some((l) => !l.words)) : []
  for (const g of groupRows) row([{ s: g.group || KIND_WORDS[g.lines[0]!.kind], st: { font: F.medium } }, { s: money(groupCents(g.lines, q.lines)), st: { font: F.medium } }])
  for (const g of shows === 'totals' ? [] : groups) {
    // A group's name in the brand's red, kept with its first line.
    room(16 + 26)
    y += 8
    y += label(g.group || KIND_WORDS[g.lines[0]!.kind], left + pad, y + 4, width - pad * 2, { color: BRAND_INK, size: 7.2 }) + 6
    rule(y, BRAND, 0.8, left + pad, left + pad + 18)
    for (const l of g.lines) {
      // Words only (ADR 0128): a heading or a note as written, across the row, with no numbers.
      if (l.words) {
        row([{ s: l.what, st: { color: MUTED } }])
        continue
      }
      const under = linesUnder(q.lines, l.id)
      // A package with its kit under it (ADR 0116) comes to its own price and its kit's, and its kit is printed under it.
      // An LED screen (ADR 0207) is charged by its kit the same way.
      const byKit = under.length > 0 && !l.unitCents && headsKit(l)
      // Given at no charge on purpose (audit of the quote flow, 8 November 2026, finding 1).
      const free = !!l.included && !under.length
      const price = `${money(l.unitCents)} ${priceWords(l)}`
      // Priced below what its items come to (ADR 0116): the client sees what the package saves them.
      const saved = lineSaving(l)
      const second: Cell[] = []
      if (l.includes) second.push({ s: l.includes })
      if (saved) second.push({ s: `${money(saved)} off its items’ ${money(lineCents({ ...l, discountPct: undefined, unitCents: l.fullCents! }))}`, st: { color: BRAND_INK } })
      const amount: Cell = { s: free ? NO_CHARGE : money(under.length ? setCents(l, q.lines) : lineCents(l)), st: free ? { color: MUTED } : { font: F.medium } }
      row(
        [
          { s: l.what, st: { font: F.medium } },
          { s: String(l.qty) },
          { s: byKit ? '' : daysWord(l) },
          ...priceCell({ s: byKit || free ? '' : price }),
          { s: VAT_LABELS[l.vat], st: { color: MUTED } },
          ...discountCell(l),
          amount,
        ],
        second,
        { line: !under.length }
      )
      for (const [i, u] of under.entries()) {
        const priced = u.unitCents > 0 && !u.included
        const small = { size: SMALL, color: MUTED }
        row(
          [
            { s: u.what, st: small },
            { s: String(u.qty), st: small },
            { s: priced ? daysWord(u) : '', st: small },
            ...priceCell({ s: priced ? `${money(u.unitCents)} a ${RATE_UNIT[u.rate ?? 'daily']}` : '', st: small }),
            { s: '' },
            ...discountCell(u, { size: SMALL }),
            { s: priced ? money(lineCents(u)) : 'Included', st: small },
          ],
          [],
          { indent: 12, top: i ? 2 : 0, line: i === under.length - 1 }
        )
      }
    }
    // Each department's subtotal at its end (Colly, 18 November 2026); with one group it's the quote's subtotal, printed below.
    if (groups.length > 1)
      row(
        [{ s: `${g.group || KIND_WORDS[g.lines[0]!.kind]} subtotal`, st: { color: MUTED } }, ...cols.slice(1, -1).map(() => ({ s: '' })), { s: money(groupCents(g.lines, q.lines)), st: { font: F.medium } }],
        [],
        { line: false }
      )
  }

  // What it comes to, at the right; how the booking is confirmed and paid, beside it at the left.
  const sums: [string, string][] = []
  if (totals.discount > 0) {
    sums.push(['Subtotal', money(totals.subtotal)])
    sums.push([q.agreedCents != null ? `Agreed discount, ${pctWord(totals.discountPct)}` : `${discounts ? 'Overall discount' : 'Discount'}, ${pctWord(totals.discountPct)}`, `-${money(totals.discount)}`])
  }
  sums.push(['Before VAT', money(totals.net)])
  for (const r of totals.rates) sums.push([`VAT at ${VAT_LABELS[r.rate]}${totals.rates.length > 1 ? ` on ${money(r.net)}` : ''}`, money(r.vat)])
  const sumsW = 230
  const sumsX = right - sumsW
  const sumsH = sums.length * 16 + 46
  const deposit = q.depositPct ? `A deposit of ${pctWord(q.depositPct)}, ${money(depositCents(totals.gross, q.depositPct))}, confirms the booking.` : ''
  // When this client pays (ADR 0119), under the deposit, as the printed page has it.
  const pays = paymentTermsLine(job.client?.paymentTerms) ?? ''
  const asideW = width - sumsW - 28
  const asideH = deposit || pays ? 36 + tall(deposit, asideW - 24) + tall(pays, asideW - 24) + (deposit && pays ? 4 : 0) : 0
  y += 14
  room(Math.max(sumsH, asideH), false)
  const top = y
  let ys = top
  for (const [name, value] of sums) {
    put(name, sumsX, ys, sumsW - 96, { color: MUTED })
    put(value, sumsX + sumsW - 110, ys, 110, { align: 'right' })
    ys += 16
  }
  ys += 2
  doc.save().rect(sumsX, ys, sumsW, 36).fill(BRAND).restore()
  // White on the brand red is 3.99 to 1: enough for large words (14 point bold and up), not for 10 point, so the word is set at 14.
  put('Total', sumsX + 12, ys + 10, 80, { size: 14, font: F.bold, color: '#ffffff' })
  put(money(totals.gross), sumsX + 70, ys + 8, sumsW - 82, { size: 17, font: F.display, color: '#ffffff', align: 'right' })
  ys += 36
  if (asideH) {
    doc.save().roundedRect(left, top, asideW, asideH, 4).fill(PANEL).restore()
    let ya = top + 12
    ya += label(deposit ? 'Deposit' : 'Paying', left + 12, ya, asideW - 24) + 4
    if (deposit) ya += put(deposit, left + 12, ya, asideW - 24, { font: F.medium }) + 4
    if (pays) put(pays, left + 12, ya, asideW - 24, { color: MUTED })
  }
  y = Math.max(ys, top + asideH) + 22

  // The office's words for this quote, then the terms and bank details side by side.
  const block = (heading: string, body: string, x: number, at: number, w: number, st: Style = {}) => {
    let yb = at + label(heading, x, at, w) + 3
    yb += put(body, x, yb, w, st)
    return yb
  }
  if (q.notes.trim()) {
    const h = 12 + tall(q.notes.trim(), width)
    room(h, false)
    y = block('Notes', q.notes.trim(), left, y, width) + 18
  }
  // The screens in the venue (ADR 0326), the page's width, kept whole with its name and what it's drawn from.
  if (d.picture && q.picture) {
    const tallest = (width * q.picture.height) / q.picture.width
    const small: Style = { size: SMALL, color: MUTED }
    room(14 + tallest + 6 + tall(PICTURE_WORDS, width, small), false)
    y += label(pictureHeading(q.picture), left, y, width) + 4
    try {
      doc.image(d.picture, left, y, { width })
      y += tallest + 6
    } catch {
      // A picture pdfkit can't read: the quote goes without it.
    }
    y += put(PICTURE_WORDS, left, y, width, small) + 18
  }
  const terms = quoting.terms.trim()
  const bank = quoting.bank.trim()
  const reference = bank && q.number ? `Please give quote ${q.number} as the reference.` : ''
  if (terms || bank) {
    const both = terms && bank
    const termsW = both ? width * 0.6 - 12 : width
    const bankW = both ? width - termsW - 24 : width
    const small: Style = { size: SMALL, color: MUTED, gap: 1.6 }
    const bankBody = [bank, reference].filter(Boolean).join('\n\n')
    const h = 14 + Math.max(terms ? tall(terms, termsW, small) : 0, bank ? tall(bankBody, bankW, small) : 0)
    room(h + 10, false)
    rule(y - 8)
    y += 4
    let yt = y
    if (terms) yt = block('Terms', terms, left, y, termsW, small)
    if (bank) yt = Math.max(yt, block('Paying by bank transfer', bankBody, both ? left + termsW + 24 : left, y, bankW, { ...small, color: INK }))
    y = yt + 14
  }
  const reach = [office?.phone, office?.email].filter(Boolean).join(' · ')
  const closing = `${pricesInWords(shows)}${reach ? ` Questions: ${reach}.` : ''}`
  room(tall(closing, width, { size: SMALL }) + 4, false)
  put(closing, left, y, width, { size: SMALL, color: FAINT })

  // The letterhead along the foot of every page: who it's from, and the page and quote when there's more than one page.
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
    const where = pages.count > 1 ? `${number ? `Quote ${number} · ` : ''}Page ${i + 1} of ${pages.count}` : ''
    const textW = width - (where ? 140 : 0)
    style({ size: SMALL, font: F.medium, color: INK })
    doc.text(drawable(from), left, yf, { width: textW, lineBreak: false, ellipsis: true })
    if (reachVat) {
      style({ size: SMALL, color: MUTED })
      doc.text(drawable(reachVat), left, yf + 11, { width: textW, lineBreak: false, ellipsis: true })
    }
    if (legal) {
      style({ size: SMALL, color: MUTED })
      doc.text(drawable(legal), left, yf + 22, { width, lineGap: LEGAL_GAP })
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
