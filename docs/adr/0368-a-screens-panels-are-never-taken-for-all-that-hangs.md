# ADR 0368: A screen's panels are never taken for all that hangs

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 21).
- **Amends:** [ADR 0335](0335-rooms-and-a-jobs-layout-in-its-venue.md) (points 5 and 6: the quote's screen came with its
  panels' weight in the weight box).
- **Builds on:** [ADR 0338](0338-what-a-jobs-layout-means.md) (point 3: a point is never called fine when the check can't
  know) and [ADR 0343](0343-a-line-array-on-a-jobs-layout.md) (point 6: a line array with no weight typed counts its boxes as
  "at least").

## Context

A quote's LED screen is offered to place in a room, and the form filled the weight box with what its panels weigh. The hint
under the box said that was the panels alone, but once saved nothing kept that: the layout held the number as the screen's
weight, the rigging check added it to the points the screen hangs from as all that hangs, and the list beside the plan and
the crew's page said it as the screen's weight.

A hung screen is its panels, its header bars, the truss it hangs from and the motors. The rest can be a third as much again.
So a point could read as within its limit on a figure that left that out, which is the one thing ADR 0338 says the check
never does. A line array already gets this right (ADR 0343): with no weight typed, its boxes count as "at least".

On 2 January 2027 live held nothing laid out in a room, so no screen placed before this carries the old number.

## Decision

1. **A screen placed from the quote keeps what its panels weigh, apart from its weight.** It comes from the panels' product
   and is never typed (`panelsKg`, one new column that can be empty). Only an LED screen has it.
2. **The weight box starts empty.** Under it: "Its panels alone weigh 672 kg, from their product. Type all that hangs:
   panels, bars, truss and motors. Left empty, the rigging check counts the panels and says “at least”."
3. **With no weight typed, or one no more than the panels', the screen counts as its panels alone.** The rigging check adds
   them to its points, says "At least" with the reason ("LED screen is counted as its panels alone, with no bars, truss or
   motors"), and never calls those points within their limit.
4. **It is said the same wherever the weight is said**: the list beside the plan and the crew's page read "at least 672 kg,
   its panels alone".
5. **A weight typed that is more than the panels' is all that hangs**, as before, and the check reads as it did.
6. **An app that knows nothing of the panels' weight leaves it as it is.** A save that says nothing of it keeps what the
   screen had.

## Consequences

- A hung screen from the quote can't be saved into a rigging check that reads "within" until someone types what hangs.
  That is one more box to fill for whoever lays the room out, and it is the number the venue's rigger will ask for anyway.
- The typed weight and the panels' weight can disagree (a weight typed lower than the panels'). The check then counts the
  panels and says "at least", and the form says why under the box.
- The export's description of the layout table names the new column. Nothing else reads it.
