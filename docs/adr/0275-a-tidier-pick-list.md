# ADR 0275: A tidier pick list: whose kit as Views buttons, a one-line brief, folded numbers

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: step 4, the last, of the pick list redesign for phones, chosen on its card.
- **Builds on:** [ADR 0072](0072-picking-on-the-phone.md) (whose kit, a walk round the warehouse, the brief),
  [ADR 0140](0140-one-job-one-path.md) (part 6 put whose kit and the order in one Show list) and
  [ADR 0272](0272-the-pick-bar-on-a-phone.md) (the pick bar and its More).
- **Changes:** ADR 0140, part 6: whose kit and the order are two choices again, in two places.

## Context

With the bar, the camera band and the answer settled, what was left of the review of 10 December 2026 was the list
itself. Between the count and the first thing to pick stood a brief of up to four lines and a Show list whose
departments, and how much each had left, were hidden until it was opened. A product with twenty items scanned was
ten lines of numbers, each with a red Not going. And at 320 wide with text at 1.3 times, the stage beside the job's
name ran 13px off the side of the page.

## Decision

1. **Whose kit is the app's Views buttons**: All and each department on the list, each with how many products are
   left, or "done". One press, the counts in sight, the same part used on every list page. Shown when the list has
   more than one department. The choice is kept on the phone as before, and a head of department still starts on
   their own.
2. **The order** (by department, or by where it's kept) is chosen less often: under the bar's **More** on a phone
   ("List by where it's kept" / "List by department"), and an **Order** list on a desk. It now applies within a
   department too.
3. **On a phone the brief is its first line**, when and where, with the rest (due back, vans, load) behind
   "More: vans, load". A desk shows it whole.
4. **More than two numbers scanned for a product fold to one line**: "4 scanned" and the numbers, cut short at the
   edge; opened, each number has its Not going as before. Two or fewer stay as they were, since they fit a line.
5. **Not going is in the ink**, not the accent: it is a line's own way out, in words (ADR 0239), and a red link
   beside every number read as a column of things gone wrong.
6. **The head**: on the pick list the stage and when wrap under the job's name when they don't fit beside it.

## Design

- **Job of the view:** get the kit out or back, and know at each scan that it took.
- **For:** *Time Scarcity* (the first thing to pick is nearer the top; whose kit is one press); recognition over
  recall (what's left per department is read, not opened); *Salience* (red is left for what is wrong).
- **Heuristics:** aesthetic and minimalist design; consistency (the Views part, the button levels); flexibility
  (the brief and the numbers are still a press away). Checked at 390 wide and at 320 wide with text at 1.3 times:
  nothing runs off the side.
- **Departures:** none.
- **Left open:** the same head on a job's own page may run off a 320-wide phone at large text in the same way; it
  was fixed here only, where it was measured.

## In the phone apps: the bar is put away while the camera is on

Colly, trying step 2 on the iPhone the same day: the app's bar (mark, search, bell, the way back) sat a band down
the screen, between the camera's buttons and the list, with the room it keeps for the clock empty above it. While
the phone's camera is on (`body.native-scan`) the bar is not drawn and the page starts under the camera's
buttons. This holds wherever the apps scan, not only the pick list: it is the same band. Stop camera brings the
bar back; the foot's tabs stay.

Colly, a minute later: the change between the two views should move, as the other new parts do. Opening: the
page's top edge travels down to the foot of the band (slow, emphasized enter), the camera showing above it as it
goes; the camera's buttons come down into place and its frame grows in. The page is held where it was: scrolled
back by the height the bar took, and at the top of a page, where it cannot scroll, it slides that last part.
Closing runs the other way at the base duration with the exit curve, the bar fading back, and only when it has
landed does the page go back to scrolling with the window. Only `top` and a margin move: a transform on the
page's box would carry the fixed foot and the pick bar with it. Reduced motion: the views change at once and the
camera's buttons fade. Checked in a browser standing in for the app (the row under the finger keeps a steady
path in and out, at the top of the page and scrolled; the foot never moves). Not seen on a phone before merging.

## Consequences

- Phone tests press a Whose kit button where they chose from Show, and More for the order.
