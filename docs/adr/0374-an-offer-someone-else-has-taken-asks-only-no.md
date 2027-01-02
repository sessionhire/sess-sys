# ADR 0374: An offer someone else has taken asks only No

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 29).
- **Amends:** [ADR 0152](0152-a-yes-counts-for-its-own-day.md) (a Yes counts for its own day, and an offer whose rate
  is with the office stays open until the office settles it).

## Context

When every day of a call has a yes, offers still waiting are closed and their page says the work is filled. One kind
is kept: an offer where the freelancer asked for a different rate, which stays with the office until they answer it
(ADR 0152). On the freelancer's page that offer kept its whole card: Accept, Send rate, and a tick box for each day,
every box greyed out and marked filled. Accept could only be refused. The page also counted it as "1 offer to answer".
And a day already filled on an offer with other days open was drawn faded, at a contrast too low to read in daylight.

## Decision

1. **A taken offer says what happened.** When none of an offer's days are open any more, its card says so in one
   sentence, "Someone else has said yes to these days first", with where it stands: the rate they asked for is still
   with the office, who will be in touch if they need them. The job, the days and the rate stay on the card.
2. **It asks only what can still be said.** No tick boxes, no Accept, no Send rate. The one press left is the one that
   still does something: the fold that takes them off it, worded for where they are, "Rather come off it?"
3. **It is not counted as waiting.** The count at the top of the page, and the list it jumps to, are of offers that can
   be answered. A taken one is drawn after them. With nothing else to answer, the page says nothing else is waiting.
4. **A filled day is read, not faded.** On an offer with some days still open, a filled day's label is the page's muted
   ink with a dashed edge, at full opacity, so "filled" passes the contrast check in both themes.

## Consequences

- The office's side is unchanged: the rate is still theirs to agree or say no to, and agreeing it where days have since
  gone is still refused with the reason.
- Where the page is a member of staff's, the sentence leaves the rate out and says the office will be in touch if
  that changes.

## Left out

- Closing the offer outright when the days fill. The office may still want that person at their rate if the other
  drops out, which is why ADR 0152 keeps it.
