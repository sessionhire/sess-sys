# ADR 0288: How long tasks take

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: "Needs to have time estimates for how long each item can take", so the
  work can be shared out "in a planner style view". Step 3 of six of the shared to-do list.
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)) and Claude's tasks on it
  ([ADR 0287](0287-claudes-questions-and-follow-ups-as-tasks.md)).

## Context

The list said what to do and by when, not how much work it was. Nobody could see whether a day's rows were an hour or
a day, and a planner needs a size for every task. Asking for an estimate on every row would mean nobody fills them in:
most rows are worked out by the app and never opened as a form.

## Decision

1. **Every row has an estimate, and most are never typed.** Each kind of work has a usual time in minutes
   (`shared/src/task-times.ts`): a written task 15, a quote 45, booking crew 30, a repair 30, and so on.
2. **A kind that grows with the job is a time for each one.** Picking, checking in and de-prep are minutes a kit line
   on the job; a round of tests is minutes an item; answers, timesheets, leave and applications are minutes each. Such
   a row is never said to take less than its kind's least, nor more than 16 hours.
3. **The office sets the usual times** under Admin › Company › To do › How long tasks take (`todo.times`, the settings
   ability). Only the kinds it changes are kept, so the rest follow the app's own if those are improved.
4. **Anyone planning the work says how long one task takes** from the row's More menu (`task.time`), or on a written
   task's form. It is kept on the task (`tasks.minutes`); for a worked-out row it is kept beside who has it and the
   mark, under the row's id. "The usual" puts it back. Staff crew say it of their own tasks.
5. **Shown quietly, added up plainly.** The estimate is at the end of the row's reason line; each part of the list
   (Late, Today, Tomorrow…) says what its open rows come to. No colour: an estimate is not a warning.

## Consequences

- Two commands (`todo.times`, `task.time`), one column on `tasks`, one on `settings`. `task.save` takes `minutes`, and
  leaves the time alone when an older version of the app does not send it.
- The usual times are starting points written without the company's own figures. Step 6 learns picking's from the
  scans; until then the office corrects them under Admin.
- Step 4 sets these against the hours each person has in a day.
