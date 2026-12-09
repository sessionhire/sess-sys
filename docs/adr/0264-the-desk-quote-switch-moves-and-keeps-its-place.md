# ADR 0264: The desk's quote switch moves as the phone's does, and each side keeps its place

- **Status:** accepted
- **Date:** 9 December 2026
- **Asked for by:** Colly, 9 December 2026: "On the desk quote switch. Can the same level of care and detail be put into
  that and its transitions as was for the mobile version."
- **Builds on:** [ADR 0263](0263-the-quote-switch-on-a-desk.md) (the switch on a desk's strip),
  [ADR 0262](0262-the-quote-page-follows-the-side.md) (the page follows the side),
  [ADR 0261](0261-the-quote-bar-edit-and-client.md) (the phone's bar and its slower, springy switch).

## Context

The desk's switch (ADR 0263) worked, and cut: the fill went out on one name and came on on the other, the buttons
beside it were swapped for a line of words, and the whole page under it was another page in the same frame. The
phone's bar does the same job with a movement Colly chose over the system's 240ms: one red that stays put while its
words and width change, the side going tucked away and the side coming dealt out. A desk also has two things a phone
has not: a pointer, resting on the switch that was just pressed, and a long page with the strip stuck to its top.

## Decision

1. **One fill, which slides.** The switch's two sides are the same width and one fill in the ink serves both. A press
   pushes it in; its leading edge goes first and its trailing edge springs in after, a little past and back, so it
   stretches as it leaves and gathers where it lands. The words change ink as it passes and the icon of the side
   that came out springs up. It takes the phone's curves and its half second.
2. **Beside it, one side leaves as the other comes.** Both sides' things are drawn all the time, as on the phone's
   bar, and the one away is hidden and can't be reached. The side going tucks back toward the switch; the side coming
   is dealt out from it, the nearest first.
3. **The page gives way, then comes in, along the switch's own direction.** Client is to the right of Edit. A press
   of the switch (or of the page's own words that do the same) fades the side that's out over the system's fast step,
   a little toward where it lives; the side asked for then comes in from its own direction over the slow step, most
   of the way at once with a long settle, the card at the side a moment after the lines. This is the system's shared
   axis, at the system's distances and times. The strip and the card's head do not move.
4. **What has somewhere to go, goes at once.** A line opened from a chip, the Send, a problem gone to: these bring
   their side out without the wait, and the side still comes in.
5. **The switch never moves from under the pointer.** If the strip is stuck to the top of the window when the switch
   is pressed, it is still stuck after, at the same place: the side coming out starts from its own top under the
   strip, not from the top of the page. If the strip is not stuck, the page stays where it is. Where the side coming
   out is too short to be scrolled that far, room is left under it. The switch keeps to the top of its row, so it is
   also where it was when one side's things wrap to two lines and the other's do not.
6. **Each side keeps its place for the visit**, as two sheets of paper would. Back on Edit the page is at the line
   that was being changed; back on Client, where it was being read. Rule 5 comes first: a place is only gone back to
   while the strip is stuck.
7. **Reduced motion keeps the meaning.** Nothing travels, stretches, springs or turns: the fill is on the side
   pressed at once, and the inks, the things beside the switch and the page fade at the fast step.
8. **A phone is as it was** (ADR 0261, 0262).

## Design

- **Job:** unchanged: build the quote, or check what the client gets and send it, one at a time.
- **For:** Time Scarcity: flicking between the two to check a line costs nothing, since the pointer is still on the
  switch and the line is where it was. Loss Aversion: what is seen to slide away to one side is seen to be kept, not
  gone, so the lines are not feared lost when the client's page replaces them.
- **Heuristics:** visibility of status (the fill travels to the side pressed before the page changes, so the press
  is answered at once and the page is seen to follow it); user control (a press back before the side has gone
  leaves it; each side's place is kept); consistency (the phone's curves and choreography; the system's shared axis
  for the page). Nothing above 2. Open 2: the place kept for a side is dropped when the switch is pressed with the
  strip not stuck, rule 5 winning.
- **Departures:** the switch and the things beside it take about half a second on a spring, over the system's 240ms
  ceiling and its curves, as the phone's bar does by Colly's call (ADR 0261). The page's own change keeps to the
  system. The chosen side is the ink fill of the app's Views, not the system's accent-soft segment, as before.
- **Learnings:** for the design system. A switch on a surface that stays in view must not move when it changes what
  is under it: hold the scroll so the surface stays stuck, and leave room under a shorter view. Two views of one
  record each keep their place down the page. A two-choice segmented control reads better with one fill that slides
  than two that swap, and equal segments make the slide the same both ways at any text size.

## Consequences

- The side asked for by the switch is drawn 120ms after the press; a test waits for it, as Playwright's `expect` does.
- The draft's form may carry room under it (`padding-bottom`) after a switch in a tall window, until the next one.
