# ADR 0286: The shared to-do list

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: "a proper to do list for directors/office staff/warehouse staff and
  freelancers booked on warehouse days ... of all the admin/prep tasks that are generated", with assignees, fed from the
  rest of the system, prioritised by its gig and by when a certificate runs out. This is step 1 of six: the list itself.
- **Builds on:** a job's own tasks and who has them ([ADR 0073](0073-a-jobs-steps-and-who-has-each.md),
  [ADR 0104](0104-stages-tasks-and-one-next-button.md), [ADR 0144](0144-who-has-a-stage-on-the-board.md)), Home's counts
  ([ADR 0033](0033-home-and-finding-your-way-around.md)) and the one working-out behind them, roles
  ([ADR 0034](0034-roles-and-what-each-can-change.md)), the list page's filter and sort
  ([ADR 0099](0099-filter-and-sort-on-long-lists.md)), Claude's To do card ([ADR 0097](0097-claudes-to-do-list.md)).

## Context

Work that wants doing was in four places that didn't meet: a job's own tasks on its page and on "Your tasks", Home's
counts (tests due, repairs open, answers to check), Claude's To do card, which is a checklist tied to nothing, and
people's heads. Nothing put them in one order, said why one came before another, or let the office see what nobody had
picked up.

## Decision

1. **One list, at Home › To do** (`#home/todo`), on the web and in both apps. Home's row of views is now Overview and
   To do, with how many of this person's are wanted today or late; on a desk the row is in the sidebar, as every area's.
2. **Most of it is worked out, not kept.** Each device builds the list from its own copy (`shared/src/sync/todo.ts`),
   from the same lists Home counts (`standing.ts`), so the two can't disagree and it works with no signal. A row is a
   job's own task (the one it's at, any left open behind it, and any already given to someone or a day), something the
   app can see for itself (kit short for a job, a repair, a round of tests for one product, a vehicle's check, a
   place to count, answers, timesheets, leave, applications, a certificate running out, a quote answered, a job whose
   dates passed), or a task someone wrote.
3. **Worked-out rows close themselves.** They go when the work is recorded where it's done, and each opens that
   screen. Only a written task has a tick. Ticked, it stays where it was for six seconds with Undo, then folds away;
   the last week's are under "Ticked off this week" with "Not done".
4. **Every row has a needed-by day and says why.** The earliest of: the day set by hand; a day worked back from the
   job (quote and the client's answer a fortnight before it starts, crew and kit a week, picking its prep days, check
   in the day after it ends, de-prep two days after); the day a test, check or certificate runs out; two days before
   kit runs short. The list is cut into Late, Today, Tomorrow, This week, Later and Whenever. Inside each: marked to do
   first, then what stops kit or a job going out, then the sooner day, then confirmed jobs before pencilled ones. Every
   order ends on the id, so two devices agree.
5. **"Do first" is one mark, apart from the day.** The office, heads and directors set it; a marked task is wanted
   today whatever its day. One mark rather than levels of priority: three levels become "everything is high".
6. **Mine, Everyone's, Nobody's.** Mine first. Staff crew have Mine and Nobody's: everyone's is the office's and the
   heads' to share out.
7. **Who has it.** The office, heads and directors give any row to anyone on staff from the row, with the phone's own
   picker. A job's own task is given on the job's record (`jobStep.set`), so the job page, the Board and the list say
   the same. Anything else keeps its owner in a new table, `tasks`: a written task in full (`kind = 'hand'`), and for a
   worked-out one only who has it and the mark (`kind = 'auto'`), under the id the devices work out for it. That id
   carries the occurrence (a certificate's expiry, a round's month, a count's week), so next time's is nobody's again.
   Staff crew take a task nobody has, hand their own back, and write and tick their own; they are sent only tasks that
   are theirs or nobody's.
8. **Nothing contacts anyone.** A task given to someone is on their list the next time they look. Telling them on the
   bell is step 4.

## Consequences

- Five commands (`task.save`, `task.give`, `task.first`, `task.done`, `task.remove`), all under the `steps` ability.
  History says each in words; the export carries the table; erasure clears a person from it; a job's history lists
  its written tasks.
- Invoicing rows are left out while invoicing is paused. Purchases, sub-hire orders, consumables running low, van
  loading and debriefs are not rows yet.
- Claude's To do card stays on Home for now. Step 2 turns Claude's questions and follow-ups into rows here, with an
  answer box that saves onto the job, and retires the card. Then: time estimates (3), planning the week by person (4),
  warehouse days and freelancers' links (5), rounds and repeating tasks (6).
- A row that arrives from someone else while the list is being read waits behind "1 new task · Show", so nothing
  slides in under a thumb.
