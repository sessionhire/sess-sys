# ADR 0216: Admin › Use: who used the app, which screens, and where they went next

- **Status:** accepted
- **Date:** 29 November 2026
- **Asked for by:** Colly, 29 November 2026, as step 2 of the use analytics ("users/page views/paths/flows"), with
  "go" once step 1 was up.
- **Builds on:** [ADR 0215](0215-a-record-of-the-screens-people-open.md) (the record this reads),
  [ADR 0054](0054-charts-on-home.md) (the app's one column chart), [ADR 0082](0082-one-page-head-and-calmer-pages.md) (Admin in parts).

## Context

Step 1 keeps each screen opened. A table nobody can read answers nothing: Colly asked for users, page views and
paths. Step 3 will set the expected journeys beside the observed ones; this step is the plain reading of the record
that step 3 stands on, and is useful by itself for "does anyone open this?" and "where do people go from here?".

## Decision

A new part of Admin, **Use**, for directors only (the `company` ability, as the record is), after Data.

- **One stretch for the whole page:** the last 7, 30 or 90 days, remembered on the device. Days are Ireland's.
- **People using the app each day:** the app's column chart (Home's, reused as it is), one neutral series, with the
  same numbers as a table. At 90 days a column is a week from its Monday, counted on the server, since a person who
  came on three days of a week is one person that week and the days can't be added up to say so.
- **Who used it:** each account with its screens, visits, days and last day. Names are the accounts', as History.
- **Screens opened:** names down, the most opened first, each with how many times, by how many people, and a bar as
  long as its share of the most opened. Twelve, then Show all. A screen is said in words (`screenWords` in
  `shared/src/use.ts`: `#jobs/:id/crew` is "Jobs › a job › Crew"); the shape stays the key.
- **Before and after:** for the screen picked (the most opened to begin with; picked from the list, a select, or by
  pressing a row in either list, so a path can be walked a step at a time): where people were just before it and
  where they went next within the same visit, each as a share of the times it was opened, with "Started here" and
  "Stopped here" for a visit's ends. Where a visit stops is where to look for a dead end.
- **Pages opened from a link:** the server's own pages, counted, with a line saying nothing says who opened them.
- **The switch** (ADR 0215) sits at the foot of the page it feeds, moved from Admin › Data.

Three read-only addresses, all directors': `/api/use/summary?days=`, `/api/use/around?days=&screen=`, and step 1's
`/api/use`. Nothing is kept on devices: it needs signal, and says so.

## Consequences

- Before and after is one step either side. Whole journeys, with the actions from History between the screens, are
  step 3.
- With sign-in off (a demo copy), everyone is "Not signed in" and people are counted by device.
- Home's chart styles now apply inside `.use` as well as `.home`; the chart takes the names of its phone pages as an
  option, since thirteen weeks aren't "First week" to "Fifth week".

## Rejected

- **A dashboard of tiles and trends.** The question is where paths differ, not whether a number went up.
- **A flow diagram (Sankey) of every path.** Unreadable on a phone and past a dozen screens; a step at a time from a
  picked screen reads on any width, and step 3 draws the journeys that matter against what was expected.
- **Per-person paths on this page.** The record has them and step 3's download will give them; here they would turn
  a page about the app into a page about a colleague.
