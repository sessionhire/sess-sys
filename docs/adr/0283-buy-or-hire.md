# ADR 0283: Buy or hire

- **Status:** accepted; a job's hire with no order is counted as a hire with no price agreed, by [ADR 0370](0370-kit-hired-in-is-never-counted-as-costing-nothing.md)
- **Date:** 12 December 2026
- **Asked for by:** Colly, idea B4 of the gap analysis of 6 December 2026 ("Go with 1 then 2": the shortage forecast,
  then the buy or sub-hire adviser; "Continue on with the others straight away after").
- **Builds on:** what each product has earned ([ADR 0249](0249-what-each-product-has-earned.md)), orders to suppliers
  ([ADR 0254](0254-orders-to-suppliers.md)), the shortage forecast ([ADR 0280](0280-the-shortage-forecast.md)), the
  purchase list ([ADR 0077](0077-the-purchase-list.md)).

## Context

Kit that is hired in again and again costs a phone call, a van run and a supplier's price each time. Whether to buy
our own was decided from memory. The app holds the answer: Current RMS marks the lines it sub-rented, the jobs here
say what they hire in, the orders to suppliers say what was agreed, and each product has a replacement value.

## Decision

1. **What we hired in** (`GET /api/hired-in`, `server/src/finance/hired-in.ts`, for whoever sees money): each
   product's hires from Current RMS's orders (hire lines marked as sub-rent, with what the client was charged for them,
   shared out as earnings are), the kit hired in on confirmed jobs here, and the orders to suppliers not cancelled (with
   what was agreed for each line). A job is counted once a product: the most pieces any of its hires says, every price
   added. A job here with an order linked to it in Current RMS is counted by the job here. Only ids and sums leave the
   server, as for earnings.
2. **What it cost us** is what was agreed on the app's orders. Before them only what the client was charged for the
   kit hired in is known, which is the most it can have cost us; it is said as that, and its payback as "at best".
3. **The advice** (`buyOrHire` in `shared/src/hired-in.ts`): how many to buy is the most hired in for one job in the
   last twelve months, or the most short ahead (ADR 0280), whichever is more. Their cost is the replacement value times
   that. A year's hiring in against that cost gives the months to pay back:
   - **Worth buying**: paid back within 12 months, from what we paid.
   - **Worth weighing up**: within 36 months, or within 12 only from what clients were charged, or hired in for six jobs
     or more in the year whatever it cost.
   - **Keep hiring in**: longer than that.
   - **Needs its value to compare**: no replacement value.
4. **Stock › Buy or hire** (`#stock/buy-or-hire`), beside Shortages, for whoever sees money, in the list page's order:
   search, Sort (most worth buying first, most often hired in, A to Z), Filter by advice, then a row a product hired in
   during the last 12 months or short ahead. **Ask to buy N** puts it on the purchase list with the reason, where it is
   agreed and bought as anything else; once there the row links to it instead.

## Consequences

- Running costs (storage, testing, wear) aren't in it: the app doesn't hold them. The advice is a pointer for the
  office, not a decision.
- The Current RMS history only gives what clients were charged for sub-rented kit, so most advice starts as "worth
  weighing up" until the app's own priced orders build a year.
