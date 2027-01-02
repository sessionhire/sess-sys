# ADR 0240: A layout for the desk: views in the sidebar, settings as a list of sections, fields at a form's width

- **Status:** accepted; the sidebar is the screen's height and the open area's list of pages scrolls inside it, and a form's buttons are as wide as their words, by [ADR 0383](0383-at-a-desk-the-sidebar-fits-the-screen-and-paper-gets-every-row.md); on a phone a Company section's own page is titled by the section's name, by [ADR 0385](0385-a-link-page-says-what-the-app-says-and-a-tap-lands-where-it-was-pressed.md)
- **Date:** 3 December 2026
- **Asked for by:** Colly, 3 December 2026, who read the [full audit](../progress.md) of that day and said to build its
  five steps in order. This is step 4, findings U2 and U7.
- **Builds on:** the sidebar on a desk ([ADR 0036](0036-desk-layout-sidebar-and-dark-by-default.md)), an area's pages in one row
  ([ADR 0041](0041-where-things-live.md), [ADR 0082](0082-one-page-head-and-calmer-pages.md)), the list beside a record in Stock, Admin
  in parts (ADR 0082), and content first on a phone ([ADR 0238](0238-content-first-on-a-phone.md)).
- **Changes:** where an area's row of views is drawn on a desk. Colly's rule for a list page (10 November 2026) is the
  title and its add, the search, the Views switcher, Sort and Filter, the list, with the same Views part everywhere.
  On a phone and a tablet that stands as it was. From 900px the same part, with the same links under the same name, is
  drawn in the sidebar under the area's place. `Views` in `web/src/Views.tsx` decides it in one line; taking the rail's
  slot away puts the row back in the page.

## Context

From 900px the app had a sidebar and a page 1,200px wide, and everything inside was the phone's layout made wider. A
switcher of four views ran 1,168px, each button 290px. The sidebar held five places and a screen of empty space. Fields
in Admin, Leave and Roles ran 1,134px, and one button as wide. The Board's six columns shared the page at 185px each,
a card's words 130px wide. Admin › Company was eighteen cards one under another, thirteen screens of a phone, with a
filled Save on nine of them; Venues was seven screens, Repairs six, the price list seventeen.

Material's window classes and Apple's guidelines agree on what a wide window is for: the places and the places within
them down the side, a list and what is chosen from it side by side, controls as wide as what they hold, and forms held
to a width a line reads at. Settings are a list of topics that each open.

## Decision

1. **An area's views are in the sidebar, under its place** (from 900px). The row and its "Also here" line become a
   list straight after the area's own link, tied to it by a line down from its picture: the views first, then the
   other places under a quiet heading, with their counts at the end of the row. The one you are on is in the ink,
   bold, with the accent on the line. A keyboard meets them straight after the area. Rows are 36px for a mouse, and
   44px where the pointer is a finger.
2. **They stay there beside a record.** A screen with no row of its own (a job, a client, the price list) leaves the
   place unclaimed and the sidebar draws the area's row itself, so the places under an area do not come and go, and
   nothing under them in the sidebar moves. Beside a record no view is marked unless the address is beneath one: a
   client's page marks Clients, the price list Money, a job nothing.
3. **A switcher is as wide as its words** from 640px (Home's Company, Department, Warehouse and Me; an area's row on a
   tablet). On a phone the views still share the row.
4. **A field stops at a form's width**, 640px, from 900px. In a narrower column or a table it keeps the column's
   width. A search box stops there too, with its list the page's width under it. Admin's cards are held to a width
   that goes with it.
5. **The Board's columns are at least 248px** from 900px, and the row scrolls sideways past the page's edge, the edge
   with more past it fading, as it does on a phone.
6. **Admin › Company is a list of sections that each open.** Five groups (the company, quotes and prices, stock,
   crew, who sees what), each section by its name, a line on what it holds, and for a switch whether it is on. A
   section opens alone at an address of its own (`#admin/company/quotes`), so a sentence elsewhere in the app that
   sends someone to a setting lands on that setting. On a phone the list and a section are a page each and the bar's
   way up goes back to the list. On a desk they stand side by side: the list down the left, kept in view, the open
   section beside it, and the first section open until another is picked. The list never moves when the section
   changes. A move to a section lands on its heading and names the tab after it.
7. **A long list shows its first rows**, with the rest a press away and the search over them all: twenty clients and
   twenty venues, five repairs of each kind (what cannot go out first), four prices in each department.

## Consequences

- A desk's page starts with its title, its search and its list. Stock's catalogue has 240px more of its first screen.
- The page's "Views" part is not drawn on a desk. The row is one part drawn in one of two places, so a test or a
  screen reader finds it by the same name in both.
- Admin › Company shows one section at a time, so one filled Save, which settles what ADR 0239 left open. Its "On
  this screen" strip is gone with the long page.
- Eleven links and browser tests that opened `#admin/company` and looked for a card now open the section's address.
  The old address still works: it is the list, with the first section open beside it on a desk.
- The Board scrolls sideways on a desk where it used to fit. Fewer columns are on screen at once, each readable.
- Left as they are: a job keeps the page's full width and is not opened beside the jobs list (put to Colly as a
  choice); Stock's list beside a product stands as it was.
- Measured on the bench copy at 1,440px: Admin › Company on a phone went from 12.9 screens to 3.7; Venues 5,884px
  to 2,565px; Repairs 4,282px to 3,130px; no field over 640px on any screen; no sideways overflow of the page.
