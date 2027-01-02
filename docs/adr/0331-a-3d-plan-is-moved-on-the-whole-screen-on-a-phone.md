# ADR 0331: A 3D plan is moved on the whole screen on a phone

- **Status:** proposed; Back, in the browser and on the Android button, puts away whatever is open over the page, by [ADR 0379](0379-back-closes-what-is-open-before-it-leaves-the-page.md)
- **Date:** 26 December 2026
- **Asked for by:** Colly, with a venue's own drawing open on an iPhone: "it is hard to navigate it as it moves and the page scrolls."
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md), [ADR 0325](0325-marks-on-a-venues-3d-plan.md), [ADR 0326](0326-a-quotes-led-screen-in-the-venue.md) and [ADR 0330](0330-crew-see-the-venue-in-3d.md).

## Context

On a phone a drag sideways turned the plan and a drag up or down scrolled the page. Few drags are only one or the other, so the plan moved a
little and then the page went. Giving the plan every drag on the page would trap a thumb scrolling past it, which this app doesn't do on phones.

## Decision

1. **With a finger, the plan on the page is still.** A swipe over it scrolls, as anywhere else.
2. **A tap on it, or "Open full screen", opens it over the whole screen**, where every drag is the plan's: one finger turns it, two move it along
   and zoom. The three looks are at the foot, by the thumb. Close, or the phone's back, returns to the page as it was, with the plan as it was left.
3. **While something is being marked, a tap is still its place**, on the page and on the whole screen.
4. **The LED screen in a quote is dragged there too.** A thumb scrolling past it can't move it by mistake. The numbers under it still move it.
5. **It's the same on the venue's page, in the quote and on the crew's call sheet**, from one piece of code.
6. **With a mouse nothing changes.**

## Consequences

- One tap more on a phone before the plan can be turned.
- The rack in 3D still turns by a sideways drag: kit is put in it by dragging and tapping on the page, so it wants its own look.
