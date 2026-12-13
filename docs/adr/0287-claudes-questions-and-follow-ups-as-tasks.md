# ADR 0287: Claude's questions and follow-ups as tasks

- **Status:** accepted
- **Date:** 13 December 2026
- **Asked for by:** Colly, 13 December 2026: "Right now there's a Claude list of things to follow up on but it's just a
  check list and doesn't seem to be linked to anything, with no way of inputting or updating information needed ...
  needs to be fed from the rest of the system (the questions Claude raises off the back of monitoring the operations
  mailbox for new enquiries and quotes ...)". Step 2 of six of the shared to-do list.
- **Builds on:** the shared to-do list ([ADR 0286](0286-the-shared-to-do-list.md)), Claude's to-do list
  ([ADR 0097](0097-claudes-to-do-list.md), whose card this retires), the operations mailbox
  ([ADR 0098](0098-claude-drafts-quotes-from-the-mailbox.md)), Claude's log ([ADR 0200](0200-seeing-what-claude-read-and-did.md)).

## Context

Claude raised work in two places, and neither could be acted on. Reading an enquiry in the operations mailbox, it
listed what it would ask the client before quoting; those sat as plain words on the job's quote, with nowhere to write
what the client said. Each weekday morning it wrote a card of things to follow up, on Home and Notifications: a tick
and a link, given to nobody, gone the next morning whether done or not.

## Decision

1. **Both are tasks on the shared list.** A question from an email and a thing to follow up are written tasks
   (`kind = 'hand'`) that say what raised them (`raised`: `question` or `follow-up`). They are given to someone, marked
   to do first, changed, ticked and removed like any written task, and are wanted the day they are raised.
2. **Only the server's own Claude raises one** (`task.raise`), as Claude in the history, from the mailbox or from its
   morning look. A signed-in device is turned down. Raised again under the same id, nothing changes.
3. **A question takes an answer** (`task.answer`): one box, on the row at Home › To do and on the job's quote beside
   what Claude read in the email. Saving it ticks the question. The answer is kept on the task, so it shows with the
   job, and Claude is shown each question and its answer the next time mail comes on the thread: it uses the answer as
   the client's own words, repeats a question still open in the same words, and never asks again what was answered.
4. **Questions follow the thread.** On each reading, a question Claude still asks stays as people have it, with whoever
   has it; a new one is added; one it no longer asks is taken off, unless it was answered or ticked, which stays as the
   job's record. Questions asked before this are put on the list once, as the server starts, for threads with mail in
   the last month whose job is still an enquiry or quoted; one taken off by hand is not put back.
5. **Follow-ups follow the morning.** A new list takes away the earlier follow-ups nobody took up and adds its own.
   One that someone has, or that is marked to do first, stays, and Claude is told it is already on the list so it is
   not written twice.
6. **Who reads them.** What Claude raises comes from clients' email and the quotes, so it is sent to the office and the
   directors, as the rest of what Claude reads is, and to whoever they give one to, who can answer it.
7. **The card is retired.** Home and Notifications no longer show Claude's To do card. Under the list, for the office
   and directors, one line says when Claude last looked and what it made of the day, with Look again; what it raises
   then comes straight onto the list.
8. **Nothing contacts anyone.** As before, a task given to someone is on their list the next time they look.

## Consequences

- Two commands: `task.raise` (money, and only from the server) and `task.answer` (steps; a head or staff crew only on
  one given to them). Four columns on `tasks` (`raised`, `thread_id`, `opens`, `answer`) and one on `mail_notes`
  (`on_list`). `/api/assistant/todo/done` is gone: ticking is the list's own.
- The history says a question was answered, never what was said. The answer is the company's record of the job, kept
  as a job's notes are; erasing a person clears them as who had it or ticked it.
- A thread read before this still lists its questions plainly on the quote until it is on the list.
- The list's filter has "Raised by Claude".
- Still to come: time estimates (3), planning the week by person (4), warehouse days and freelancers' links (5), rounds
  and repeating tasks (6).
