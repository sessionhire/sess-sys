# ADR 0281: Hire in from the shortage forecast

- **Status:** accepted
- **Date:** 12 December 2026
- **Asked for by:** Colly, step 2 of the shortage forecast ("Merge PR 625 and start step 2").
- **Builds on:** the shortage forecast ([ADR 0280](0280-the-shortage-forecast.md)), suppliers
  ([ADR 0253](0253-suppliers-for-sub-hire.md)), sub-hire over several shows ([ADR 0258](0258-sub-hire-over-several-shows.md)).

## Context

Step 1 said what to hire in and by when, but hiring it meant opening each job's Kit tab and working out how many of the
shortage was each job's. The day to order by also took a week's notice for every supplier.

## Decision

1. **Days' notice on a supplier** (`suppliers.notice_days`, sub-hire migration 5): empty for the usual week, 0 to 90
   days. An older app that leaves it out keeps what was there. The forecast takes, for each product, who we last hired
   it from (the latest job's kit or sub-hire over several shows naming one) and orders by their notice.
2. **Hire N in…** on each row short with jobs holding their kit, for whoever may change kit. It asks who from, filled
   with who we last hired it from, and how:
   - **On the jobs' kit**: how much more each job's line subhires so no day is short. On the worst day the job booked
     to start last takes as much as it can, then the next worst day, until none is short (`cover` in
     `shared/src/sync/shortages.ts`): so our own kit goes to the jobs first in, and no more is hired than the worst
     day needs. Each line gets the supplier, unless it already subhires some from someone else, who keeps it. Undo
     puts every line back. Each job's order to the supplier then follows from its Kit tab, as before.
   - **One sub-hire for the jobs**, offered when more than one job holds it on its short days, and chosen first when
     its short days are within a fortnight: a draft sub-hire over several shows from the first short day to the last,
     for the most short, opened on its page to send. It counts as ours once it's marked as ordered (ADR 0258).
3. **A draft that would cover it** is named on the row with a link: it counts once it's marked as ordered.

## Consequences

- A single short day on two jobs makes a one-day sub-hire; its days can be changed on its page before it's sent.
- Nothing is sent to a supplier from here; orders are sent as before.
