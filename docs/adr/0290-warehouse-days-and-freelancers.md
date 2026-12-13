# ADR 0290: Tasks on warehouse days, and for the freelancers booked on them

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: a to-do list for "warehouse staff and freelancers booked on warehouse
  days". Step 5 of six of the shared to-do list.
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), Plan the work
  ([ADR 0289](0289-plan-the-work.md)), travel and warehouse days ([ADR 0174](0174-travel-and-warehouse-days.md)) and
  freelancers' own links ([ADR 0114](0114-freelancer-links-remember-phones.md)).

## Context

Tasks were for staff, who sign in. A freelancer in for a prep day was told what to do by word of mouth, and the list
had no way to show their part of the day or hear that it was done. Freelancers have no sign-in: they have their link.

## Decision

1. **A freelancer can be given tasks on a day they're booked in the warehouse**, and no other: an accepted or
   confirmed booking on a phase named Warehouse (ADR 0174). `task.plan` checks the day; `task.give` and `task.save`
   with no day need a warehouse day of theirs still to come. A job's own tasks stay with staff.
2. **They have a row on Plan the work the weeks they're in**, under the staff, open on the days they're booked and
   closed ("Not booked") on the rest. Staff booked on a job's warehouse day keep that day for the list: they are in the
   warehouse.
3. **Their link shows "Your tasks"**: every written task they have, and a worked-out one (a repair, a round of tests)
   from its planned day until the day after, under what it was called when planned. Each has what it is, the day, the
   job, how long, and Done. Offered on their page, never sent.
4. **Done is one press, and means what it can.** A written task is ticked, by them. One the app works out is marked as
   said done: the list shows "Fred says this is done. Record it to close it." and it goes when staff record the work,
   as always. Freelancers do not scan or record from their link (Colly was asked; this is the cautious default).
5. **Only what is theirs.** The link's Done is refused for a task that isn't that person's.
6. **Home's Warehouse view opens with the warehouse's tasks for today**: late, wanted today or planned for today,
   about the warehouse, tests and vehicles, whoever has them, with what they come to in time.
7. **Staff take what nobody has** from the list with one press; that came with step 1 and stands.

## Consequences

- No new table or command: `task.done` takes a worked-out task from a link, and the planner's working-out learns
  about warehouse days. One new page block and one route on the link.
- A warehouse day is known by its phase's name, as ADR 0174 decided. A prep day called something else gives the
  freelancer no row; the refusal says to book them for a warehouse day.
- A freelancer's page doesn't know when a worked-out task was recorded, so it drops off their page the day after its
  planned day.
