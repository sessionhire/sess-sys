# ADR 0332: A venue's 3D plan on the job

- **Status:** accepted
- **Date:** 27 December 2026
- **Asked for by:** Colly, from a job's documents on a phone: "I can't see a way to upload a 3d file of the venue. Also there's a
  close button that doesn't seem connected to anything." Then, of the review of the 3D work: "Do all recommendations to the full extent."
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md) (a venue's 3D plan) and [ADR 0196](0196-documents-on-jobs-for-the-crew.md) (documents on a job).

## Context

A building is kept on its venue, so the next job there has it. That's right, but people stand on a job when they want it, and a job said
nothing of it: its Add a file had no 3D plan to choose, and refused a DWG as "not a PDF or a photo".

## Decision

1. **A job's documents show the 3D plan of each venue it's at**, seen in 3D there. It's still the venue's: changed, marked and removed on
   the venue's page, which a link leads to.
2. **With no plan yet, the job offers to add one.** That goes to the venue's documents with Add a file open on 3D plan, so there is one form
   and one place it's kept.
3. **A drawing or a model picked anywhere else is refused by saying where it goes**, not as a file of the wrong type.
4. **A form that opens from a button carries its name and Close at its head** (`Fold.tsx`), everywhere. Close under the form's own button, on
   a line of its own above the next panel's button, read as belonging to neither.

## Consequences

- Nothing new is stored, and nothing about who may see a plan changes.
- A job with no venue has no line. Its Add a file says a drawing goes on the venue.
