# ADR 0258: A sub-hire over several shows, counted as our stock for its days

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, after the four steps of sub-hire: "Can we create a sub hire fresh from the sub hires screen
  (new sub hire)? It happens sometimes that we get in a sub hire for a longer period that works over a few shows so it
  isn't particularly assigned to one." Of three ways offered, Colly chose **Treat it as our stock for its dates**.
- **Builds on:** orders to suppliers ([ADR 0254](0254-orders-to-suppliers.md)), their kit in, out and back
  ([ADR 0255](0255-supplier-kit-in-out-and-back.md)), Stock › Sub-hire ([ADR 0256](0256-sub-hire-overview.md)), kit
  shortages ([ADR 0014](0014-kit-on-jobs.md)).

## Context

Every order to a supplier belonged to one job, made from that job's subhired kit. Sometimes kit comes in for weeks and
goes out on whichever shows fall in that time. Tying it to one job would leave the others short, and splitting it would
mean orders the supplier never sees.

## Decision

1. **An order with no job.** `subhireOrder.projectId` may be null: a sub-hire over several shows, made from **New
   sub-hire** on Stock › Sub-hire. It says who from (any name, suggested from the suppliers), how it gets here, what
   (products added one by one, with prices for whoever sees money) and **both** days: the server and the form refuse
   one without the day in and the day back, and a change can move them but not clear them. Any number can stand to one
   supplier: the one-order-a-supplier-a-job rule is for jobs. It's numbered, printed (its own PO number as our
   reference), sent, confirmed, cancelled and taken away like any order.
2. **Ours for its days.** Once it's marked as ordered, and until it's cancelled or all gone back, its kit counts as
   ours from the day in to the day back, product by product: what came in less what went back once any has come in,
   what was ordered until then. Kit availability adds it to what we own on each of those days, so a job in them isn't
   short for it, and a job outside them is. Worked out on each device with the rest of the kit (`hiredIn`).
3. **Says whose it is.** A job's kit line says "4 hired in from Murt Hire on PO 0012 count as ours". On the pick list,
   a product with some hired in says up to how many are the supplier's and when they go back, and can be counted out
   and back with ours, as theirs carry their labels, not ours.
4. **Out and back with the jobs, not the order.** Booking in and back to the supplier are on the order, as for a job's;
   out with a job and back from it are refused on it, since each job's pick list counts them with our own kit.
5. **Its own page.** `#stock/subhire/<id>` has the order's card (confirm, book in, back to the supplier, the PDF,
   change, cancel) and **Jobs in its days**: the jobs going ahead or pencilled in whose kit has its products, with how
   many. On Stock › Sub-hire its row says **Several shows**, **With us** until its day back, then **Due back to them**,
   and goes to its page.

## Consequences

- Sub-hire migration 4 lets `project_id` be null and checks that such an order has both days.
- The pick list counts theirs out as counted kit, with ours. Which job had which of theirs isn't kept on the order: the
  jobs' own pick lists hold that.
- A draft doesn't count: the office marks it as ordered once it's gone to the supplier.
