# ADR 0272: The pick bar on a phone: Scan, the answer and Add kit at the foot

- **Status:** accepted; when the camera can't be turned on the number box comes out and the bar's button reads "Put the camera away", by [ADR 0382](0382-a-small-phone-opens-on-what-it-is-there-for.md)
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: "a more thorough design check of the pick list flow, especially on mobile
  which is more likely to be used when picking. Things like using a similar sticky footer for the common actions, with
  the camera/scan function being part of that as it's the primary common use." Of the review's four steps he chose the
  first as drawn: the bar at the foot, the camera at the top, the switch between the two ways inside More.
- **Builds on:** [ADR 0017](0017-pick-lists-and-scanning-out-and-in.md) (pick lists and scanning),
  [ADR 0104](0104-stages-tasks-and-one-next-button.md) (one Next, docked over the bar on a phone),
  [ADR 0239](0239-three-levels-of-button-and-more.md) (one fill a view) and [ADR 0261](0261-the-quote-bar-on-a-phone.md) (the quote bar,
  the first time a screen's own work took the foot).
- **Changes:** on a phone, the pick list's foot. It held the job's Next as words ("Next · Pick kit · 0 of 14 out"); it
  now holds the pick bar.

## Context

Picking is done on a phone, one hand on the kit. The review of 10 December 2026 found that what is pressed most was
furthest from the thumb, and that what a scan said was lost as soon as the list was scrolled:

- **Scan** was a small outline button at the top of the page, beside the number field.
- **The answer to a scan and its Undo** were in the scan box. In a browser the camera opens in that box, in the page,
  so reading down the list took the camera, the answer and Undo out of sight together.
- **Add kit** was a fold under the last row of the list, and **Print** above the first.
- **Which way** (Going out or Coming back) was said once, at the top.
- The foot held a line of words and nothing to press.

## Decision

On a phone (under 640px), for someone who may move kit, the foot of a job's pick list is the **pick bar**:

1. **How it stands, over the buttons:** which way ("Going out", "Coming back", or "Due out today" on the job's days
   with kit still to go) and how far ("50 of 92 out", "3 back, 2 still out", "All 14 out: ready to load"). A thin line
   on the bar's top edge fills as the list does. It is for the eye: the page's own count is what a screen reader hears.
2. **The answer to the last scan takes that line's place**, in its tone, with its **Undo** beside it, and what else
   that answer offers (not in the case after all; coming back, **Report damage**, which opens the report in the box at
   the top). Scans that weren't recorded stack over it until dismissed. The design system's scan box rule asks for
   exactly this: Undo beside each answer on a strip docked at the foot.
3. **One row of buttons.** **Scan out** or **Scan back**, the one fill, which reads **Stop camera** while the camera
   is on; **Add kit**, going out, for those who may add, which opens the Add kit form at the foot of the list and
   glides to it; **More**, opening upward: Type a number, Print to pick (or check back) by hand, the other way
   (Coming back / Going out, once kit has gone out) and Open the job.
4. **The scan box is out of sight until it is wanted.** It comes out at the top, and the page glides to it, when the
   camera is on, when Type a number is chosen, or to report damage. It stays in the page while away, so a hand-held
   scanner's read still lands in its field without the page moving. Once out to type, it stays until put away from
   More: closing it when the field lost focus moved the list under a finger on its way to a row.
5. **A desk is as it was**, and so is a phone for someone who can read the list and not move kit: they keep the words.

The list's own Add kit opener, the Print button and the switch at the top are not drawn on a phone while the bar is
there, so each thing has one place.

## Design

- **Job of the view:** get this job's kit out of the door, or back in, and know at each scan that it took.
- **For:** *Time Scarcity* and one-handed use: the next press is always the same button in the same place.
  *Feedback at the point of action*: the answer is beside the button that asked for it. *Loss Aversion*: Undo is in
  reach for as long as the answer is, not a scroll away.
- **Heuristics:** visibility of system status (which way, how far, the last answer, all in the bar); user control
  (Undo beside each answer); consistency (the bar follows the quote bar's shape and the button levels); nothing moves
  under the pointer (the bar's buttons keep their places whatever the line above them says).
- **Departure:** the design system's page action rule gives the dock's fill to the job's Next. Here, as on the quote
  bar, the screen's own most-pressed action takes it. The pick list is itself what Next sent the person to.
- **Left open (rated 3):** in a browser the camera still opens in the page at the top, so with it on and the list
  scrolled the picture is out of sight, though the answer no longer is. Pinning it as a band, as the phone apps do, is
  the next step. The order of the list stays in Show above the first row until the list is tidied.

## Consequences

- The bar is about 120px tall, and taller while an answer runs to several lines; the page's foot padding grows with it.
- Phone tests press More for Coming back and for printing, and read the bar for the count.
- The same code runs in the iPhone and Android apps, where the camera already pins itself at the top.
