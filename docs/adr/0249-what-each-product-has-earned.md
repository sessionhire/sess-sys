# ADR 0249: What each product has earned

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, who on 7 December picked "product earnings" (gap A1) from the gap analysis of 6 December:
  the other hire systems show what each product has earned beside what it cost, and this one didn't.
- **Builds on:** quotes ([ADR 0042](0042-quotes-prices-and-a-money-view.md)), Current RMS read through its API
  ([ADR 0078](0078-reading-current-rms-through-its-api.md)) and its history put to use ([ADR 0092](0092-current-rms-history-on-quotes.md)), and
  replacement values ([ADR 0197](0197-replacement-values-from-current-rms.md)).

## Context

The office decides what to buy, what to sell and what to stop cross-hiring from memory. The app holds what would
answer it: every quote accepted here says which product was charged what, and the server's copy of Current RMS holds
1,089 quotes back to April 2021, 677 of which went ahead as orders. Only eight quotes have been accepted in the app so
far, so for now nearly all of the answer is in the history.

Read on 7 December 2026, the orders' hire lines come to about €1.95m after discounts. About €1.41m of that is on lines
whose name is a product on the stock list (or another name it goes by); about €540k is on lines typed in by hand or
under a name the list doesn't have.

## Decision

1. **Earned means charged for hire on a job that went ahead and has started**, before VAT. Here that is the last
   accepted version of a job's quote, unless the job was cancelled or lost. In Current RMS it is an order that wasn't
   cancelled, lost or dead, as [ADR 0092](0092-current-rms-history-on-quotes.md) already reads it. A job still to come has earned
   nothing yet.
2. **Each line takes its share of what the client was charged.** A quote's total is often less than its lines add up
   to (a discount off the whole, or a price agreed), so each line is scaled by the total over the lines. In Current RMS
   the lines add up to the price before any deal, so the same is done with the order's net over its undiscounted total.
3. **Only our own kit.** A line hired in (sub-rent there, the sub-hired part of a line here) isn't counted. Services,
   sales and crew aren't hire.
4. **A job is counted once.** Where a job has a quote accepted here and an order linked to it in Current RMS, the quote
   here counts and the order doesn't.
5. **A past line is matched to a product by name**: the name as the stock list shows it (with its length and colour),
   then another name it goes by, then its bare name where only one product has it. Two lengths of one cable share a
   name, and neither is guessed at. What can't be matched is added up and said on the page, not hidden. A product
   combined into another ([ADR 0231](0231-combining-products-typed-in-twice.md)) earns for the one it became.
6. **A package priced as a whole is shared among the kit under it**, by how many of each. Its one price doesn't say
   which part earned what, and an even share by piece is the plainest reading. A package charged by its kit needs no
   sharing.
7. **Set beside what it would cost to replace all of it**: earned over the value of one times how many there are, said
   as "2.4 times its value". With no value, or none counted, it says so and compares nothing. Replacement value is the
   only cost the app holds; there is no purchase price, so this is "has it earned what it's worth", not profit.
8. **Where it is seen:** Stock › Earnings (`#stock/earnings`), a view of the catalogue beside Packages, for whoever
   sees money. It follows the list page's order: title, search, Sort and Filter, list. Each row is the product, its
   jobs, when it last went out and the last 12 months, with what it earned and the comparison at the right.
9. **Worked out when asked, on the server.** The copy of Current RMS never goes to devices, so the page needs signal
   and says so without it. Only product ids and sums are sent; the device has the names, values and counts. Nothing is
   stored, so a corrected value, a new link or a newly accepted quote shows the next time the page is opened.
10. **Nothing is coloured good or bad.** A product that hasn't earned its value may be new, or kept for the one job a
    year that needs it. The order and the filters point; the office judges.

## Consequences

- The figures are only as good as the names. A product renamed here keeps its history only while its old name is one
  of its other names. The €540k that isn't against a product is mostly hand-typed lines, and can't be recovered
  without someone saying what each was.
- "How many there are" is today's count, and the value is today's. Kit bought last year is compared as if it had been
  owned since 2021. Days out and time owned would sharpen it; they are step 3.
- Two orders linked to one job that has no quote here are both counted, as two orders in Current RMS are two jobs
  unless someone says otherwise.

## Steps

1. The view on Stock (this ADR's first PR).
2. On each product's page: what it has earned, year by year, and the jobs it was on.
3. Days out against days owned, and the list as a download.

## Step 2: on the product's own page

On a product's page, under the jobs it's on (`#stock/product/<id>/jobs`), a card named Earned, for whoever sees money:
what it has earned in all, set beside what all of it would cost to replace, then year by year (the year a job started,
with how many jobs), then the jobs it earned on, latest first, each with what this product earned on it. The first
five jobs show; the rest are folded under "N more". A job here opens the job; an order in Current RMS opens the past
quote the app keeps of it. It is counted exactly as the list is (the same code reads the hires), asked of the server
when the tab is opened (`GET /api/earnings/<product>`), and kept nowhere. A product merged into another shows its
earnings on the one it became.

## Step 3: days out against the days it could have been, and a download

- **A day out is one of it out for one day of a job**: four out for three days is twelve. The days are the job's
  first day to its last, both counted (the order's start and end in Current RMS; the first and last day of a job
  here), and how many is the line's count, less the part hired in. Loading and travel days inside those dates count:
  the kit wasn't on the shelf.
- **Counted over the twelve months to today**, and set against the days all of it could have been out: how many there
  are times the days in the year. Twelve months, not all time, because nothing says when a product was bought, so
  "days owned" can only be said of a stretch we know it was here for; and how many there are is today's count.
- **Never said as more than all of it.** More out than is counted means the count is behind or kit hired in wasn't
  marked so; the list says 100% and the days themselves are in the download.
- **Where it is seen:** on the list's row ("out 12% of them", after the last twelve months' earnings), as two orders
  of the list (out most, out least), and on the product's Earned card as days of days.
- **The download** is the list as it stands, in its order and with its filters, as a spreadsheet (.csv) made on the
  device from what the page already holds: product, department, category, how many, value, earned, the last twelve
  months, times its value, jobs, first and last out, days out and the days it could have been.
