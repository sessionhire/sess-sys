# ADR 0263: On a desk the quote's strip has the Edit and Client switch, and the page follows it

- **Status:** accepted; what of the strip stays in view, and where its Send is on the Client side, changed by
  [ADR 0389](0389-a-long-quote-keeps-one-row-in-view.md)
- **Date:** 9 December 2026
- **Asked for by:** Colly, 9 December 2026. The mock-up approved for the phone's Client side showed a desk's strip with
  the switch; after the phone's went live: "Build that now please".
- **Builds on:** [ADR 0262](0262-the-quote-page-follows-the-side.md) (the page follows the side, on a phone),
  [ADR 0261](0261-the-quote-bar-edit-and-client.md) (the two sides), [ADR 0239](0239-three-levels-of-button-and-more.md) (button levels).

## Context

Colly's first ask was that the ways to add to a quote be always in reach, and the Send, used far less, not hold that
place. The phone got it in its bar (ADR 0261) and its page (ADR 0262). A desk still had Add kit, Add crew and More to
add only at the foot of the lines, a long scroll on a big quote, and its side card ran Terms, Notes, totals and the
whole Send section together.

## Decision

1. **The strip that stays in view has a second row** on a desk: a switch, Edit and Client, drawn as the app's Views are
   (the chosen one filled in the ink, a pencil and a person as on the phone's bar), each a button that says whether it
   is pressed.
2. **Beside it, the side's own things.** On Edit: Add kit, Add crew and More, plain buttons that open their way in at
   the foot of the lines and go there, as the phone's bar does. On Client: who it goes to, in words.
3. **The page follows the side on a desk too**, by the same rules as a phone (ADR 0262): Edit is the lines and, in the
   side card, the terms, notes and totals, with a line saying where the Send is; Client is the quote as the client gets
   it, and the side card is the Send section. A quote opens on Edit; a Send brings Client; what leads to a line brings
   Edit.
4. **The strip stays on both sides** on a desk, with its figures and its plain Send, so the switch is always where it
   was. The job's Next in the page head stays the one red.
5. **One of each control.** The mock-up had Send and Download PDF on the strip's Client row as well; built, the strip's
   own Send is already on the row above and the PDF is in the Send section beside the quote, so they are not drawn
   twice.

## Design

- **Job:** the same as a phone's: build the quote, or check what the client gets and send it, one at a time.
- **For:** Time Scarcity: the ways to add are in reach wherever the page is. Loss Aversion: Send is pressed beside the
  quote as the client reads it and who it goes to. Default Effect: it opens on Edit.
- **Heuristics:** consistency (a desk and a phone now work the same way, with the same icons and names); visibility of
  status (the pressed side, and the whole page); recognition (the switch is the app's own Views look). Open 2: on a
  desk there is room for both sides at once, and a person who liked seeing the Send beside the lines now presses once
  for it; the strip's Send still works from Edit and turns the page.
- **Departures:** the switch is two buttons with a pressed state (rule 5), unlike the phone's one round button, there
  being room for both names.
- **Learnings:** the two-sided page reads the same on a desk once the switch sits on the surface that stays in view;
  for the design system's note on the two-sided bar.

## Consequences

- A test that uses the Send section on a desk turns to Client first, as a phone's does.
- The buttons at the foot of the lines stay, so the way in is the same from the strip or the page.
