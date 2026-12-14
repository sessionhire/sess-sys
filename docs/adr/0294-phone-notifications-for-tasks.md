# ADR 0294: Phone notifications for tasks

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026: "Yes start work on those", of the three things the to-do list left out,
  and "Go ahead with the next step please".
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), the bell for a task given
  ([ADR 0289](0289-plan-the-work.md)), and phone notifications
  ([ADR 0267](0267-phone-notifications-when-a-stage-is-given.md), ADR 0270).

## Context

A job's stage given to someone goes to their phone. A task on the to-do list given to someone was only in the bell,
which they see when they next open the app. The sender was built around jobs.

## Decision

1. **A task given to someone goes to their phones and browsers**, the same three ways as a job's stage (the iPhone
   app, the Android app, a browser's own push), under the same switch (Admin › Connections › Phone notifications),
   which stays off until launch. No new switch.
2. **It says what the bell says**: "Yours now", then the task, and the day it is planned for if it has one. Tapping
   it opens their to-do list.
3. **Tasks given close together are one notification**: "3 tasks on your to-do list: Fix 2 × SM58, Count the cables
   and 1 more". It goes once nothing more has been given for fifteen seconds, so planning a morning's work for
   someone buzzes once.
4. **Only what is still theirs and still to do.** A task given on, taken back, ticked off or dismissed in those
   seconds isn't sent. Never to whoever gave it: taking a task yourself is your own change.
5. **A job's own task is not sent twice.** It is given on its job, which already sends "Yours now: Quoting on…".
6. **Written down as dealt with, sent or not**, as a job's hand-over is, so none goes twice and none goes out late
   when the switch is turned on.

## Left out

- A task put on a day, or moved to another, with no change of owner: the bell says it; a phone doesn't.
- A task taken from someone: the bell says it.
- Freelancers: they have no account on a phone app, so their link's page is where they see their tasks.
