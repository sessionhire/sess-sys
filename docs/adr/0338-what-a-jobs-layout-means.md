# ADR 0338: What a job's layout means

- **Status:** accepted
- **Date:** 27 December 2026
- **Asked for by:** Colly, on step 8 of the review of the 3D work: "Do all recommendations to the full extent", and before that for work that can
  "provide valuable insight for all users of the app".
- **Builds on:** [ADR 0325](0325-marks-on-a-venues-3d-plan.md) (rigging points, power and doors) and
  [ADR 0335](0335-rooms-and-a-jobs-layout-in-its-venue.md) (what the job puts where).

## Context

The building's marks and the job's layout are now on one drawing. Between them they already hold the answers to questions that are otherwise
found out on the day: is that point overloaded, is the cable long enough, does it fit the door, can the back row see.

## Decision

1. **Checks on this layout** is under the layout on a job, worked out on the device as it's changed, with no signal needed. Nothing is
   saved, so it can't be out of date.
2. **On the rigging points:** what lands on each one, against the limit someone typed. The weight of a thing is shared between its points
   as an evenly loaded level beam shares it. So the middle one of three takes five eighths, not a third, which an equal split would hide.
   Points over their limit come first, in words.
3. **It never says a point is fine when it can't know.** With no typed limit, or something on it with no weight, it says which is missing.
   There's no margin of ours in it, and it always says a rigger has to check.
4. **Cable:** how far from the nearest marked supply, and from the nearest control position, square across the floor and straight up. The
   longest comes first. Slack is left to whoever packs it.
5. **Through the doors:** speakers, projectors and anything else in one piece, against every measured door, upright and then any way round.
   Screens, truss, stage and seats come in parts, so they aren't tried.
6. **What the seats see:** how near and far, how far to the side, how much the head in front hides from the back row, and what stands in the
   way. **From the back row** and **From the front row** put you in that seat, which is how a pillar or a balcony is found.
7. **For whoever lays jobs out and reads them in the app.** The crew's page keeps the marks, the typed limits and the weights, and not our
   sum: a figure on a call sheet reads as signed off, and this isn't.

## Consequences

- A truss that isn't level, motors at different heights, a load at one end and movement all change the real figures. The words under the
  list say so. This finds trouble early; it doesn't replace a rigging plan.
- Product sizes aren't in the catalogue, so doors go by the size typed in the layout, and a flight case is bigger than what's in it.
- The heads sum takes a flat floor, eyes at 1.2 m, 12 cm to the top of the head in front and rows 0.9 m apart, and says so.
- The layout already goes out as MVR with the building ([ADR 0335](0335-rooms-and-a-jobs-layout-in-its-venue.md)), so Light and other
  tools can take the rig further.
