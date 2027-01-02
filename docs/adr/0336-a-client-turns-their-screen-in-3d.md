# ADR 0336: A client turns their screen in 3D, and stands it in their own room

- **Status:** accepted; what the client can turn is said on the sheet before the picture is put on, and on the quote's Edit side after, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 27 December 2026
- **Asked for by:** Colly, on step 6 of the review of the 3D work: "Do all recommendations to the full extent."
- **Changes:** [ADR 0326](0326-a-quotes-led-screen-in-the-venue.md), decision 4, which said a client's link shows nothing of the plan.
- **Builds on:** [ADR 0121](0121-the-client-accepts-a-quote-online.md) (the client's link), [ADR 0330](0330-crew-see-the-venue-in-3d.md) (a page of the
  server's that draws in 3D) and [ADR 0334](0334-a-venues-building-kept-properly.md) (the building as it's kept).

## Context

The picture on a quote is one view, picked by us. A client asking "will the back see it?" or "how big is six metres?" had to ask. The app
already draws the answer. What held it back was the venue: a plan can show more than a client should be handed, and a link can be passed on.

## Decision

1. **See it in 3D is under the picture on the client's link**, on a page of its own. The picture stays on the quote, the PDF and the printed
   page, and shows on the 3D page until the drawing comes, or where it can't.
2. **It opens from the front, standing.** Four looks: from the front, from the back of the room, at an angle and from above. The first two
   are at a standing person's eyes, and say about how far away that is. Someone 1.8 m tall stands beside the screen.
3. **The office says what they can turn:** the room and the screens, just the screens, or nothing. A drawing starts with the room; a model
   or a phone scan starts with just the screens, because it goes whole and can show anything. The choice is under the picture, on a draft
   and on a version that has gone, as it's about who sees the venue and not what was quoted.
4. **Of a drawing, only walls and stages are sent**, under names of ours. Other lines, hidden layers, the names of layers, the file and the
   plan, everything marked on it and the rest of the job's layout stay behind. What's sent is put together from nothing, so something added
   to a venue file later isn't sent by accident.
5. **It's asked each time.** It stops when the picture would (the screens or the venue changed), when the quote is replaced, turned down or
   its job stopped, and when the office says nothing. If the venue's drawing has been replaced or its size put right since the screens were
   placed, or its file has gone, the screens show without the room rather than in the wrong place.
6. **In their own room, at its real size.** An iPhone gets a USDZ made on the page and opens it in its own viewer; Android's Chrome stands
   it in the page (WebXR). It's offered only where the phone can. Only the screens and what holds them go in it, never the room. Nothing the
   camera sees reaches us.
7. **Quotes already sent don't change.** A picture from before this has nothing to turn until it's put on again.

## Consequences

- The client's page of the quote still runs no script; only the 3D page loads our drawing code, as the crew's does.
- A model the office lets a client turn can be saved by them, as anything a browser draws can. The choice says it's the whole model.
- Real size needs real space: a 6 m screen is 6 m wide in the camera too. Both ways can also make it small enough for a table.
- The camera views can't be tried in our tests, which have no camera. That they're offered, and that the iPhone's file is made, is.
