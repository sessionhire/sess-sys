# ADR 0293: Tasks from purchases, sub-hire and vans

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 13 December 2026, in the first ask for the list ("pick lists, van jobs…"), and 14 December
  2026: "Yes start work on those", of the three things the list left out.
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), the purchase list
  ([ADR 0077](0077-the-purchase-list.md)), Stock › Sub-hire ([ADR 0256](0256-sub-hire-overview.md)) and vehicles on jobs
  ([ADR 0047](0047-vans-and-drivers.md)).

## Context

The list is worked out from what the app knows, and three things it knows were left off it: what people asked to be
bought, kit hired in from other companies, and vans booked on jobs. Each already has its own page saying what is
outstanding, so someone had to remember to look at three more pages.

## Decision

1. **A purchase asked for is a task to decide on it; one agreed is a task to order it.** Once ordered it is on its
   way and nobody's task. Offered to whoever can say where a purchase is at (the office, heads and directors).
2. **A job's hire from a supplier is a task for each thing still to do**: order it, get it confirmed, book it in,
   send it back. With us and out with the job are not tasks. To order is wanted three days before the kit is due in,
   to confirm two days before, the others on the day. Not ordered or confirmed with the kit due tomorrow on a job
   going ahead is marked as stopping the job. A sub-hire over several shows has the same tasks with no job.
3. **A van booked on a job is up to three tasks**: a driver to find, wanted the day before it leaves; a booking that
   can't go as it stands (a clash, a check run out), marked as stopping a job going ahead; and the run itself, on the
   day it leaves, with the time when the app knows it.
4. **The run is its driver's task.** It can be given to someone else on the list like any other, which changes who
   has the task, not who is down as the driver. A driver sees their own run whatever their role.
5. **They are worked-out tasks like the rest**: they close when the work is recorded where it always was, and can be
   given, planned, timed, marked to do first and dismissed. Each has a usual time under Admin.
6. **A new kind in the filter**: "Buying and hiring in", beside Vehicles.

## Consequences

- Nothing new is kept: three more readings of records the devices already hold.
- A run handed back to nobody goes back to its driver, since the booking still names them.
- The run's usual time is one figure (an hour), not the drive the map gives; whoever plans can say how long one takes.

## Design

The one job of the To do view is unchanged: say what to do next, in one place. This closes three gaps where the
answer was on another page (recognition rather than recall). Each row says why now in the list's own words ("Due in
Thu 17 Dec", "Leaves today at 07:30"), and opens the page where the work is done. No departure from the design
system; the new kind takes the system's case icon.
