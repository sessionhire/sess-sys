# ADR 0254: Orders to suppliers, the second step of sub-hire

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, as step 2 of the four chosen on 8 December: an order to each supplier for a job, with a
  number, the day the kit reaches our warehouse and the day it goes back, the price of each line and where it's at
  (to order, ordered, confirmed), a PDF on the letterhead, email behind a switch that's off, and the agreed price
  filling the quote's hire-in cost.
- **Builds on:** suppliers ([ADR 0253](0253-suppliers-for-sub-hire.md)), kit on jobs and how many are subhired from
  whom ([ADR 0014](0014-kit-on-jobs.md)), hired-in cost on the quote
  ([ADR 0089](0089-availability-subhire-and-margin-on-quotes.md)), money kept from those who don't see it
  ([ADR 0042](0042-quotes-prices-and-a-money-view.md)), the quote's and damage statement's PDF
  ([ADR 0139](0139-a-quote-that-looks-like-the-company.md), [ADR 0252](0252-damage-and-loss-statement.md)).

## Context

A job's kit line says how many are subhired and who from. Nothing said whether anyone had asked the supplier, for
which days, at what price, or whether they'd said yes. Colly said sub-hired kit usually comes to our warehouse first
and goes out with our own kit, so the days that matter to the supplier are the day it must be with us and the day it
goes back, not the show's.

## Decision

1. **One standing order a supplier a job.** `subhire_orders` in the sub-hire module: the job, the supplier by name
   (as the kit names them), a number, where it's at (`draft` "Not sent yet", `ordered`, `confirmed`, `cancelled`),
   whether they deliver and collect or we collect and bring it back, the day in at our warehouse and the day back,
   the lines (product and how many), their reference and notes for them. A second order to the same supplier for the
   job, while one stands, is refused, saying which.
2. **Made from the kit in one press.** The job's Kit tab has a Sub-hire card listing each supplier its kit hires from,
   what it needs from them and its order's state. **Make the order** fills the lines from the kit and the days from
   the days the kit is held. Where the kit changes after, the card says what differs, product by product, and
   **Make the order match the kit** puts it right; once it's gone to them it says to send it again.
3. **Numbers from the server.** "PO 0007", given as the order reaches the server, one after the last given
   (`subhire_numbers`), so none is given twice, not even one cancelled or taken away. A device shows "New order"
   until then.
4. **Prices travel apart.** What was agreed for each line, for the whole hire, is its own record,
   `subhireOrderCost`, sent only to devices sent money. Heads, who change kit, make and move orders on without
   prices; a change of lines from them keeps the prices each product had. Only those who see money say a price.
5. **Sent, confirmed, cancelled.** The office marks it ordered once they've sent it, and confirmed (with the
   supplier's reference) once the supplier says yes. One not sent can be taken away; one sent is cancelled instead,
   so its number stays told. Both are under More, in the loss tone, and ask first.
6. **The PDF, not an email.** `GET /api/subhire/:id/order.pdf` (needs `kit`) draws it on the letterhead as the quote
   is: who it's to, where it comes (our warehouse, or their yard when we collect), our job's name as our reference,
   the two days in a panel, the lines, and the prices and total only for whoever sees money. The app sends nothing:
   emailing it from the operations mailbox is left for after launch, behind a switch that's off.
7. **The agreed price as the hire-in cost.** On a quote line hiring in a product from a supplier the job has an
   order to, the cost fold offers "Use €640, agreed on PO 0001 to Murt Hire": the order's price shared by how many
   the line hires in. It's offered, not filled in, so a cost typed by hand isn't changed under anyone.
8. **Jobs and products that become one.** Merging jobs takes their orders to the job kept; combining products moves
   their lines on orders to the product kept, adding numbers and prices.

## Consequences

- The download of everything and the backups take the two new tables; the history says "Made an order to …",
  "Marked PO 0007 to … as ordered", "Cancelled …".
- Step 3 (booking their kit in at the warehouse, out and back with the job, and back to the supplier) builds on the
  standing order: what's expected, and when.
- Two jobs merged that each had an order to the same supplier keep both; the card shows the first and the office
  cancels the other.
