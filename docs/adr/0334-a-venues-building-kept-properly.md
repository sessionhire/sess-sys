# ADR 0334: A venue's building, kept properly

- **Status:** proposed; the earlier files are a fold in the page's last card, The file, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 27 December 2026
- **Asked for by:** Colly, after the review of the 3D work: "Do all recommendations to the full extent."
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md), [ADR 0323](0323-corrections-to-a-venue-from-the-other-apps.md) and [ADR 0329](0329-a-phone-scan-of-a-venue.md).

## Context

A model was written into a JSON file as text, a third larger than it is, under a limit of 10 MB meant for PDFs. So a scan lost detail to fit. It was fetched
whole each time it was looked at, and reading a large one froze the app. A new file or a correction from another app deleted the one before. And a plan of the
wrong size had to leave the app to be put right.

## Decision

1. **A model is kept as the GLB it is**, with the venue's settings among what the file says about itself. Anything that opens a GLB opens it. A drawing stays JSON.
2. **It's packed with meshopt on the device it's added from.** Corners keep 18 bits, about half a millimetre in a hall 100 m long. A plan can be 40 MB; everything
   else stays at 10 MB. A model is thinned only past 24 MB, before it's packed.
3. **The page policy allows WebAssembly to be compiled** (`'wasm-unsafe-eval'`), in the app and on the crew's page with the venue on it, and nowhere else. The
   unpacker needs it. It only runs code this server sent, as scripts already do; `'unsafe-eval'`, which turns text into code, stays off.
4. **Reading happens in a worker**, so the page carries on. A browser that can't do that reads it on the page, as before.
5. **A plan opened once is kept on the phone**, the last dozen, apart from the company's copy, and goes when the person signs out.
6. **The last eight files of a plan are kept.** A new file, a correction and going back each put the one there among them, so each can be undone.
7. **Its size is set from one measurement.** Measure something, say what it really is, and the drawing's scale follows. Marks are kept in the drawing's own
   units, so they stay where they were put. A correction made from a page opened before someone else's is refused, as it is through the feed.
8. **Other apps ask for what they can read.** The feed gives the GLB to an app that says it takes one, and JSON as before to one that doesn't. The show pack keeps
   JSON, as a Crewbox on site may be older than this.

## Consequences

- `venue_plan_versions` holds the earlier files. They're in the storage's own accounts, the export and the backups, and go when the plan is removed.
- One wrong measurement scales the whole plan. The words say how much it will change before it's saved, and the one before is a press away.
- A device that can't pack a model sends it as it is.
