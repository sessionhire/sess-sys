# ADR 0333: One way to look at a venue, in every app

- **Status:** proposed
- **Date:** 27 December 2026
- **Asked for by:** Colly, after the review of the 3D work: "Do all recommendations to the full extent."
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md), [ADR 0326](0326-a-quotes-led-screen-in-the-venue.md) and [ADR 0331](0331-a-3d-plan-is-moved-on-the-whole-screen-on-a-phone.md).

## Context

Every app that draws a venue had its own light, its own see-through walls and none of the questions people bring to a building: how long is that, what is behind
this, what is it without the seating. With every wall a ghost there was no telling near from far.

## Decision

1. **Walls are solid, and only what is in the way thins out.** That is the part of a wall between the eye and what is looked at. It keeps its foot, so the
   room's shape stays on the floor.
2. **Measure.** Two presses, each taking the nearest corner. It says how long, and at a slant how far along and up.
3. **Cut through.** From the top, front or side, moved by a slider, which works from a keyboard and says where it is.
4. **Layers** of a drawing, or a model's parts, are ticked on and off. That's only for looking: nothing is saved.
5. **Daylight, a floor and soft shadows.** A model's roof throws none, or its inside would be dark.
6. **It is written once,** in the venue code Pixel Map Maker holds, and copied here. The copy is checked by its hash in each app's tests. A package from a private
   registry was looked at and turned down: this repository is public and is built by its host, which would need a key to fetch it.
7. **On a phone the tools are on the whole screen**, where a press is the drawing's own (ADR 0331).
8. **An end lands on something** (27 December 2026, after Colly measured the first room they scanned). It takes the nearest corner in sight, else an edge, from
   every hard edge of the building rather than the triangle under the press. Off a corner, the second end is held along the building's own length, width or height,
   read from how its walls run, since a scan stands at any angle. An end can be dragged, and its mark says what it's on.
9. **One tool's panel at a time** (27 December 2026, design review of the full screen plan). With Cut through and Layers both open a phone's plan was a
   quarter of the screen, and nothing on its side. Opening one puts the other's panel away with its work kept: the cut stays on, hidden layers stay hidden,
   the button is marked and brings the panel back. The cut's choices are one strip under "Cut from". On its side the buttons are a rail beside the plan.

## Consequences

- three.js is at one version, 0.187, across the apps.
- A length is as good as the plan. It's a guide, not a survey, as the page already says.
- Measuring needs a finger or a mouse. The plan's size is in words for anyone who can use neither.
