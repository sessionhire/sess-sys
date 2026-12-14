# ADR 0292: Dismissing a task that doesn't need doing

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: "Can you add a dismiss for tasks that don't need to be done. Available
  to director and office staff".
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), what Claude raises
  ([ADR 0287](0287-claudes-questions-and-follow-ups-as-tasks.md)) and Plan the work
  ([ADR 0289](0289-plan-the-work.md)).

## Context

Most of the list is worked out by the app: a job's own tasks, tests coming due, repairs, certificates, Claude's
follow-ups. Some of it will never be done and doesn't need to be: a follow-up the client already answered by phone,
a test round for kit about to be sold, a job task that doesn't apply this time. A written task could be removed by
whoever wrote it; a worked-out one could only be ticked by recording work that was never going to happen, so it sat
on the list, in the counts and on the planner's tray for good.

## Decision

1. **A task can be dismissed**: any written task, anything Claude raised, and anything the app works out, a job's own
   tasks included. It is one press under the row's More menu, with no reason asked.
2. **Only the office and the directors dismiss**, and only they bring one back. Heads, staff crew and freelancers are
   refused by the server as well as not offered it. While roles are off, anyone can, as with everything else.
3. **Dismissed is off everyone's list**, the counts on Home, the planner and a freelancer's own link. It isn't ticked:
   it doesn't appear under Ticked off this week, and nobody is credited with doing it.
4. **It is kept, not deleted**, with when and by whom, and everything else about it (who had it, its day, its time)
   stays as it was. Undo sits under the list straight after; later, Dismissed at the foot of the list shows each one
   with Bring back. A worked-out task is listed there for as long as it would still be on the list; a written one for
   30 days, after which it is kept but off the screen.
5. **For a worked-out task the dismissal holds for that one time.** Its id carries the occurrence (this month's
   round, this certificate's expiry, this repair), so the next one is a new task.
6. **A job's own task dismissed is off the to-do list only.** The job's page and the Board still show it, since they
   say where the job is; dismissing never moves a job on.
7. **A dismissed worked-out task is sent to every member of staff**, whoever had it, because each device works the
   row out for itself and has to know to leave it off. It carries only what it was called.

## Consequences

- One new command, `task.dismiss`, and two columns on the kept tasks. The list on a device and the server agree with
  no signal, as for every other change to a task.
- Nobody is told when a task they had is dismissed; it is simply gone from their list. If that turns out to surprise
  people, the bell can say so.
  Since 14 December 2026 the bell does: [ADR 0297](0297-the-bell-says-a-task-was-dismissed.md).
- A written task dismissed more than 30 days ago can't be brought back from the screen. It is still in the history
  and the export.

## Design

The one job of the To do view is unchanged: say what to do next. Dismiss serves it by taking away what will never be
done, which otherwise trains people to skim past rows (banner blindness). It is a rare action that loses something
from view, so it sits under More, not on the row, and it is undone in one press (Loss Aversion: people only use a
"get rid of it" action freely when they can see the way back). No confirmation is asked, as the undo is the safer
guard for a slip. No departure from the design system. Left open, rated 2: the Dismissed fold shows only on To do, so
someone on the planner has to come here to bring one back.
