# ADR 0238: Content first on a phone: a page under an area shows its way back, "Also here" is one row, departments are in Filter

- **Status:** accepted
- **Date:** 3 December 2026
- **Asked for by:** Colly, 3 December 2026, who read the [full audit](../progress.md) of that day and said to build its
  five steps in order. This is step 2, finding U1.
- **Builds on:** the areas' rows ([ADR 0041](0041-where-things-live.md), ADR 0077, ADR 0082), the order of a list
  page ([ADR 0141](0141-a-list-page-tells-its-story-in-order.md)) and Filter and sort on a long list (ADR 0099).
- **Changes:** the review of 11 November 2026, finding 8, which had the "Also here" places wrap over as many lines as
  they took, on every page of the area.

## Context

On a 390 by 844 phone, Stock's first screen held a title, four views, nine "Also here" links over three rows, the
section strip, the search and eight department pills, and no products. Repairs, Testing, Labels and Counting each
drew the same views and the same nine links again, about 256px of the screen, above their own title's content. The
first person on People was 709px down. Material 3 and Apple's guidelines both start the content under one compact bar
and put secondary places behind one control or one scrolling row.

The order Colly set for a list page on 10 November 2026 stays: the title and the add button, the search, the views,
Sort and Filter, the list.

## Decision

1. **A page under an area shows its way back and its title on a phone, not the area's row again.** Clients, Venues,
   Photos, Money, Labels, Counting, Testing, Repairs, Vehicles, the Purchase list, Add products, To finish, Skills,
   Roles, Leave, Timesheets and the Leaderboard are places beneath an area, and each already has the area's way up in
   the bar ("‹ All stock"), back to the view the area was left on. Below 900px the row of views and the "Also here"
   line are not drawn on them. Going from one of them to another is by the way up and the line there: one press
   more, on a move that is rare, for 256px on every visit.
2. **From 900px nothing changes.** There the places are a sidebar, the row and the line take one line each, and the
   line still marks the page that is open.
3. **"Also here" is one line on a phone, and scrolls sideways**, as the row of views over it does, with the same fade
   at the edge that has more. Its places keep their order, so each stays where it was learnt. A count beside a place
   past the edge is not in view until the line is scrolled; the same counts are on Home, where they are waiting on
   the reader, and the fade says there is more.
4. **A catalogue's and a repairs list's departments are in Filter**, as pills under the word Department, where the
   Jobs list has kept its own since ADR 0141. One on shows in the button's count and as a chip under it that takes it
   off, with how many of how many are showing, so a catalogue that is only Lighting never looks like the whole of it.
   Pressing the pill that is on takes it off, so there is no "All" pill. On the catalogue every department with a
   product is there; the fold that hid departments of one product is not needed inside a panel.
5. **The line about bringing many people in from a spreadsheet is inside New person**, shown once that form is open:
   where people are added, as the audit of 5 November asked, and not a line over the list every day, as Colly's rule
   of 10 November has it for anything about bringing data in.

## Consequences

- On the bench copy at 390 by 844, the first product is in view on Stock (three of them, where there were none), the
  first repair starts 420px down (it was about 750px), and the first person 610px down (it was 709px).
- A phone on Repairs reaches Testing in two presses, not one.
- The department a catalogue is narrowed to is no longer seen at a glance when it is "all of them": the list starts
  whole, and Filter's count and chip say when it isn't.
- The desk layout is step 4 of the same audit: the views move into the sidebar there.
