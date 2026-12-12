# ADR 0280: The shortage forecast

- **Status:** accepted
- **Date:** 12 December 2026
- **Asked for by:** Colly, picking idea B5 of the gap analysis of 6 December 2026 ("Go with 1 then 2"): warn weeks
  ahead when booked jobs need more of a product than we own, so kit can be sub-hired in good time. Offered in three
  steps (the forecast, sub-hire from it in one press, warned in time on the bell); this is step 1.
- **Builds on:** kit on jobs and what's short ([ADR 0014](0014-kit-on-jobs.md)), days to get kit ready and back
  ([ADR 0031](0031-getting-kit-ready-and-back.md)), a sent quote holding its kit ([ADR 0183](0183-the-quote-questions-answered.md)),
  sub-hire over several shows ([ADR 0258](0258-sub-hire-over-several-shows.md)), Stock › Sub-hire
  ([ADR 0256](0256-sub-hire-overview.md)).

## Context

The Kit tab and Stock's Kit short card already say when a job's line is short, line by line. That answers "is this
job all right?", not "what do I have to hire in, and by when?". Two jobs on the same days each read short by the gap
between them, and nothing says how many to order in all, or that the day to ring the supplier has come.

## Decision

1. **Stock › Shortages** (`#stock/shortages`, in Stock's row beside Sub-hire): one row for each product that is short
   on some day from today on, worked out across all its jobs at once. Each day, what the jobs holding their kit need
   of our own (confirmed jobs and quotes sent, ADR 0183; what's subhired on a line already left out) is set against what
   we have fit to go out, plus what's hired in over several shows on that day (ADR 0258). The most short on any day is
   the number to hire in.
2. **A day to order by**: the first day it's short, less the notice a supplier needs, a week for now (step 2 lets a
   supplier say otherwise). Rows are grouped **Order now** (the day has come or passed, said in the warning colour),
   **Order in the next fortnight**, **Later**, and **Only if enquiries go ahead** for products that are short only if
   the enquiries and let-go quotes pencilled in on the same days go ahead.
3. **The weeks ahead under each row**: twelve cells, this week first, each the most short on a day that week. Short
   is the warning colour with its number; what only enquiries would make short is dashed in the not-yet grey; enough is
   quiet (charts.md). The words above it say the same, so the strip is for the eye, and it is read out as one sentence.
4. **The jobs on its short days**, folded under each row, each with how many it has out, from which day and its
   status, each going to its Kit tab, where kit is hired in today.
5. **Counted on Stock's row**: how many are to order now, for whoever runs the stock; the Kit short card links to it.
6. Search by product or job, sort by soonest to order, most short or name, and filter by when to order and by
   department, as every list does.

Worked out on each device from the kit it already has (`shortages()` in `shared/src/sync/shortages.ts`); nothing is
stored and the server is unchanged.

## Consequences

- The number is how many to hire in on the worst day, not the sum of each line's shortfall.
- A product short on several separate runs of days reads as one row with its first and worst day; the strip shows the
  runs. Splitting it into an order a run is step 2's work.
- Kit late back or not fit to go out is already taken off what we have (ADR 0018, 0031), so it shows here too.
- Nothing is sent to anyone.
