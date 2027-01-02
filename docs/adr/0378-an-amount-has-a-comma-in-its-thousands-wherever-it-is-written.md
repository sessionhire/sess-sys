# ADR 0378: An amount has a comma in its thousands wherever it is written

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 35, how money is written).
- **Builds on:** [ADR 0042](0042-quotes-prices-and-a-money-view.md) (a quote's money, to the cent) and
  [ADR 0266](0266-grade-and-rate-per-person-on-an-offer.md) (a rate on an offer).

## Context

Money was written by three rules. A quote, an invoice and the money pages write to the cent with a comma in the
thousands: €1,250.00. A stock value writes whole euros with the comma and cents only when there are some: €6,735. A day
rate and a timesheet's total wrote whole euros with no comma: €1250. So a week at €320 a day read "Approve €1600" to the
office and "€1600" to the freelancer, beside "€1,600.00" on the money pages.

## Decision

1. **One rule for an amount that isn't a line of a quote or an invoice**: the euro sign, a comma in the thousands, and
   the cents only when there are some. €320, €1,600, €1,234.50. It is `euroWords` in `shared/src/money.ts`, and a rate
   (`euro`), a stock value (`valueLabel`), the app's rate text and the three places that wrote their own (a calendar
   event's rate line, Claude's price card, combining products) all use it.
2. **A quote, an invoice and the money pages stay to the cent**, with the same comma: `money`. A column of prices
   reads best with every one to the cent.
3. **A price box still shows the plain number.** What a form puts back for changing is "1250" or "1250.50"
   (`euroText`), since that is what a person types. Either way of typing it is read the same (ADR 0354).
4. **What is sent to Claude is left as it was**, since nobody reads it.

## Consequences

- A rate of a thousand or more reads "€1,250 a day" on an offer, a call, a freelancer's page, an invite and the
  timesheet.
- Earnings keeps its whole euros with a comma, rounded, as it was.

## Left out

- The timesheet and day rates moving to always show cents. Rates are almost always whole euros, and "€320.00 a day" is
  longer for nothing.
