# ADR 0285: Consumables

- **Status:** accepted; combining two products carries the setting to the one kept, by [ADR 0386](0386-done-once-tried-again-and-asleep-while-nothing-waits.md)
- **Date:** 12 December 2026
- **Asked for by:** Colly, gap A12 of the gap analysis of 6 December 2026 ("Then hours on site and consumables";
  "Continue on with the others straight away after").
- **Builds on:** scanning kit out and back ([ADR 0017](0017-pick-lists-and-scanning-out-and-in.md)), kit still out after its job
  ([ADR 0031](0031-getting-kit-ready-and-back.md)), the purchase list ([ADR 0077](0077-the-purchase-list.md)), buy or hire
  ([ADR 0283](0283-buy-or-hire.md)).

## Context

Gaffer tape, batteries, haze fluid and gels go out with jobs and don't come back. The app treated them as hire kit:
what wasn't scanned back stayed "out" with the job for good, late, and kept off what was free, until someone counted the
shelf again. Nobody could see what was running low until a job went short. Competitors (Current RMS, HireHop, Rentman)
keep consumables as stock that is sold or used rather than hired.

## Decision

1. **A consumable** is a counted product marked as used up on jobs (`consumables`, one row a product), with the level
   to order more at, or none. Numbered kit can't be one: each item comes back or is reported missing. Marked or unmarked
   on the product's Items tab ("Used up on jobs"), by whoever runs the stock.
2. **What a job used** (`consumable_uses`): once a job's days are over, its Kit tab has "Used up on this job": each
   consumable that went out, what came back, and a box with what didn't come back already in it (Default Effect), with
   one press to settle it. Settled, it is no longer out with the job (the pick list, late kit and what's free all read
   it, on the device and the server alike), and it comes off the stock: the same press sends the stock's own change
   (`stock.set`) for where most of it is kept, as a count does.
3. **Stock › Consumables** (`#stock/consumables`, in More): every consumable, running low first, with what's in stock
   (counted, less what's out), what was used in the last 90 days and the level. Running low is amber, as someone has a
   call to make; one press asks to buy enough to be back over the level by what was used lately, on the purchase list.
   More shows how many are running low.
4. **Nothing contacts anyone, and nothing is charged.** What a job used is kept, so a quote or an invoice can charge for
   it once invoicing is decided.

## Consequences

- History says each change in words; the export carries both tables; erasure clears who settled a use; combining
  products moves a product's uses to the one kept.
- Charging for what was used, and a warning on the bell when something runs low, are left for later.
