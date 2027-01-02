# ADR 0242: The finish: a move between screens, text that follows a larger-text setting, and shorter pages for crew

- **Status:** accepted; every page opened from a link follows larger text too, by [ADR 0377](0377-every-page-opened-from-a-link-follows-larger-text.md)
- **Date:** 3 December 2026
- **Asked for by:** Colly, 3 December 2026, who read the [full audit](../progress.md) of that day and said to build its
  five steps in order. This is the last of them: findings U5, U6, U8 and U9.
- **Builds on:** everyone reads everything but money ([ADR 0034](0034-roles-and-what-each-can-change.md)), the Menu
  ([ADR 0035](0035-the-menu-and-you.md)), dark by default ([ADR 0036](0036-desk-layout-sidebar-and-dark-by-default.md)),
  Home ([ADR 0033](0033-home-and-finding-your-way-around.md)), a jump within a screen glides
  ([glide.ts](../../web/src/glide.ts)), the freelancer's page ([ADR 0114](0114-freelancer-links-remember-phones.md))
  and content first on a phone ([ADR 0238](0238-content-first-on-a-phone.md)).

## Context

The audit's last step was the finish: things that work and read as unfinished beside the systems the app is measured
against.

- A screen replaced the last with no movement, so going into a job and coming back out looked the same as changing
  place on the bar.
- Text sizes were fixed. Someone who had set their phone to larger text got the app at the same size as everyone.
- The phone's status bar was the brand red over a dark app: a stripe of another colour above every screen.
- On the planner the names of people and vans were under 11px, and a month's blocks and a day on the calendar were
  smaller than a finger.
- A busy freelancer's page was nearly seven phone screens long, most of it bookings months away, each in full.
- Staff crew had Home's four views to choose from, three of them the office's, and a Menu with places that hold only
  the office's or the warehouse's work.

## Decision

1. **A press that goes deeper, or back out, slides the screen across, on a phone.** Into a job, a client or a
   product the new screen comes in from the end across the whole width, over the old one, which gives way a quarter
   of the width and dims by half; the way up runs the other way, the deeper screen sliding off the one it came from.
   Both take the design system's time for a transition (240ms) on its standard easing. Only a press on a link in the
   screen moves it.
   *Amended the same day (1.283.10).* As first built it was the system's forward and reverse to the letter: one large
   offset (24px) with a fade, the new screen over 240ms on an easing that does most of its travel at the start. On
   Colly's iPhone that was over before the eye caught it, and read as no move at all: measured, the new screen was
   within 4px of its place and four fifths drawn 60ms in. The distance is now the screen's own width, multiplied by
   the system's travel so reduced motion still takes it to nothing. The bar's places are side by side, so they change at
   once; so does the browser's own Back, which a phone already draws its own way; and a desk, where the places and the
   list stay put, has no move. Under reduced motion nothing travels and the screens fade (in 120ms).
   The browser draws it (a view transition), so nothing in the page is out of its place while it runs and a quick hand
   lands on the new screen. The bars stay still: the places, the top bar and a new version's notice. A browser without
   view transitions changes the screen at once, as before.
   Colly's rule of 7 November stands: a jump within a screen glides up or down, a move to another screen arrives at its
   place. The two are still told apart, by the way they travel.
2. **Text follows a larger-text setting, up to 1.3 times.** Every text size in the app is the design system's times one
   number. The number is the phone's own text size where the browser gives it (Android), the system's text size on an
   iPhone or iPad (read from its body text style), or the browser's default size where someone raised it. Never smaller
   than the system's sizes. The most is 1.3, about the largest of a phone's everyday sizes: every main screen was
   measured at it on a 390px phone with nothing cut and no sideways scroll, where at 1.5 a list's rows began to break.
   Past it a pinch still zooms. At a larger size a row's side wraps to keep to about half the row, and a chart's dates
   stay at their size, as a column is only as wide as the chart leaves it. The freelancer's own page follows the same
   rule.
3. **The status bar is the page's ground.** Dark as the app opens, light where this device chose light, and in step when
   the theme changes. The pages opened from a link follow the phone's own light or dark.
4. **On the planner, a finger's size.** Row names are the caption's size (12px, 13px on a phone). Under a finger a
   month's days are 36px wide, so a block one day long can be pressed, and a block and a calendar's job are 44px tall.
   Under a mouse nothing changes. A list's Views and "Also here" links are 44px.
5. **A freelancer's page says in full what is soon.** The next booking always, and up to three within the next seven
   days; the rest are a line each that opens. Two or more offers that ended are one card with a line each.
6. **Staff crew get Home as their own day, and a shorter Menu.** A role that doesn't run crew has no Views row on Home:
   Home is Me. The Menu leaves out Clients, Labels and Counting for them.

## What stays as it was, and why

- **Everyone still reads everything but money.** Clients, Labels and Counting open for staff crew by their address
  and from a job's own links, and an area's own row still lists them. The Menu is shorter; nothing is locked.
- **A month's day heads** stay two letters and a number ("Tu 1") with the full day spoken ("Tue 1 Dec: open its
  week"). Three letters do not fit a day's column on a desk. The steppers and "+ Quote" now say names that start with
  the words shown.
- **The app's own corners** stay its own; the few written by hand that match a role now use it.
- **Accessibility sizes past 1.3** are not followed. The screens that would need rebuilding for them are the dense
  ones (the planner, the quote editor), and a pinch zooms them today.

## Consequences

- The move cannot be seen in a browser without view transitions; nothing else changes there.
- The move was checked in Chrome's engine and, for the screen's own slide, in Safari's (the copy of it that runs on
  a test machine draws the slide but not the bars' pictures, so the bars were checked in Chrome's only). A real
  iPhone is still the proof.
- The move waits for the new screen to be drawn before it starts, at most 400ms, so a slow screen still changes.
- Where a move is drawn, the address changes a frame or so after the press, once the browser has its picture of the
  old screen. If the address changes again in that gap (a second press, a place on the bar, a link opened from
  outside), the later one stands and the first press is dropped. A browser test that presses a link on a phone waits
  for the screen it pressed for before it reads the address or goes elsewhere.
- The text size on an iPhone could only be checked by reading the rule, not on a phone: the number is held between 1
  and 1.3 whatever the phone says, so the worst a wrong reading can do is text 1.3 times the size.
- A month on a phone is wider than before (31 days at 36px) and scrolls sideways, as it already did.
