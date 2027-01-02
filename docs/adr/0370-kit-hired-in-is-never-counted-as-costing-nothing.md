# ADR 0370: Kit hired in is never counted as costing nothing

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 23).
- **Amends:** [ADR 0348](0348-no-money-missed.md) (point 6, a job's margin takes off only what was agreed with suppliers;
  point 5, Buy or hire; and "Left out", guessing a price for an order line that has none) and
  [ADR 0283](0283-buy-or-hire.md) (a job's own hire was counted with no cost until an order priced it).
- **Builds on:** [ADR 0254](0254-orders-to-suppliers.md) (orders to suppliers) and the quote's own "Costs us" on a line.

## Context

A job's margin took off what was agreed on its orders to suppliers, and nothing else for kit hired in. Most hires are on a
job's kit list, and on its quote, days or weeks before an order to the supplier has a price on it, and some never get an
order here at all. Until then the hire counted as costing nothing. A job that hired in half its lights read as the best
margin on the list, at the time the margin is looked at most: when the quote is being written and agreed.

The quote often already says what the hire costs. A line hired in carries "Costs us" when the office fills it in, and the
quote's own expected margin uses it. Margin by job did not.

Buy or hire had the same gap from the other side. A confirmed job's hire with no order was counted as a job and as units,
with no cost and nothing said, so a product hired in often with no orders made here read as hired in for nothing.

## Decision

1. **Until a supplier's price is agreed, the quote's own cost stands in.** For each product the job hires in, where no
   order line carries a price, the margin takes off what the quote that stands says it costs us: the "Costs us" of its
   lines for that product that are hired in. It is counted once a product, and only on a job that is going ahead.
2. **An agreed price takes its place.** Once any order line for that product on the job has a price, only what is agreed
   is counted for it, as before. A job that is cancelled or lost owes only what was agreed.
3. **What stands in is said as such.** Margin by job says under the figure "from the quote, no price agreed yet", or how
   much of it is. The quote's own line says "of kit hired in at this quote's own cost, with no price agreed yet", apart
   from what is agreed with suppliers.
4. **What can't be counted is counted out loud.** An order line with no price and no cost on the quote is said as before,
   "with no price agreed". Kit hired in with no order and no cost on the quote is new to the list: "1 product hired in
   with no order or cost", and on the quote "so it isn't taken off".
5. **Buy or hire counts a job's hire with no order as a hire with no price agreed**, like an order line with none, and
   sets it against what the job's accepted quote charged the client for the part hired in: the most it can have cost
   (ADR 0348, point 5). With no quote to go by it says so: "1 hire has no price agreed yet, and no quote charged for it,
   so what hiring it in cost isn't known." "Worth buying" is still said only on what we know we paid.
6. **The words under Margin by job say what is in it.** They said staff and sub-hire weren't; sub-hire has been since
   ADR 0348.

## Left out

- Guessing a cost where the quote has none. The hire is counted, not priced.
- Stopping a quote being sent with a hired-in line that has no cost.
- A supplier's price list. What a supplier usually charges for a product isn't kept anywhere yet.

## Consequences

- A job's margin falls the day this goes live wherever its quote says a hire costs something and no price is agreed yet.
  That is the figure it should have read.
- When a supplier's price is agreed the margin moves from the quote's cost to the agreed one. The two are said apart so
  the move can be seen.
- On the live data of 2 January 2027 one job hires in one product, with no order and no cost on its quote, so that job
  gains a line saying so and no margin changes.
- Nothing is stored and no schema changes: the margin is worked out on each device from the quote, the kit and the
  orders it already holds, and Buy or hire's sums on the server when asked.
