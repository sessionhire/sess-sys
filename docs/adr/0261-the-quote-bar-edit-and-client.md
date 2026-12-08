# ADR 0261: The quote bar on a phone: Edit and Client, one round button between them

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, 8 December 2026, on the design canvas "Quote action bar: build and client modes". Of three
  designs for the bar at the foot of a phone's Quote tab, he asked for "a mix of 2 and 3": design 3's bar, which carries
  the total and Saved so the figures strip can scroll away, with design 2's other mode as a button at the end of the
  row. He kept the three buttons (Add kit, Add crew, More) at full length, and asked for the mode to be "a single button
  toggle that shows the icon corresponding to the hidden functionality … a one push toggle": a person while editing,
  for the client side, and a pencil on the client side, to edit. Then: "Extremely important to design an amazing slick
  transition between the two modes so it feels good to switch between", and "do that and merge in".
- **Builds on:** [ADR 0104](0104-stages-tasks-and-one-next-button.md) (one Next, docked over the bar on a phone),
  [ADR 0166](0166-send-the-quote-from-next.md) (Next is the draft's Send on the Quote tab) and
  [ADR 0161](0161-the-job-heads-right-hand-column.md) (the pie in Next).
- **Changes:** ADR 0166 on a phone. Next on the Quote tab is now two sides, and the draft's Send is on one of them.

## Context

Building a quote on a phone is mostly adding to it: Add kit, Add crew and the rarer ways under More sit at the foot of
the lines, a scroll away from wherever the last line was changed. Next, under the thumb, held Send quote and Download
PDF, which are wanted once, at the end. The figures strip stuck at the top took a row of the screen for numbers that
change only as lines do.

## Decision

On a phone (under 640px), while a draft with lines is open on a job's Quote tab and Next would be its Send, Next is the
**quote bar**:

1. **What it comes to and how it stands, over the buttons:** the amount before VAT, and the strip's own words for
   whether it's saved ("Saved", "Saving…", "Line 3 not saved"). The figures strip at the top of the quote then scrolls
   with the page instead of sticking; the margin and the amber chips are in it, a scroll up.
2. **Two sides.** **Edit:** Add kit, the one red, then Add crew and More. Each opens its way in at the foot of the lines,
   as the button there does, and the page glides down to it (motion.md, scrolling within a view). **Client:** the
   draft's Send, as Next has been since ADR 0166 (Send quote, Generate PDF, or what stops it), and Download PDF.
3. **One round button at the end** shows the side that's away, a person for Client while editing and a pencil for Edit
   on the client side, and one press brings it out. It isn't on or off: its name says what it does ("Client: send the
   quote and its PDF", "Edit: add kit, crew and more"), and its hover says which side is out and what a press brings.
4. **Where it starts.** A draft that opens finished starts on Client, so Send is under the thumb as it was. One being
   built from nothing, or with something still to finish, starts on Edit. Once turned, the side stays where it was left
   for the visit, job by job.
5. **The switch** takes about half a second, as the canvas's prototype did (Colly, 8 December 2026, told the app's ran at 240ms: "The
   slower transition is fine for this. Let's go with that"). The round button presses in and pops back, a ring leaves it and
   a faint glow spreads over the bar from it. The side going tucks into the round button, the nearest button first; the side
   coming slides out from under it, the far button first. The red never goes: its width springs to the words it now holds, a
   little past and back, and its words roll, up to Client and down back to Edit. The round button's icon turns over, the new
   one springing in. Under reduced motion only the fades are left, at `fast`; nothing moves, turns, grows or glows.
   (First merged at 240ms on the system's curves, in two `fast` halves; changed the same evening.)
6. **Both sides are drawn all the time**, the one away hidden and inert, so the row's height doesn't jump, and a screen
   reader and the keyboard meet only the side that's out.

A desk keeps Next in the job's head, unchanged; the strip still sticks there. A job past Quoting keeps its own Next, and
an answer from crew to check keeps the plain dock, so it isn't hidden under a side that's away.

## Design

- **Job:** on a phone, the one place under the thumb for what the quote needs now: adding to it while it's built, sending
  it when it's done.
- **For:** Default Effect: the side that opens is the one the work is at (built from nothing: Edit; opened finished:
  Client). The way to the other is always in the same place, one press, and says where it goes.
- **Heuristics:** visibility of status (what it comes to and whether it's saved, always in view while the strip scrolls
  away); recognition rather than recall (the round button shows the side that's away; each side's buttons are verbs and
  objects); user control (one press back, and the choice is kept). Open 2: a quote built from nothing takes one press
  more to send than it did, the Client side being away. It is the price of Add kit under the thumb while building.
- **Departures:** the mode is one button showing the other side, not a toggle with a pressed state (rule 5's
  `aria-pressed`): Colly asked for a one-push button, so its name says what a press does now (rule 10). Rule 17 (a mode
  shows itself twice) is met by the side's own buttons, words that differ, and the round button's icon. The bar's
  "Saved" stays quiet grey, not the canvas's green: a lasting state at rest isn't a confirmation. The switch runs about
  500ms with a spring that overshoots, past motion.md's 240ms ceiling and off its curves, and the press pops, rings and
  glows: Colly's call, for a switch made many times a day, once he knew the shipped one ran at 240ms.
- **Learnings:** a mode switch a person makes over and over was wanted slower and springier than the 240ms ceiling allows,
  the motion itself being the feedback that the two sides are one bar: a case for motion.md to weigh (a "signature"
  transition with its own longer budget). A two-sided bar on a phone is a pattern the design system doesn't have yet.

## Consequences

- On a phone the strip at the top of the quote no longer sticks while its draft has the quote bar.
- A quote built from nothing on a phone is sent by bringing Client out first; the tests that send one do so.
- The buttons at the foot of the lines stay as they are, so the way in is the same from the bar or from the page.
