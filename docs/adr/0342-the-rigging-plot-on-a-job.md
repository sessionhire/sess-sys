# ADR 0342: The rigging plot on a job

- **Status:** accepted
- **Date:** 30 December 2026
- **Asked for by:** Colly, 30 December 2026, choosing "Build step 1 only" of the plan for a crew fly sheet: the job takes the rigging plot and
  the ArrayCalc file, and crew get the latest from their call sheet to open in d&b's app.
- **Builds on:** [ADR 0196](0196-documents-on-jobs-for-the-crew.md) (documents for the crew) and [ADR 0032](0032-venue-and-client-pages-and-their-documents.md).

## Context

Crew hang a PA from the angles on its design. d&b already make a free phone app that shows them box by box, ArrayCalc Viewer, so the first thing
to get right is the latest file reaching the crew. The app refused an ArrayCalc file as "not a PDF or a photo", and with two plots on a job
nothing said which to hang from.

## Decision

1. **A job has a kind of document called Rigging plot**: a PDF, a photo, a link, or an ArrayCalc file (`.dbev`, the export for the viewer, or
   `.dbpr`, the project). Picking an ArrayCalc file says what it is, so the kind changes to match.
2. **The app keeps an ArrayCalc file and passes it on, and never reads it.** d&b bar taking their software apart, and don't publish
   what is in the file. So it is known by its name, not its first bytes; it is taken on a job's rigging plot and nowhere else; a web page
   by that name is refused; and it only ever leaves as a download, of no type a browser would open.
3. **Crew see only the latest.** Of the plots for the crew with the same title, the newest one to read (PDF, photo or link) and the newest
   ArrayCalc file. An older one is off the call sheet, and its file no longer opens from it.
4. **Another title is another hang.** Two stages are two titles, and neither hides the other. The form says which plot a new one takes the
   place of before it is added, and what to do if it is for another stage.
5. **The office keeps the earlier ones**, folded under the latest on the job's documents. Removing the latest brings the one before it back.
   A newer one kept for the office hides nothing.
6. **Each says when it was added, to the minute**, so a printed one can be told from it, and so can a PDF from an ArrayCalc file it
   doesn't match.

## Consequences

- The app says nothing about angles, loads or safety. The plot does.
- Combining two jobs whose plots have the same title leaves crew with the newer. The other is with the earlier ones, to be given its own title.
- Not tried yet with a real ArrayCalc file or on a real phone. L-Acoustics' Soundvision project files are still refused; its PDF is taken.
- Our own sheet to tick off from (step 2 of the plan) waits for a few real jobs with this.
