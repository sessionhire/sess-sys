# ADR 0357: History follows the reading rules for tasks and hours on site

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing what to fix next from the audit of 1 January 2027 (finding 9).
- **Builds on:** ADR 0062 (what each role reads of other people), ADR 0284 (hours on site), ADR 0286 (the shared to-do list), ADR
  0287 (Claude's questions and follow-ups go to the office and directors).

## Context

History and Notifications say what changed in words built from the records themselves. Two kinds of record are sent to some roles
and not others: a to-do task (staff crew and the warehouse are sent their own; what Claude raises from clients' email goes to the
office and directors), and the hours someone was on site (theirs, the office's and their head's). The words History uses should
never say more of a record than the reader is sent of it.

## Decision

1. **History reads by the rules the rest of the app reads by.** The same functions that decide whether a device is sent a task or
   someone's hours (`readsTaskOf`, `readsSiteTimeOf`) decide what History says of them.
2. **A task the reader isn't sent is "a task"**, or "a task on the to-do list": that it was added, given, ticked or changed is
   still said, with who did it and when, without its words.
3. **Hours the reader isn't sent are said only as changed**: "Changed Dara's hours on site on Tue 6 Oct", without the times.
4. **Notifications follow**, since they are built from the same entries.
5. **The office and directors read as before**, in full.

## Consequences

- The record of who did what, and when, is as complete as it was for everyone.
- A head reads the hours of their own department's people in History, as on the job.
- A new kind of record that some roles aren't sent needs its reading rule given to History in the same change
  (`historyReads` in `server/src/reading.ts`).
