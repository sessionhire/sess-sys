# ADR 0372: An offer is answered where "Answer it" lands, and the bar asks it

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 26).
- **Amends:** [ADR 0111](0111-staff-answer-offers-in-the-app.md) (staff answer their own offers on the job, under
  "You on this job") and [ADR 0104](0104-stages-tasks-and-one-next-button.md) (the bar at the foot of a job carries the
  one next thing).

## Context

A member of staff offered work sees it on Home, in Your bookings, with **Answer it**. The press opened the top of the
job's page. Yes, I can and No, I can't were on that page, but nothing took the person to them, and the bar at the foot
of the screen read "Nothing here for you to press." It meant the job's next task, which is the office's. To someone
who had just pressed Answer it, it read as the answer to their question. Every offer to staff goes through this page.

## Decision

1. **Answer it goes to the answer.** The row on Home, on Me and on a person's own page opens the job at "You on this
   job", in view above the bar, marked as every landing is, with the focus on **Yes, I can**. A keyboard or a screen
   reader starts on the answer too.
2. **The bar asks the person's own question first.** While an offer on this job waits on whoever is looking, the bar
   says it in the offer's words, "Can you do Audio tech, Fri 8 Jan?", with one press, **Answer it**, that goes to the
   same place. With more than one waiting it says how many, and the press reads Answer them.
3. **Only where the bar had nothing for them.** Someone who can also do the job's next task keeps that task on the bar,
   as before. The question takes the place of "Nothing here for you to press" and of the line that said whose task it is.
4. **The answer stays one place.** Yes and No are still only under "You on this job", so there is one pair of buttons
   and one wording, the link's own (ADR 0111). The bar's press is an outline, not a filled button: the filled one is Yes.

## Consequences

- The address of a job can end in `/answer`. An old link to the job without it still opens the job at its top.
- A day that is only held (ADR 0150) is asked in the same words; the card under it says Hold the day.

## Left out

- Yes and No on the bar itself. Two places to answer is two wordings to keep in step, and No asks first, which the bar
  has no room for.
