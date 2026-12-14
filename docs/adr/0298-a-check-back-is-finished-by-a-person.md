# ADR 0298: A check back is finished by a person

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026: "Go with step 2" of the missing-kit plan ("A Finish check back button
  records who checked the kit in and when, and the job is not taken as done until someone has"), and again from the
  flows review the same day ("Checking kit back in can be left half done").
- **Builds on:** [ADR 0296](0296-check-back-against-the-jobs-kit.md) (every kit line is answered), the Back in task
  and "Taken as done" (ADR 0109, ADR 0140), a task's tick with a name (ADR 0073).

## Context

Since ADR 0296 every line on a job's kit has an answer to give at the check back. Two things still let a loss slip.
The app ticked Back in itself the moment the last line was answered, so nobody ever said "I checked this in" and no
name went with it. And a job whose kit nobody answered at all was taken as done fourteen days after it ended, so the
half-done check back closed itself quietly.

## Decision

1. **Finish check back**, on the pick list's Coming back, under the total. While lines are open after the job it
   says how many are still to answer. Once every line is answered it says so, with how many are missing, and shows the
   one filled button. Pressing it ticks the job's Back in task with the person's name and the time (`jobStep.set`,
   as a tick by hand always did): no new record. After, it reads "Checked back in by Aoife, Mon 14 Dec", with
   **Reopen the check back** for a slip.
2. **Back in is never done by the app for a job with kit to check.** With every line answered it reads "All back:
   finish the check back" (or "All back but N missing: …"), and the job's Next says Finish check back. A job with no
   kit, or whose kit all stayed, has nothing to finish, as before.
3. **Not taken as done until then.** The fourteen-day rule (ADR 0109) now holds only for a job with no kit to check,
   or one whose Back in carries a tick. A job with kit stays in Back, on Home's and Stock's lists of kit to check back
   in, until someone finishes it. Past thirty days it is folded under Long overdue as before, where "It's all back"
   answers and finishes it in one confirmed press.
4. **A tick by hand on the job page still counts**, with its name, for the job checked in some other way.
5. **No cut-over date.** Live has seven past confirmed jobs with kit, so the old jobs this brings back into Back are
   few, and each is one that was never checked.

## Consequences

- Jobs whose kit nobody scans stay in Back until someone says the kit is in. That is the point, and it is one press
  from the Long overdue fold for the ones truly long gone.
- Who finished it is the task's tick, so the job's history, the task's line and the lists all read the one record.

## Left out

- Stopping the job page's "Mark it done" while lines are open: it is the way out for a job checked in by other means.
- Closing the pick going out (step 3), following up what is missing (step 4, next), warehouse losses (step 5), the
  crew chief's load-out check (step 6).
