# ADR 0252: A job's damage and loss statement for the client

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, who on 8 December said yes to damage statements from the gap analysis of 6 December
  (gap 5, A3 on the work list): a note of what was damaged or lost on a job, to send the client.
- **Builds on:** faults and missing kit ([ADR 0018](0018-faults-missing-kit-and-repairs.md)), a product's value of one,
  the cost to replace it ([ADR 0197](0197-replacement-values-from-current-rms.md)), the quote's PDF
  ([ADR 0139](0139-a-quote-that-looks-like-the-company.md)).

## Context

Kit that comes back from a job damaged, or doesn't come back, is already reported on the pick list against the job,
and each product can hold what one costs to replace. Nothing put the two together for the client, so the office
wrote it up by hand, from the repair list, if at all. Every competitor we looked at sets damage and loss out against
the job; most also charge it.

Invoicing is paused until Colly says how it's done today, so this makes no invoice. On 8 December the live app held no
fault reports at all, so the first real one will start it off.

## Decision

1. **A Damage and loss card on the job's Kit tab**, drawn only once something on the job came back damaged or missing,
   and only for those who see money (directors and the office). It's worked out on each device from the job's faults
   and the products' values (`damageOf`, `shared/src/damage.ts`). Nothing is stored and no schema changes.
2. **What's on it.** Each report against the job, damage first then what's missing, oldest first: the item's number and
   product, or the product and how many for counted kit; where it stands in the client's words (Damaged, Damaged,
   repaired, Damaged beyond repair, Not returned, Lost); what's wrong or where it was last seen; and what one costs to
   replace times how many. A line with no value on the stock list says so and is counted apart rather than as nothing.
3. **Wrong reports come off.** Damage marked not faulty, and missing kit that was found, aren't the client's to hear
   about. An item reported missing twice is one loss, as the repair list counts it.
4. **The statement as a PDF** (`GET /api/jobs/:id/damage.pdf`, money only), drawn on the server as the quote's is: the
   brand's band, the logo, who it's for, the job and its dates, the lines under a shaded head, and the company along
   the foot of every page. The replacement value sits in the quote's grey panel, not the red its total has: in this step
   it's a record of what was lost or damaged, not a bill.

## Steps

1. The card and the statement (1.305.0, #553).
2. On each line, what to charge the client: the replacement value, an amount, or nothing (1.306.0). A photo taken with
   a damage report, printed on the statement, follows in a pull request of its own.
3. Emailing the statement to the client from operations@, behind a switch that stays off until launch.

## Step 2: what to charge

Colly, 8 December: "Yes an amount on each line". Each line charges what it costs to replace, an amount the office
types for the whole line (a repair, say), or nothing (wear and tear, or our own fault), and the statement adds them up.

1. **The office's choice is a money record** (`damageCharge`, table `damage_charges`, keyed by the fault's id), with
   the quotes' records ([ADR 0042](0042-quotes-prices-and-a-money-view.md)): only the roles that see money are sent it, and only they can set
   it (`damage.charge`). No row is the default; setting it back to the usual deletes the row.
2. **Defaults.** Kit lost, or damaged beyond repair, is charged at what it costs to replace. Damage still being seen to
   has nothing decided: it may be wear and tear, or a repair whose cost isn't known yet. Rather than charge it at
   nothing by default, which would send a statement that quietly lets it go, the card says "To decide" and the
   statement "To be confirmed", and neither is in the total.
3. **A value the stock list doesn't have** is charged as nothing until it has one, and said the same way: "No value"
   on the card, "To be confirmed" on the statement.
4. **The statement** gains a Charge column beside the replacement value, and its total is in the brand's red, as the
   quote's is: what the client is asked to pay. It still makes no invoice.
5. **On the card**, each line has a Change in words, opening the three choices in place, with the value it would
   charge beside the first; the figure says what the charges come to and how many lines are still to price.
6. **VAT is a switch on each job's statement** (Colly, 8 December: "Have VAT be toggleable"), kept as a money record
   too (`damageStatement`, table `damage_statements`, keyed by the job; set with `damage.vat`). Off unless turned on,
   because a charge for loss or damage is often compensation, outside VAT, and the accountant says which; the
   statement then says "with no VAT added". On, VAT is added at the standard 23% on what the charges come to, to the
   cent, and the statement shows the charges before VAT, the VAT, and "Total with VAT" in red. One rate for the
   whole statement, not one a line: the lines are one kind of charge, and a choice per line would be a choice nobody
   makes.

## Left open

- A report still waiting to sync on one device is on its card but not yet on the statement, which the server draws; the
  card says so.
- Whether VAT applies to a given job's charges is the office's call each time, with the accountant; the app only adds
  it when told.
- Values come from the stock list as they are now, not as they were on the day: a value changed later changes the
  statement.
