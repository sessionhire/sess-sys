# ADR 0273: The camera in a band at the top of a phone's pick list, and the list follows the scan

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: step 2 of the pick list redesign for phones, chosen on its card ("Build
  step 2 now") once step 1, the pick bar, was merged.
- **Builds on:** [ADR 0272](0272-the-pick-bar-on-a-phone.md) (the pick bar, which left this open, rated 3),
  [ADR 0016](0016-camera-scanning.md) (the camera in the page) and
  [ADR 0112](0112-the-phone-app.md) (the phone apps hold their camera in a band at the top of the screen).

## Context

After the pick bar, the answer to a scan and its Undo stay in sight on a phone. The camera did not: in a browser it
opened in the page, at the top, so reading down the list for the next thing to scan took the picture away, and coming
back to it was a scroll. The phone apps never had this, since their camera is a band across the top of the screen.
And a scan said what it did in words, in the bar, while the row it counted on could be anywhere in the list.

## Decision

1. **In a phone's browser, the camera is a band held under the top bar** while it is on, and the list moves under it.
   The band is the picture, what was last read, and the camera's own switches (Light, Sound, Zoom where the camera has
   them). The answer and Stop camera are the bar's. It is the page's own box made to stick, not a layer over the page
   and not a second scroller: the page scrolls as it always does.
2. **The number field is not in the band** until **Type a number**, under More, brings it there. It stays in the page,
   out of sight, so a hand-held scanner's read still lands in it.
3. **In the phone apps** the box in the page is out of sight while their own band is on, for the same reason.
4. **The list follows the scan**, on every size of screen: the row the scanned item counts on is brought into view,
   only as far as it takes and not at all if it is already there, marked as a glide marks where it lands, and its
   count shows green for a moment. A row that has just folded away under what is done is left folded. Presses in the
   list itself (Count out, Not going) move nothing: the finger is already on the row.
5. **A screen too short for the band, a row and the bar** (under 520px tall, a phone on its side) lets the band go
   with the page.
6. **Reporting damage** from the bar opens its form in the page at the top, as before, with the band let go while the
   form is open: the form is too tall to hold over the list.

## Design

- **Job of the view:** as ADR 0272: get the kit out or back, and know at each scan that it took.
- **For:** *Time Scarcity* (no scrolling back to the camera between scans); feedback where the eye is (the row itself
  answers, as well as the bar); recognition over recall (the marked row shows what is left of that product).
- **Heuristics:** visibility of system status; consistency between the browser and the apps; nothing moves under the
  pointer (the list moves after a scan, when the hand is on the kit, and never after a press in the list).
- **Motion:** the move to the row is the app's glide, put there at once under reduced motion; the green in the count
  is colour, not movement, so it stays.
- **Left open:** at 320 wide with text at 1.3 times, the band and the bar leave about 95px of list between them. It
  works, and the list still scrolls, but it is tight.

## Consequences

- With the camera on, a 390 by 844 phone shows about 270px of list between the band and the bar, 200px while an
  answer runs to four lines.
- The page's scroll padding grows by the band's height while it is held, so a glide stops a row under it.
