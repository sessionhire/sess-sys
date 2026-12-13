# ADR 0289: Plan the work

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: "a central section for director and office staff, heads of, to assign
  these to various staff in a planner style view". Step 4 of six of the shared to-do list.
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), how long tasks take
  ([ADR 0288](0288-how-long-tasks-take.md)), a job's own tasks ([ADR 0073](0073-a-jobs-steps-and-who-has-each.md)) and the bell.

## Context

The list says what wants doing, by when and how long it takes. Sharing it out was one row at a time: a name on each,
with no way to see whether one person's Tuesday held two hours or twelve, or that someone was away.

## Decision

1. **A task has a day it's planned for, beside the day it's needed.** `tasks.plan_on`, set with `task.plan`. The plan
   is when someone means to do it; the needed-by day stays the deadline. On the list a planned row moves forward to
   its day (never past the day it's needed) and says "Planned Tue 15 Dec".
2. **Home › Plan the work** (`#home/plan`, a third page on Home's row, for the office, the heads and the directors):
   people down the side, the week's days across. Each day says what's on it against the hours its person has, as
   words and a line that fills, and goes burnt orange when it's over.
3. **The working day is 8 hours until the office says otherwise**, of everyone or of one person, under Admin ›
   Company › The working day (`todo.hours`). A person set to none takes no tasks and has no row.
4. **A day says why there is no room**: a weekend, a public holiday, a day marked away (leave included), a day booked
   on a job. Read from what the crew planner already works out. Nothing stops a task going there; the day says so.
5. **One way to move a task, the same with a thumb, a mouse and the keys.** Press it to pick it up; every open day
   offers "Put here"; press the day. What's picked up stays in a bar at the foot with the rest (take it off the plan,
   open it, put it down), and Esc puts it down. A mouse can drag instead. Drag alone was not chosen: it fails on a
   phone that scrolls and has no keyboard form.
6. **Putting a task on someone's day gives it to them in the same change.** A job's own task is still given on its job
   (`jobStep.set`), so the job, the Board and the plan agree; it then takes its day.
7. **A plan gone by with the task open puts it back under To plan**, saying when it was planned. Nothing is silently
   carried to today.
8. **The bell tells whoever has it**: "Yours now: Fix 2 × SM58, planned for Tue 15 Dec", "Planned for Wed 16 Dec:
   Pick Harbour Lights", "… is with Sean now". Read from the history, as a job's hand-over is. A worked-out task keeps
   what the device called it when it was given or planned, since the server can't work the words out.
9. **Staff crew plan their own day** from a row's More menu on the list, and can take one nobody has with a day. They
   are not sent the planner.
10. **On a phone or a tablet the week is a day at a time**, chosen from a row of days, so nothing scrolls sideways or
    inside the page.

## Consequences

- Two commands (`task.plan`, `todo.hours`), one column on `tasks`, one on `settings`; `task.give` and `task.plan`
  take what the task was called.
- The bell is inside the app. Nothing is pushed to a phone for a task yet: that sender is built around jobs, and
  nothing is to contact anyone before launch. It can follow once the switch is on.
- Hours are for weekdays; a weekend is a day off for everyone. Rotas that differ by weekday are not modelled.
- Freelancers booked for a warehouse day have no row yet: step 5.
