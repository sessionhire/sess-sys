# ADR 0309: What came with kit is listed under it

- **Status:** accepted
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026: "when you add a package, can we indent the items within the package? So that the
  package name shows up on the same level as the other products?", and of a video rack added with its accessories, "all the
  items in the video rack should appear indented underneath the actual master video rack".
- **Amends:** [ADR 0245](0245-kit-that-brings-its-accessories.md), step 2 (a kit line didn't remember what it came with) and
  [ADR 0116](0116-a-package-is-a-shortcut-for-its-kit.md), point 7 (a package's kit was added to lines already there).

## Context

On a quote, a package's kit and a product's accessories are lines under its line. On the job's kit list they were lines like
any other, sorted by name and department: a rack and its eight accessories read as nine products, some of them under another
department's heading, and a package's name was only a note on each of its lines.

## Decision

1. **A kit line keeps what it came with**: `under`, the line of the product it's an accessory of, or `package`, the name of the
   package it was added from. Neither for kit added on its own. The package is kept by name, as whoever reads the kit list may
   not have the packages, which are priced, on their device.
2. **The kit list shows one thing at each top level**: a product, or a package's name, with what came with it indented under it.
   A set stays whole, in the department of its product, or the one most of a package's kit is in. Unlike a quote's, it isn't
   folded: the list is there to see what's going.
3. **A line that came with something keeps its own count.** Adding a product again adds to its own line and its own accessories,
   never to a count that is a package's or another product's. Two lines of one product are still added up everywhere it matters:
   what's short, the quote and the pick list.
4. **Taking a product off takes what came with it**, and the question says how many lines that is.
5. **Kit from the quote is put under the same things**, and a draft that renames a package or moves a product into one moves the
   lines it put there. How many the list has is counted as before, wherever the lines are.
6. **Kit already on jobs is put right once**, by the server: a line whose note is a package's name goes under that name, and an
   accessory added within five seconds after its product, for the same days of the same job, goes under it. Kit from a quote
   before this has nothing to say what it was under, so it stays as it is until its draft is next changed.

## Consequences

- One level, as on a quote: an accessory of something in a package is listed in the package.
- A line whose product has gone (taken off on another phone) is listed on its own again, not lost.
- The pick list still has one row for each product, since it's scanned and counted by product; the call sheet and the show pack
  list kit by department as they did.
- A phone on the version before this shows the lines side by side, as it did, until it updates.
