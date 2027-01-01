# ADR 0361: The quote gone out and the client's answer are ticked by those who can change jobs

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing what to fix next from the audit of 1 January 2027 (finding 28).
- **Changes:** ADR 0073 (a job's steps), under which anyone above staff crew ticks any task.
- **Builds on:** ADR 0103 (the client's answer is the job's own status, not a tick), ADR 0104 (stages, tasks and one Next button),
  ADR 0034 (roles).

## Context

Two of a job's tasks say where it stands with its client: Quote sent and Confirmed. The app ticks both itself when the job's own
records say so, and for the office the Confirmed task holds the answer itself (Confirm job, Client said no, Amend quote) in place of
a tick. A tick given by hand on either reads as the job having moved on: its page says Quoting is done and stops asking for the
client's answer, while the job is still Quoted, its kit isn't held and the calendar doesn't show it confirmed.

A head of department can't confirm a job, and was offered "Mark it done" on Confirmed as the only button there.

## Decision

1. **A hand tick on Quote sent or Confirmed is given, and taken off, by a role that can change jobs**: the office and directors.
   (`mayTickByHand` in `shared/src/steps.ts`; the server and the device ask the same.)
2. **Anyone else who opens either task reads whose it is in place of the tick**: "The office records the client's answer, so there
   is no tick to give here." or "The office ticks this once the quote has gone to the client."
3. **The rest of the task is as for any other**: who it's down to and the day it's due are set by anyone who could before.
4. **The refusal names who can**, and the role of whoever was refused.

## Consequences

- A head who hears the client's yes tells the office, or asks for the job to be confirmed; the task they open says so.
- A tick already given by hand stays until the office takes it off.
- Every other task is ticked as ADR 0073 and ADR 0355 say.
