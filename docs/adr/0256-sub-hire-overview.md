# ADR 0256: Stock › Sub-hire, the fourth step of sub-hire

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, as step 4 of the four chosen on 8 December ("Merge and finish remaining steps"): an overview
  of what's to order, due in, out, due back and late, and spend per supplier.
- **Builds on:** suppliers ([ADR 0253](0253-suppliers-for-sub-hire.md)), orders to suppliers
  ([ADR 0254](0254-orders-to-suppliers.md)), their kit in, out and back
  ([ADR 0255](0255-supplier-kit-in-out-and-back.md)), the list-page layout and its Views, sort and filter
  ([ADR 0099](0099-filter-and-sort-on-long-lists.md)).

## Context

Steps 1 to 3 put everything about a job's sub-hire on that job's Kit tab. Whoever runs the warehouse or the office
needs the other way round: across every job, what still has to be ordered, what's due in this week, what's out, and what
has to go back, and what's late, without opening each job.

## Decision

1. **One row a job a supplier.** `subhireRows` works out, from the device's own view, where each job's hire from each
   supplier is at: **To order** (no order, or one not sent), **To confirm** (ordered), **Due in** (confirmed, nothing in
   yet), **With us** (in, not gone out), **Out with the job**, **Due back to them**, **Done**. Each has the day it's
   due by (the job's first day; the order's day in; the job's first day; its last day; the day back) and is late once
   that day has passed. A job that's over, or not going ahead, with nothing ordered isn't listed: there's nothing to do.
2. **A list page, as every other.** Stock › Sub-hire (`#stock/subhire`) has the find box, sort (soonest due first,
   supplier, job) and a filter on where it's at, opening on **Still to do**, with **Late** as a choice. Each row says
   the supplier and PO, the job and what's hired, when it's due, and anything short or damaged, and goes to the job's
   Kit tab, where each step is done. The figure above the list counts each stage and what's late.
3. **Late counted on Stock's row.** The Sub-hire link counts what's late, for whoever runs the stock, as Testing and
   Repairs count theirs.
4. **Spend for money only.** Whoever sees money also has **Spend with each supplier**: what was agreed on orders not
   cancelled whose kit comes in from twelve months ago on, each supplier with its orders and any lines with no price yet.

## Consequences

- Nothing new is stored: the overview reads the orders and kit lines a device already has.
- A supplier's own page could show the same rows for that supplier later; nobody has asked yet.
