# ADR 0326: A quote's LED screen in the venue

- **Status:** accepted; its sheet closes on a press outside, as the screen builder's does, by [ADR 0381](0381-the-same-thing-is-drawn-and-written-one-way.md); a picture on the quote is said on the Edit side, on the screen's line, and with no venue the line says to choose one, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 26 December 2026
- **Asked for by:** Colly, on the next steps offered for the venues' 3D plans: "Start on these."
- **Builds on:** [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the LED screen builder), [ADR 0311](0311-a-venue-in-3d.md) (a venue
  in 3D) and [ADR 0295](0295-what-the-client-sees-on-a-quote.md) (what the client sees on a quote).

## Context

The quote knew the size of the screen and the venue had its plan, and nobody could see one in the other. Whether a screen fits was found
out on a site visit, or on the day, and a client was asked to picture "10 × 6 m, ground stacked" from the words.

## Decision

1. **From the screen's own line.** "See it in the venue" is under each LED screen on a draft whose job has a venue. The screen is stood at
   the back of the stage to begin with, at the size and the way up (stacked or hung) the quote says, and is dragged or typed from there.
   Every screen on the quote is in the picture, the one being placed in front.
2. **Three answers.** It fits, going by the plan; it fits, with something to check; or it doesn't fit there, each with why in a line:
   what it goes into, how far over, what is too close behind it for its legs, what it hangs over the edge of. The sums are ours
   (`shared/src/screen-room.ts`), done on the plan's own shapes, and don't need the 3D drawing.
3. **It never says more than the plan does.** A floor plan's heights are often a guess and it has no ceiling, so room above says "Nothing
   drawn" rather than that it's clear, and the page says it isn't a survey. A screen that doesn't fit can still be put on the quote: the
   plan may be what's wrong. The button stops being the filled one.
4. **The picture is what's on the screen when it's put on**, always on light paper, so it prints. One to a quote, on a draft only, under the
   totals: on the Client side, the printed page, the PDF and the client's link. It says it's drawn from a plan, as a guide. A client's
   link shows the picture and nothing of the plan.
5. **It goes when it's no longer true.** The picture is kept with the mark of the screens it was drawn from. Change a screen's size, or the
   job's venue, and it's left off the quote until a new one is made, and the draft says so. A new version of a quote starts with the last
   one's.

## Consequences

- It needs a 3D plan on the venue: a DXF or a GLB, added to its documents. Without one the sheet says that and goes there.
- Replacing a venue's plan with a different file doesn't take an older picture off a quote.
- Rigging points and what a truss can carry aren't checked. That stays with whoever signs off the rigging.
- Where the screen was stood is kept with the picture, so the next look starts there. Until it's put on the quote, it's kept only while the
  app is open.
- The picture is fetched when it's needed, so it isn't on a device that's been offline since it was made.
