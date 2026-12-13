# ADR 0291: Tasks that come round again, rounds before kit leaves, and what picks really take

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: "Automated tasks like pat tests, checking products and their certs can be
  included also", prioritised by "time until the cert runs out", with "time estimates for how long each item can
  take". Step 6 of six of the shared to-do list.
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), how long tasks take
  ([ADR 0288](0288-how-long-tasks-take.md)), Plan the work ([ADR 0289](0289-plan-the-work.md)) and scanning kit out
  ([ADR 0017](0017-pick-lists-and-scanning-out-and-in.md)).

## Context

Three things the list still got wrong. The regular jobs of a warehouse and an office (the first aid box, the van's
weekly look-over, the month's stock order) had to be written again each time. A round of tests said the day the
certificate ran out, though kit booked on a job that would be away on that day has to be tested before it leaves. And
the usual time for a pick was a guess nobody had checked, while the app holds the time of every scan.

## Decision

1. **A written task can repeat**: every day, week, two weeks or month, chosen where it is written. Claude's own tasks
   and the ones the app works out do not: those already come back by themselves.
2. **Ticked, a repeating task moves on rather than finishing.** Its day becomes the next one in its rhythm after the
   day it was ticked: a weekly task wanted Monday and done on Wednesday is next wanted the following Monday, so the
   rhythm holds and a late week isn't counted twice. With no day of its own it counts from the tick. A month ends on
   its last day when it has no such date.
3. **It comes off the plan and keeps who has it.** Next week's is to be planned again, by the same person unless
   someone gives it on.
4. **The tick can be put back.** The task keeps the day it was last done and the day it was wanted by then; "Undo" is
   on its row for the rest of that day and restores the day. The plan is not restored.
5. **The device says which day it ticked** (`on`), so a tick made with no signal late at night counts as that day
   when it is sent. An older app, and a freelancer's link, send none and the server takes today in Ireland.
6. **A round of tests is wanted before the kit leaves.** When a product is on a confirmed job whose kit is held from
   before the round falls due until after it, the round is needed the day before the kit is held, and says why:
   "Goes out on Winter Tour before it's due 9 Nov". Worked out on each device; nothing is kept.
7. **The app says what picks have really taken**, under Admin, Company, How long tasks take: the middle time for a kit
   line over the latest twelve picks, from the times items were scanned out. Gaps of more than twenty minutes are
   breaks and not counted; a pick of fewer than five products or under three minutes says nothing and is left out;
   there must be three picks to go on. One button sets the usual time for "Pick a job" to it.
8. **It is offered, never applied.** The office takes the learnt time or leaves it. And it is never about a person:
   a pick is a job's, whoever scanned, and nothing shows who was quick or slow.

## Consequences

- `tasks` gains `repeat`, `last_done_on` and `last_due_on`; `task.save` takes `repeat` and `task.done` takes `on`,
  both optional so an older app changes nothing. No new command.
- A repeating task never shows under "Ticked off this week": the history says each time it was done.
- Only picks are learnt from. Tests, repairs and de-prep have no pair of times as clean as a run of scans; they keep
  the times the office sets.
- A monthly task started on the 31st settles on the 28th after February. Simple, and said here.

## Considered

- **A new task for each time round.** Leaves a trail of rows and loses who has it and how long it takes; one task that
  moves on is what the list shows anyway.
- **Counting the next day from the tick.** A weekly task done two days late would drift two days every time.
- **Setting the usual pick time automatically.** A number that changes itself under a planner's feet is worse than one
  slightly off; the office presses the button when it wants it.
- **Timing each person.** Refused: it would turn a planning aid into a stopwatch on crew.
