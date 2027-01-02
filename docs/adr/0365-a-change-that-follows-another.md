# ADR 0365: A change that follows another is turned down with it

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 18).
- **Builds on:** [ADR 0126](0126-the-quote-is-the-job-s-plan.md) (a job's kit list follows its draft quote),
  [ADR 0113](0113-two-people-on-one-draft.md) (two people on one draft) and ADR 0304 (what a device is told when its change is
  turned down).

## Context

Some things a person does in one go are sent as several changes. Saving a draft quote is one: the quote is saved, and then
the job's kit list is made to match it, a change for each line that was added, changed or taken off. Each change was
judged by the server on its own.

So when the quote save was turned down (a colleague had sent that draft to the client meanwhile, say), the kit changes
that came after it still went through. The job's kit list then followed a quote that was never saved, and the person was
told only that the quote wasn't saved.

## Decision

1. **A change can name the change it follows.** The device sends the id of the earlier change with it.
2. **The server turns a change down when the one it follows was turned down.** It is answered as refused, with which
   change it followed. Nothing of it is applied.
3. **A followed change the server has no record of is let through**, as before: an older copy of the app names none, and a
   change is never held back for something the server can't find.
4. **The device lists the first refusal only.** The change that was turned down is said once, with what was typed, as it
   always was. Those turned down only because they followed it aren't listed beside it: they were never a second thing to
   do again.
5. **The kit changes after a quote save follow that save**: from the draft as it saves itself, from a quote started from a
   past job, and from the quote's lines on Money.

## Consequences

- A quote that isn't saved leaves the kit list as it was. Saving the quote again, once whatever stopped it is sorted, makes
  the kit follow as usual.
- It is for changes that mean nothing without the first. A change that stands by itself doesn't name another.
- Both are still separate entries in the history: the refused save, and each change refused with it.
