# ADR 0348: No money missed between the quote, the kit and the margin

- **Status:** accepted; points 5 and 6 now also count kit hired in with no price agreed, by [ADR 0370](0370-kit-hired-in-is-never-counted-as-costing-nothing.md)
- **Date:** 31 December 2026
- **Asked for by:** Colly, 30 December 2026: "work through all the audit findings", of the audit of 22 December 2026. These are its findings 9 to 14.
- **Builds on:** [ADR 0126](0126-the-quote-is-the-job-s-plan.md) (the quote is the job's plan), [ADR 0254](0254-orders-to-suppliers.md) (orders to suppliers),
  [ADR 0283](0283-buy-or-hire.md) (buy or hire) and [ADR 0201](0201-delivery-and-collection-on-every-quote.md) (delivery prices).

## Context

Six places where money could be missed or misread, each small on its own:

- The Send step said a quote goes "with your terms and how to pay", and the client ticked "this quote and its terms", with neither set.
- Nothing questioned a delivery dearer than the job, or a venue pinned in another country.
- A hire on a quote line reached the job only with kit the job hadn't got, so the job read short and the hire was typed twice.
- On an order to a supplier each price box fell under the next product's name.
- Once one hire had an agreed price, Buy or hire counted only the hires that had one.
- Margin by job left out what suppliers are paid.

## Decision

1. **Terms and a way to pay are named only when there are some.** The client's page says "and its terms" when there are terms on it. The Send
   section says what's missing, with the way to Admin for those who can set it. It doesn't stop a send: it's the same for every quote until Admin
   has them, and a question asked every time is soon pressed through.
2. **A price or a pin that looks wrong is one of the things to check first.** More than 450 km by road (further than anywhere on the island is
   from Dublin), or a delivery that comes to more than everything else on the quote. Each opens the line it's about. Admin works its delivery
   prices through as they're typed, at 20, 200 and 400 km, so a price a km ten times too much reads as a sum nobody would charge.
3. **A quote's hire is carried to kit the job already has** (`hiresFromQuote`). Kit the quote put on takes it by itself while the job is pencilled
   in. Kit put on by hand is offered it, in one press, on the Kit tab. Only ever more, as with the kit itself, and never onto a line hired from
   somebody else.
4. **The order's price is on its product's line.** The form that counts kit in and back has columns of its own (`.subhire-count`).
5. **Buy or hire counts every hire:** what we paid where a price was agreed, and what the client was charged for the rest, which is the most those
   can have cost. "Worth buying" is still said only on what we know we paid.
6. **A job's margin takes off what was agreed with suppliers:** every priced line of its orders that aren't cancelled. Lines with no price yet are
   said beside it, since the margin can't count them.

## Left out

- Stopping a send for missing terms. See 1.
- Guessing a price for an order line that has none: the margin says how many there are.
- A hire taken off a quote isn't taken off the kit. The kit list is the warehouse's once it's there.

## Consequences

Margin by job has a Sub-hire column and its last column is "What's left". A job with orders and no quote is listed there. The quote's own margin
line says "after freelancers and sub-hire" when the job has orders.
