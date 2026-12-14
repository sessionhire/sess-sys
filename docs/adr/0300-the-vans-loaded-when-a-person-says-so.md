# ADR 0300: The van's loaded when a person says so

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026: "Go with step 3, Van's loaded" of the missing-kit plan ("the close on
  Going out, so a part-counted load is finished or its gaps are said").
- **Builds on:** pick lists (ADR 0017, ADR 0072, ADR 0140), a task's tick with a name (ADR 0073),
  [ADR 0296](0296-check-back-against-the-jobs-kit.md) (kit never counted out is answered at the check back) and
  [ADR 0298](0298-a-check-back-is-finished-by-a-person.md) (the same close at the other end).

## Context

A pick list had no last step. Going out read "13 of 16 out" whether the picker was half way through or the van had
left an hour ago, so a load part counted looked the same as one still being picked. Nobody said "that's the load",
no name went with it, and the three lines not counted were only found at the check back, days later, by someone who
wasn't there. Live shows it: of seven past jobs with kit, four had no count out at all.

## Decision

1. **Van's loaded**, on the pick list's Going out, under the total, once anything has been counted out.
   - Everything counted: "Everything is counted out. Saying the van's loaded puts your name to the load." and the
     one filled button, **Van's loaded**.
   - Part counted: "3 not counted out. Count them out, or say the van's loaded without them:", the lines it would
     leave without (each product and how many, six at most, then "and N more lines"), and a plain button,
     **Van's loaded without these 3**. Plain, not filled, because counting them out is still the better next thing.
2. **It is the job's Picked and loaded task, ticked.** The press is `jobStep.set` on that task with the person and
   the time, as a tick by hand always was: no new record, and a tick given on the job page means the same thing.
   After, it reads "Van loaded by Aoife, Mon 14 Dec, without 3 of the pick list:" with the lines, and **Reopen the
   load** for a slip. The task's own line on the job and the pick list's dock say the same.
3. **The gap is read live.** What a load left without is the pick list's need less what has been counted out, now.
   Kit counted out after the press (a second run) closes the gap and the load stays said.
4. **A full count is still done by the records.** With everything counted out the task is done whether or not
   anyone pressed, as before: the press there adds the name, it doesn't hold the job up.
5. **The check back hears it.** While lines are still to answer after the job, Coming back adds "The van was loaded
   without 3 of the pick list, Aoife said", the likeliest answer for kit never counted out: it didn't go.

## What it doesn't do

- It doesn't write "didn't go" for the gaps. What stayed is still answered at the check back, by whoever sees the
  shelf, because a second run or a late count can change it.
- It doesn't stop a van leaving. A scan records what happened; so does this.
- A reason for each gap (can't find it, broken, swapped) is the warehouse-losses step of the plan, not this one.

## Consequences

- A load part counted and said loaded is done, so the job's Next moves on; the gap stays on the pick list and at
  the check back.
- Whoever may tick a job's tasks may say it. Someone who can't sees the gaps on the list as before.
