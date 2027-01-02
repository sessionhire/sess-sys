# ADR 0377: Every page opened from a link follows the phone's larger text, and its way back is a full press

- **Status:** accepted; links that sit one over another on these pages are 44 px boxes of their own, and the walk presses the edges of every link, by [ADR 0385](0385-a-link-page-says-what-the-app-says-and-a-tap-lands-where-it-was-pressed.md)
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 35, two of its counts).
- **Amends:** [ADR 0242](0242-the-finish-moves-text-size-and-shorter-pages.md) (text that follows a larger-text setting)
  and [ADR 0114](0114-freelancer-links-remember-phones.md) (the freelancer's page).

## Context

The app follows a phone's larger-text setting (ADR 0242), and so did a freelancer's own page and the vehicle page. The
other pages a person opens from a link did not: the call sheet, the timesheet, the photos, the help and broken-kit
pages, the client's quote and the rest stayed at one size however large the phone's text was set. The audit counted 2
of 22 that followed it. These are the pages read outdoors, one-handed, by the people most likely to have their text
turned up.

On eight of a freelancer's pages the way back to their own page was a line of text 24 px tall. On the call sheet and in
the app it is 44 px.

## Decision

1. **Every page drawn by the server for a link follows larger text.** Each one carries the text-scale line and the
   small script that reads the phone's setting, the same two the freelancer's page has. That is the call sheet (both
   shells), timesheet, photos, buy, help, broken kit, add products, debrief, reports, load-out, wiring plan, venue plan,
   documents, the join and sign-in pages, the link check, the client's quote and its 3D room, the "link gone" and
   "sign in with Google" pages, and the vehicle page with no vehicle.
2. **Sizes on those pages go through the scale.** A size written in rem follows by itself, since the page's root size
   scales. The few still written in px (on the client's quote, the timesheet, reports, buy and the join page) now go
   through `sized()`.
3. **The two pages with their own script rules name the script.** The venue plan and the quote's 3D room have their
   own policies for what may run; both now allow the text-size script.
4. **The way back is one shared rule.** `.back` in the pages' shared CSS is as tall as a control (44 px), bold, and as
   wide as its words. The eight pages' own rules for it are gone, and so is the call sheet's copy.
5. **One browser test walks them.** It opens a freelancer's page with a past call, a call today, a timesheet and a buy
   request, follows every link under it, then the client's quote, join, link check, sign in, privacy and two dead
   links, and on each checks at the largest size on a phone that the text has grown, nothing runs off the side, and the
   way back is at least 44 px. The wiring plan, venue plan, 3D room and load-out are checked in their own tests with
   the same helper.

## Consequences

- A page added later that is opened from a link fails the walk if it leaves the two lines out and is reachable from a
  freelancer's page. One reached another way needs adding to the walk by hand.
- Text drawn inside a plan (an SVG's labels) scales with the drawing, not with the text setting, and is left out of
  the check.

## Left out

- The other counts of finding 35: dates written by hand, sheets built separately, Close drawn two ways, small things
  to press, the page title at a desk and the "nothing here yet" lines.
