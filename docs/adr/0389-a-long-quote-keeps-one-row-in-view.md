# ADR 0389: On a desk a long quote keeps one row in view, not the whole strip

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "Yes, do the quote bar change and show me first", of the audit of 1 January
  2027's finding that the header over a long quote takes 287px of a 720px laptop screen.
- **Builds on:** [ADR 0261](0261-the-quote-bar-edit-and-client.md) (a phone's quote bar, where the strip goes up with the
  page), [ADR 0264](0264-the-desk-quote-switch-moves-and-keeps-its-place.md) (the switch never moves under the pointer).
- **Changes:** [ADR 0263](0263-the-quote-switch-on-a-desk.md) points 4 and 5: what of the strip stays, and the Send on
  the Client side.

## Context

On a desk the strip over a draft's lines had grown to four rows: two of figures, the amber chips, and the switch with the
ways to add. All of it stayed in view: 183px under a 104px bar, so a 720px screen showed about four lines at a time.

## Decision

1. **One row stays: the last.** The strip is held by its switch row (`web/src/jobs/useHeldStrip.ts`); the figures and the
   chips above it go up with the page. Nothing changes height as it does, so the lines never jump.
2. **What it comes to and whether it's saved come in at the row's end** once the figures have gone up: the amount before
   VAT, as a phone's bar has it, over "Before VAT · Saved", or what stops it saving.
3. **On Client the strip's Send is in the row**, beside who it goes to. The one above is out of sight there with its room
   kept, so there is one and the switch stays where it is.
4. **The row stays one line** down to a 640px window: More is its dots when the strip is under 720px, and the plus signs go
   under 620px, as on a narrow phone. Who it goes to takes two lines at most.
5. **A phone is as it was.**

The bar held at the top is 175px of a 720px screen where it was 287px: 112px more for the lines.

## Design

- **Job:** unchanged: build the quote, or check what the client gets and send it.
- **For:** Time Scarcity: more lines at once, with the ways to add still in reach. Loss Aversion: "Saved" and the running
  amount stay in view, so a change is seen to count.
- **Heuristics:** visibility of status (the amount and the save state stay); aesthetic and minimalist design (what's read
  now and then no longer covers what's being worked on); consistency (a phone's bar keeps the same two). Open 2: the
  margin and the chips are a scroll up while the lines are changed; each line that needs a look still says so in amber,
  and what needs a look is gathered again before a Send.
- **Departures:** the design system's readout carries its warnings as chips in view. Here they go up with the page.
- **Learnings:** a tall readout over a long list can be held by its last row, so it gets shorter without the page
  moving; what has gone up behind the bar must leave the tab order.

## Consequences

- A test that presses a chip, or the strip's Send on Edit, does it from the top of the quote.
- `e2e/quote-bar.spec.ts` holds the row to under 190px on a 1280 by 720 screen.
