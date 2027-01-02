# ADR 0371: A slip on Missing or Can't find them is taken back with Undo

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 25).
- **Amends:** [ADR 0301](0301-warehouse-losses-are-recorded.md) (point 1, Can't find them on a pick row going out) and
  [ADR 0018](0018-faults-missing-kit-and-repairs.md) (Missing on a counted line coming back).
- **Builds on:** [ADR 0272](0272-the-pick-bar-on-a-phone.md) (the pick bar says what was done, with Undo).

## Context

A counted line on a pick list has Count out and, right under it, **Can't find them**. With nothing typed, one press
reported every one the job still needed as missing: twenty cables in one touch, 8 px from the button pressed two hundred
times a shift. Count out says what it did with an Undo. This said it with none. Each report takes the kit off what is
free for jobs, rings the bell and can raise a shortage notice, so a slip was a quarter of an hour's tidying in Repairs for
someone else.

It could also be pressed again. Nothing set what was reported already against what the stock list holds, so a second and
third press reported more missing than the shelf ever had. **Missing** on a counted line coming back had the same two
gaps.

## Decision

1. **Both say what they did with an Undo**, as Count out does, in the same bar. Undo closes the report as found, by the
   person who made it, so the kit is back on what is free and Repairs holds nothing for it. History keeps both: the report
   and that it was found.
2. **Missing on the way back is undone whole.** Kit counted Missing off a job had left the job's count of what is still
   out. Undo puts it back out with the job: the report is closed as found and the count that follows names it, so the
   job's line reads as it did before the press, and not as if the kit had come back to the shelf.
3. **No more can be reported than the shelf holds.** Can't find them offers, and takes, at most what the stock list has
   on the shelf that isn't reported already. Past that it says so, with the number, and changes nothing.
4. **The two sit apart.** The quiet button is on its own line at the far end, twice the row's gap under Count out, at
   the same height as every key on the row. A thumb leaving Count out doesn't land on it.

## Consequences

- A slip costs one press to take back, by the person who made it, while they are still at the shelf.
- The bell still rings at the report: another device may already have shown it. Found clears it, as it always has.
- What the server counts as out on a job comes to the same figure as the phone's.

## Left out

- A count of how often a report is undone. History has each one.
- Asking before the press. It is undone at once, so it is done at once (the design system's rule for what can be
  taken back).
