# ADR 0335: Rooms, and a job's layout in its venue

- **Status:** proposed; a screen's panels are kept apart from its weight and never taken for all that hangs, by [ADR 0368](0368-a-screens-panels-are-never-taken-for-all-that-hangs.md); on the plan's page the job's layout is a card of its own, straight after the building, its forms end on Save and the thing, and the link to it from a job reads “Lay it out in 3D”, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 27 December 2026
- **Asked for by:** Colly, after the review of the 3D work: "Do all recommendations to the full extent."
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md), [ADR 0325](0325-marks-on-a-venues-3d-plan.md), [ADR 0326](0326-a-quotes-led-screen-in-the-venue.md) and [ADR 0334](0334-a-venues-building-kept-properly.md).

## Context

A venue could already have more than one 3D plan, but nothing said they were its rooms, and a job showed all of them. The one thing of a job's that could be
seen in the building was its LED screen, as a picture for the quote. Where the stage, the truss, the sound and the desk go was on paper, and each of the other
apps started again from an empty room.

## Decision

1. **A room or a level is a 3D plan with its own name, size and marks.** Nothing new to learn or to move: a venue's second plan has to be named apart from the first.
2. **A job says which rooms it's in.** Until it does, it could be in any of them and all are shown. Something laid out in a room puts the job in it. The crew's
   call sheet and the show pack then have those rooms only.
3. **A job is laid out on the plan from the job**, one record to a thing: screens, stage decks, truss, sound, projectors, control, seats, or anything else as a box.
   Put there by a tap or by typing, listed in words, and marked "drawing changed" as the venue's marks are.
4. **Places are kept in the drawing's own units, sizes in metres**, so a plan put to its right size carries the layout with it and a screen stays as big as it is.
5. **What the quote knows is offered, not typed:** its LED screens with their size, the weight of their panels, and where the quote's picture has them. A job
   with nothing laid out can start as a copy of the last one there.
6. **A weight nobody knows is said to be not known**, and the panels' weight is said to be the panels' alone.
7. **Other apps read it through the venue feed**, on a link a director makes for that. It's off unless ticked, because it carries jobs' names. It gives places,
   sizes and names, with no client, crew or price. Pixel Map Maker, Throw Calc and Light list each job laid out as a choice of its own.
8. **The Crewbox gets it as lines on the drawing** in the show pack, so a box already on site shows it with nothing new installed.

## Consequences

- Two tables, `venue_layout_items` and `job_rooms`, in the export, the backups and the merging of two jobs. They go with the plan, and with the job.
- Whoever is sent a plan is sent the layouts in it. For crew that's the rooms of their own jobs, on their call sheet.
- A model has no lines, so the Crewbox shows a model's outline without the layout.
- Links made before this read plans only, as they did.
