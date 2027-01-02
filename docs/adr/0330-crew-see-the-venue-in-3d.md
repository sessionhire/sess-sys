# ADR 0330: Crew see the venue in 3D

- **Status:** proposed; crew don't read the office's note of which layer a mark came from, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 26 December 2026
- **Asked for by:** Colly, offered a simple 3D view of the venue for crew on their call sheet: "So both." Asked which marks crew should see: "All of
  them, with rigging", load limits included, with the note to check with the venue before hanging anything.
- **Replaces:** point 5 of [ADR 0311](0311-a-venue-in-3d.md) (not on call sheets) and point 7 of [ADR 0325](0325-marks-on-a-venues-3d-plan.md)
  (marks for the office, directors and heads only).
- **Builds on:** [ADR 0114](0114-freelancer-links-remember-phones.md) (freelancers' links) and [ADR 0196](0196-documents-on-jobs-for-the-crew.md) (documents for the crew).

## Context

The people who unload the van are the ones who need to know where the door is, which way the load-in goes and where the 63 A is. The office now
has that in 3D for a venue, and the crew had none of it: ADR 0311 kept it off call sheets as a freelancer's phone had nothing to open it with.

## Decision

1. **The call sheet has "See it in 3D" under Where**, when the venue has a 3D plan that's for the crew. It opens a page of its own on the person's
   link: the building to turn and zoom, three looks at it, its size in words, and a pin on everything marked.
2. **Every mark is there and is also said in words:** rigging points with their load limits and where each figure is from, power, doors and
   load-in routes. A limit not known says so. "Check them with the venue before anything is hung" stands above the rigging points.
3. **It follows "Crew can see it", as a venue's other documents do.** New 3D plans start with it ticked. One added before this stays the
   office's until someone ticks it: nothing already kept is shown to anyone new by an update.
4. **It's there for whoever has said yes to that call, while they're on it**, as the rest of the call sheet is. Staff crew in the app see the same
   plan and marks on the venue's page.
5. **Crew get the building as it's drawn, not the file.** Layers the office has hidden and the name of the drawing stay behind, and there's no
   Save file or MVR for them.
6. **If the drawing was changed after something was marked, the page says which marks may have moved.**
7. **The page loads this server's own drawing code, and only this page may.** The other link pages still run nothing but what's written in them.
   It's the app's code for the same view, so both draw a venue the same, without the rest of the app.
8. **The words don't wait for the drawing.** They come with the page. If the drawing can't come, it says so, with Try again.

## Consequences

- It needs signal, as the call sheet does: nothing about a venue is left on a phone the office can't take it back from.
- The first look fetches the 3D library, about 150 KB as sent, and the building, which is up to 10 MB before it's squeezed. The sheet says the
  building's size before it's opened.
- Doors, routes and rigging are details a venue may not want passed round. The office can untick a plan, and the link stops showing it at once.
- The venue feed, the show pack and the MVR are as they were.
