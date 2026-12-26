import {
  PICTURE_WORDS,
  pictureHeading,
  NO_CHARGE,
  addressOnOneLine,
  irishToday,
  legalLine,
  tradingNameOf,
  lineCents,
  lineDiscountCents,
  anyLineDiscount,
  linesByGroup,
  linesUnder,
  headsKit,
  setCents,
  groupCents,
  money,
  pctWord,
  spanLabel,
  hireWhen,
  kindOf,
  VAT_LABELS,
  venueLabel,
  type PrintedJob,
  type LineKind,
  type QuoteLine,
  type QuoteTotals,
  type QuoteView,
  type View,
  priceWords,
  RATE_UNIT,
  lineSaving,
  depositCents,
  paymentTermsLine,
  letterDay,
  quoteNumberLabel,
  validUntil,
  type QuoteSettings,
  quoteContact,
  clientShowsOf,
  pricesInWords,
  type ClientShows,
} from '@sh/shared'
import { logoOf } from '../Picture.tsx'
import { Fragment, useState } from 'react'
import { Empty } from '../Empty.tsx'
import { Sideways } from '../more.tsx'
import { chargeWords } from './QuoteLine.tsx'

/**
 * The quote as the client is sent it (ADR 0042): the A4 page, its lines and
 * its totals.
 */

const KIND_WORDS: Record<LineKind, string> = { kit: 'Kit', crew: 'Crew', other: 'Other' }

/**
 * A quote's lines as the client is shown them (ADR 0295): each line with its price, each line with what it comes to alone
 * (`lines`), or each group's total alone (`totals`). Everything unless told.
 */
export function Lines({ lines, shows = 'prices' }: { lines: readonly QuoteLine[]; shows?: ClientShows }) {
  // A package's kit (ADR 0116) is folded under its line on screen, a press away, and printed under it on paper.
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set())
  if (!lines.length) return <Empty>No lines.</Empty>
  if (shows === 'totals') return <GroupTotals lines={lines} />
  // Each line's own price, or only what it comes to (Colly, 14 December 2026: "the unit cost").
  const prices = shows === 'prices'
  // A Discount column before the amount only when a line has a discount of its own (Colly, 26 November 2026), as the PDF has it.
  const discounts = anyLineDiscount(lines)
  const cols = (discounts ? 7 : 6) - (prices ? 0 : 1)
  const discountCell = (l: QuoteLine) => {
    if (!discounts) return null
    const off = lineDiscountCents(l)
    return (
      <td className="n discount">
        {off > 0 && (
          <>
            {pctWord(l.discountPct!)} off
            <small>−{money(off)}</small>
          </>
        )}
      </td>
    )
  }
  const toggle = (id: string) =>
    setShown((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return (
    <Sideways className="quote-table-wrap">
      <table className="quote-table quote-lines">
        <thead>
          <tr>
            <th scope="col">What</th>
            <th scope="col" className="n">How many</th>
            <th scope="col" className="n">Days</th>
            {prices && (
              <th scope="col" className="n">
                Price
              </th>
            )}
            <th scope="col" className="n">VAT</th>
            {discounts && <th scope="col" className="n">Discount</th>}
            <th scope="col" className="n">Amount</th>
          </tr>
        </thead>
        {linesByGroup(lines).map((g, _i, groups) => (
          <tbody key={g.group}>
            <tr className="group">
              <th scope="rowgroup" colSpan={cols}>
                {g.group || KIND_WORDS[g.lines[0]!.kind]}
              </th>
            </tr>
            {g.lines.map((l) => {
              // Words only (ADR 0128): a heading or a note as written, across the row, with no numbers.
              if (l.words)
                return (
                  <tr key={l.id} className="words">
                    <td colSpan={cols}>{l.what}</td>
                  </tr>
                )
              const under = linesUnder(lines, l.id)
              const byKit = under.length > 0 && !l.unitCents && headsKit(l)
              const open = shown.has(l.id)
              return (
                <Fragment key={l.id}>
                  <tr className={under.length ? 'set-head' : undefined}>
                    <td>
                      {l.what}
                      {l.includes && <small className="includes">{l.includes}</small>}
                      {lineSaving(l) > 0 && (
                        <small className="package-saving">
                          {money(lineSaving(l))} off its items’ {money(lineCents({ ...l, discountPct: undefined, unitCents: l.fullCents! }))}
                        </small>
                      )}
                      {/* On a phone the four middle columns fold into this line under the name, so the amount stays in sight (audit, 5 November 2026, finding 59). */}
                      <small className="line-sum">
                        {byKit ? (prices ? 'Its kit, priced below' : 'Its kit, below') : chargeWords(l, prices)} · VAT{"\u00a0"}{VAT_LABELS[l.vat]}
                      </small>
                      {under.length > 0 && (
                        <button type="button" className="link quiet set-toggle" aria-expanded={open} onClick={() => toggle(l.id)}>
                          {/* A package's kit is in it; a product's accessories (ADR 0245) come with it. */}
                          {headsKit(l) || !under.some((u) => u.accessory) ? (open ? 'Hide what’s in it' : `What’s in it (${under.length})`) : open ? 'Hide what comes with it' : `What comes with it (${under.length})`}
                        </button>
                      )}
                    </td>
                    <td className="n">{l.qty}</td>
                    <td className="n">{byKit ? '' : l.per === 'once' ? '' : l.rate === 'weekly' ? `${l.days} wk` : l.days.toLocaleString('en-IE')}</td>
                    {prices && <td className="n">{byKit || l.included ? '' : `${money(l.unitCents)} ${priceWords(l)}`}</td>}
                    <td className="n vat">{VAT_LABELS[l.vat]}</td>
                    {discountCell(l)}
                    <td className="n">{l.included && !under.length ? NO_CHARGE : money(under.length ? setCents(l, lines) : lineCents(l))}</td>
                  </tr>
                  {under.map((u) => {
                    const priced = u.unitCents > 0 && !u.included
                    return (
                      <tr key={u.id} className={open ? 'set-line' : 'set-line folded'}>
                        <td>
                          {u.what}
                          <small className="line-sum">{priced ? chargeWords(u, prices) : 'Included'}</small>
                        </td>
                        <td className="n">{u.qty}</td>
                        <td className="n">{priced && u.per !== 'once' ? (u.rate === 'weekly' ? `${u.days} wk` : u.days.toLocaleString('en-IE')) : ''}</td>
                        {prices && <td className="n">{priced ? `${money(u.unitCents)} a ${RATE_UNIT[u.rate ?? 'daily']}` : ''}</td>}
                        <td className="n vat" />
                        {discountCell(u)}
                        <td className="n">{priced ? money(lineCents(u)) : 'Included'}</td>
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
            {/* Each department's subtotal at its end (Colly, 18 November 2026); with one group it's the quote's subtotal. Its name
                in the What column and its amount in the Amount column, with the columns between as a cell of their own: a phone
                folds that cell away as it does a line's middle columns, so the subtotal stays under the amounts (Colly, 9 December
                2026), where a name across them all left it in a column of its own in the middle. */}
            {groups.length > 1 && (
              <tr className="group-total">
                <th scope="row">{g.group || KIND_WORDS[g.lines[0]!.kind]} subtotal</th>
                <td colSpan={cols - 2} />
                <td className="n">{money(groupCents(g.lines, lines))}</td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </Sideways>
  )
}

/**
 * Each group's total alone (ADR 0295), the lines in it left out: a row a group, its name and what it comes to after any
 * discount on its lines, in the groups and order the lines have. A group of words alone has no total, so isn't shown.
 */
function GroupTotals({ lines }: { lines: readonly QuoteLine[] }) {
  return (
    <Sideways className="quote-table-wrap">
      <table className="quote-table quote-lines quote-group-totals">
        <thead>
          <tr>
            <th scope="col">What</th>
            <th scope="col" className="n">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {linesByGroup(lines)
            .filter((g) => g.lines.some((l) => !l.words))
            .map((g) => (
              <tr key={g.group} className="group-only">
                <th scope="row">{g.group || KIND_WORDS[g.lines[0]!.kind]}</th>
                <td className="n">{money(groupCents(g.lines, lines))}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </Sideways>
  )
}

export function Totals({ totals, agreed, lines = [] }: { totals: QuoteTotals; agreed: boolean; lines?: readonly QuoteLine[] }) {
  // Beside a Discount column on the lines, the discount off the whole is named apart from them (Colly, 26 November 2026).
  const overall = anyLineDiscount(lines) ? 'Overall discount' : 'Discount'
  return (
    <dl className="quote-totals">
      {totals.discount > 0 && (
        <>
          <div>
            <dt>Subtotal</dt>
            <dd>{money(totals.subtotal)}</dd>
          </div>
          <div>
            <dt>{agreed ? `Agreed discount, ${pctWord(totals.discountPct)}` : `${overall}, ${pctWord(totals.discountPct)}`}</dt>
            <dd>−{money(totals.discount)}</dd>
          </div>
        </>
      )}
      <div>
        <dt>Before VAT</dt>
        <dd>{money(totals.net)}</dd>
      </div>
      {totals.rates.map((r) => (
        <div key={r.rate}>
          <dt>
            VAT at {VAT_LABELS[r.rate]}
            {totals.rates.length > 1 && ` on ${money(r.net)}`}
          </dt>
          <dd>{money(r.vat)}</dd>
        </div>
      ))}
      <div className="total">
        <dt>Total</dt>
        <dd>{money(totals.gross)}</dd>
      </div>
    </dl>
  )
}

/**
 * The A4 page: what the client is sent, printed from the browser or saved as a PDF there. Drawn as the PDF the server
 * makes is (server/src/finance/quote-pdf.ts, ADR 0139): the brand's band, the logo and "Quote" with its number, who it's
 * for, the job and the dates in three columns, the lines, the total in the brand's red, the terms and bank details side by
 * side, and the company's letterhead at the foot. The page's own margins carry the page count and leave the browser no
 * room for its address, title and date (QuoteSheetPage).
 */
export function QuoteSheet({ q, job, office, quoting, picture }: { q: QuoteView; job: PrintedJob; office: View['office']; quoting: QuoteSettings; picture?: string | undefined }) {
  const today = irishToday()
  const made = q.sentOn ?? irishToday(new Date(q.savedAt))
  const reach = [office.details?.phone, office.details?.email].filter(Boolean).join(' · ')
  // Who it's from, once Admin › Company has them (ADR 0181): what it trades as and from, its VAT number, and the company
  // as the law asks it to be named.
  const address = addressOnOneLine(office.details?.address)
  const vat = office.details?.vatNumber?.trim()
  const trade = tradingNameOf(office.details)
  const legal = legalLine(office.details)
  const to = job.client
  const contact = to ? quoteContact(to.contacts, q.forName) : undefined
  const logo = logoOf(office)
  const number = quoteNumberLabel(q)
  // A number guessed with no signal is printed as a draft's until the server gives it (finding 20 of the quote flow audit),
  // so a PDF saved meanwhile can't go out with a number another quote may take.
  const draft = q.status === 'draft' || !!q.numberPending
  const deposit = q.depositPct ? depositCents(q.totals.gross, q.depositPct) : 0
  // When this client pays (ADR 0119), beside the total, as the PDF has it.
  const pays = paymentTermsLine(to?.paymentTerms)
  const terms = quoting.terms.trim()
  const bank = quoting.bank.trim()
  return (
    <>
      <header className="sheet-head">
        {/* The company's logo from Admin › Company › Labels, as the emailed PDF has it (ADR 0128; finding 16). */}
        <div className="brand">{logo ? <img className="logo" src={logo} alt={trade} /> : <p className="company">{trade}</p>}</div>
        <dl className="sheet-facts">
          <dt>{draft ? 'Draft quote' : 'Quote'}</dt>
          <dd className={draft ? undefined : 'number'}>{q.numberPending ? `${number} (once it's saved)` : number || (draft ? 'Not sent yet' : '')}</dd>
        </dl>
      </header>
      <section className="sheet-to" aria-label="For">
        <div>
          {to && (
            <>
              <p className="sheet-label">Prepared for</p>
              <p className="who">{to.name}</p>
              {contact && <p>{contact.name}</p>}
              {to.address?.trim() && <p className="lines muted">{to.address.trim()}</p>}
            </>
          )}
        </div>
        <div>
          <p className="sheet-label">The job</p>
          <h1>{job.name}</h1>
          {/* A dry hire's days as Colly asked (ADR 0183): From and To with their times, or Collection and Return, and where it goes. */}
          {job.span && kindOf(job) === 'hire' ? (
            hireWhen(job, job.span).map((w) => (
              <p key={w.label} className={w.label === 'Delivered to' ? 'muted' : undefined}>
                {w.label} {w.text}
              </p>
            ))
          ) : job.span ? (
            <p>{spanLabel(job.span)}</p>
          ) : null}
          {job.venue && <p className="muted">{venueLabel(job.venue)}</p>}
        </div>
        <dl className="sheet-dates">
          <div>
            <dt className="sheet-label">Date</dt>
            <dd>{letterDay(made)}</dd>
          </div>
          <div>
            <dt className="sheet-label">Valid until</dt>
            <dd>{letterDay(validUntil(q, today))}</dd>
          </div>
          {q.acceptedOnline?.ref && (
            <div>
              <dt className="sheet-label">Your reference</dt>
              <dd>{q.acceptedOnline.ref}</dd>
            </div>
          )}
        </dl>
      </section>
      <Lines lines={q.lines} shows={clientShowsOf(q)} />
      <div className="sheet-sums">
        {(deposit > 0 || pays) && (
          <div className="sheet-aside">
            <p className="sheet-label">{deposit > 0 ? 'Deposit' : 'Paying'}</p>
            {deposit > 0 && (
              <p className="deposit">
                A deposit of {pctWord(q.depositPct!)}, <b>{money(deposit)}</b>, confirms the booking.
              </p>
            )}
            {pays && <p className="deposit pays">{pays}</p>}
          </div>
        )}
        <Totals totals={q.totals} agreed={q.agreedCents != null} lines={q.lines} />
      </div>
      {q.notes && (
        <section className="sheet-notes">
          <h2 className="sheet-label">Notes</h2>
          <p className="notes">{q.notes}</p>
        </section>
      )}
      {/* The screens in the venue (ADR 0326), as the PDF has them. */}
      {picture && q.picture && (
        <section className="sheet-picture">
          <h2 className="sheet-label">{pictureHeading(q.picture)}</h2>
          <img src={picture} width={q.picture.width} height={q.picture.height} alt="" />
          <p className="muted">{PICTURE_WORDS}</p>
        </section>
      )}
      {(terms || bank) && (
        <div className="sheet-small">
          {terms && (
            <section className="sheet-terms">
              <h2 className="sheet-label">Terms</h2>
              <p className="lines">{terms}</p>
            </section>
          )}
          {bank && (
            <section className="sheet-terms bank">
              <h2 className="sheet-label">Paying by bank transfer</h2>
              <p className="lines">{bank}</p>
              {q.number && !q.numberPending && <p>Please give quote {q.number} as the reference.</p>}
            </section>
          )}
        </div>
      )}
      <p className="sheet-closing">
        {pricesInWords(clientShowsOf(q))}
        {reach && ` Questions: ${reach}.`}
      </p>
      <footer className="from">
        <p className="company-line">{[trade, address].filter(Boolean).join(' · ')}</p>
        {(reach || vat) && <p>{[reach, vat && `VAT number ${vat}`].filter(Boolean).join(' · ')}</p>}
        {legal && <p className="legal">{legal}</p>}
      </footer>
    </>
  )
}

/** A string as CSS writes one in `content`, quotes and backslashes escaped. */
const cssString = (s: string) => `"${s.replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ')}"`

/**
 * The page the sheet prints on: A4, with something in the top and bottom margins (the page count, and the brand's band
 * along the top edge), which is what tells Chrome and Edge to leave out their own header and footer, the tab's title,
 * the date and the app's address (ADR 0139). A browser that doesn't draw margins this way prints the sheet as it is.
 */
export function QuoteSheetPage({ q }: { q: QuoteView }) {
  const number = quoteNumberLabel(q)
  const which = q.status !== 'draft' && !q.numberPending && number ? `Quote ${number} · ` : ''
  const band = 'background: linear-gradient(#ee3744 0 2.5mm, transparent 2.5mm);'
  const css = `html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@page { size: A4; margin: 14mm 15mm 16mm;
  @top-left-corner { content: ""; ${band} }
  @top-left { content: ""; ${band} }
  @top-center { content: ""; ${band} }
  @top-right { content: ""; ${band} }
  @top-right-corner { content: ""; ${band} }
  @bottom-right { content: ${cssString(which)} "Page " counter(page) " of " counter(pages); font: 7.5pt 'IBM Plex Sans', system-ui, sans-serif; color: #5c636e; vertical-align: top; padding-top: 3mm; }
}`
  return <style>{css}</style>
}
