# ADR 0276: The Stock catalogue scans on a phone as the pick list does

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: "For the scan for the catalogue screen too can we do the same better camera
  interface and transition that we did for the pick list".
- **Builds on:** [ADR 0272](0272-the-pick-bar-on-a-phone.md) (the pick bar), [ADR 0273](0273-the-camera-band-and-the-list-follows-the-scan.md)
  (the camera band), [ADR 0275](0275-a-tidier-pick-list.md) (the apps' camera view and its move) and
  [ADR 0016](0016-camera-scanning.md) (what a read does in the Stock search).

## Context

On a phone the Stock catalogue's Scan sat beside the search and opened the camera in the page as a square as wide as the
screen. The item read showed under it, below the fold of a 390 by 844 phone, and scrolling down the list to look took the
camera away. The pick list had just been rebuilt for the same hand on the same phone: Scan in a bar in the foot, the answer
to the last read over it, and the camera held in a band at the top while the list moves under it. Two ways of scanning in
one warehouse app is one too many.

## Decision

1. **The pick bar and the camera band are shared parts** (`web/src/stock/ScanBar.tsx`, `scan.css`): `ScanBar`, the foot's
   bar with Scan as its one filled button, the answer over it and room for other buttons and More; and `useScanBand`, which
   holds the camera under the top bar, keeps the page's scroll padding clear of it, and closes it with a move. The pick list
   uses both, as before; the catalogue uses both now.
2. **On a phone the catalogue has a scan bar** in the foot: **Scan a label**, which reads Stop camera while the camera is
   on. The search keeps no Scan of its own there. Over a phone's width nothing changes.
3. **The answer to a read is in the bar**: the item's row, as the catalogue lists items (where it is, out with which job,
   can't go out), a tap from its page; a label put on an item; a new label, with what to do; or a code only the search can
   place. Each new answer comes up into place, so a second read of the same kind still shows it was heard.
4. **A read that asks for more brings the page to it**, under the camera: a new label to the form that says what it's on, a
   code put in the search to what it finds. A product's own code still opens the product.
5. **In a phone's browser the camera is the band**, held under the top bar. Turned on with the page at its head, the page
   glides up until the band is held, with the list straight under it; already in the list, the page stays.
6. **The band opens and closes with a move**, in the browser as the apps' camera does (ADR 0275), and on the pick list too:
   it opens down out of the top bar on the system's slow duration and emphasized curve, the list making room as it goes,
   and closes back up into it a little quicker on the exit curve, the list rising into its place rather than jumping.
   Reduced motion: it is there or it isn't.
7. **One red on the screen** (ADR 0239): the bar's Scan is filled while it is the one next thing. While the page shows another
   filled button (New product's form, a new label's form, the pick list's report of damage), Scan steps down to an outline,
   since that form's submit is the next thing then. A short list still leaves room for the band to come up to the top bar.
8. **In the phone apps** the camera is already the apps' own band, with the app's bar put away and its move (ADR 0275); the
   catalogue gets the bar and the answers in it.

## Design

- **Job of the view:** find a piece of kit, or say what a label is on, by holding the phone over it.
- **For:** *Time Scarcity* (the camera and the answer stay in sight while the list is read, so nothing is scrolled back to
  between labels); consistency and standards (one way of scanning in the warehouse, the pick list's); visibility of system
  status (each answer moves into place in the bar).
- **Colour:** the bar's Scan is the brand red as every filled next step is; the answers are neutral, as a lookup is not a
  success or a failure. Nothing new.
- **Heuristics:** nothing moves under the finger (the page moves after a read, when the hand holds the phone over kit, or
  as the camera opens, never after a press in the list); user control (Stop camera is always in the same place).
- **Left open (rated 2):** in a browser the top bar stays over the band, as on the pick list; only the apps put theirs
  away, since there the camera is behind the page. The catalogue's own strip of parts (Catalogue, Pick lists, Kit short)
  goes under the band while the camera is on.

## Consequences

- The scan bar's and band's styles moved out of the pick list's into `scan.css`, with class names that are no longer the
  pick list's (`scan-bar`, `scan-bar-state`, `scan-band`); the pick list's answers keep theirs.
- Browser tests of the catalogue camera at phone size go through the bar; the in-page camera is tested at a tablet's width.

## Amendment, 10 December 2026 (1.341.0)

Colly tried it in the iPhone app. Two things changed:

- **The strip of parts lines up under the apps' camera.** It stopped where the app's bar would be, even with the bar put away. On an iPhone that left a gap the height of the clock and island, and the page showed through it. It now stops at the top while the bar is away. It also hears the page scrolling in the app's own box, so it marks the part in view again.
- **One Stop camera in the apps.** The camera strip's own Stop camera goes while the scan bar has one, as it does in a browser's band.
- **Every list's search clears in one tap** (`SearchField.tsx`): an × at the field's end once anything is in it. Colly asked for it after a scan had filled the catalogue's search.

