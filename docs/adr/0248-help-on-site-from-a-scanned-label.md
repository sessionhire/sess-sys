# ADR 0248: Help on site from a scanned label

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, who picked "scan a label for help" (B1) from the gap analysis of 6 December 2026.
- **Builds on:** camera scanning ([ADR 0016](0016-camera-scanning.md)), faults and repairs
  ([ADR 0018](0018-faults-missing-kit-and-repairs.md)), tests ([ADR 0020](0020-inspections.md),
  [ADR 0243](0243-function-tests.md)) and a job's documents as links ([ADR 0196](0196-documents-on-jobs-for-the-crew.md)).

## Context

Someone on site with a piece of kit that won't behave has its label in front of them and a phone. A scan already opens
the item's page, with its faults, its tests and its log. What the page couldn't say was how the thing is meant to be set
up, where its manual is, or what was wrong the last time one of these did the same and what fixed it. A product had one
Notes field, written for the office and the warehouse, and no place for a manual. What fixed a fault was written on the
fault (its repair notes) and read by nobody again once it was closed.

## Decision

1. **A product has set-up notes and a link to its manual.** The set-up notes (up to 4,000 letters) are written by
   whoever runs the stock for whoever is on site: how to rig, patch and start it, and what to check first when it won't
   work. They are apart from Notes, which stays the office's and the warehouse's. The manual is a web address, the
   maker's page or PDF, not a file kept here: the maker's copy stays current and nothing is copied. An address typed
   without its https:// is given one; anything that isn't a web address is turned away in place.
2. **A Help on site card leads the item's page**, which is what a scan opens, above its details: the set-up notes, Open
   the manual, and Gone wrong before. It's drawn only when the product has something to say, so a scan in the warehouse
   isn't pushed down by an empty card.
3. **Gone wrong before** lists what went wrong with any of the product's items and what was done, newest first, three
   at a time: damage that was fixed or turned out not to be a fault, and only where both what was wrong and the repair
   notes were written, since only the two together help the next person. Each says which item and when ("This one"
   for the item in hand). Nothing new is asked of anyone: it reads the faults already kept.
4. **The same card is on the product's page**, under its details, where whoever runs the stock fills it in (Add a
   manual or notes, Change the help). Everyone reads it; changing it is stock's, as the rest of the product is.
5. **The notes work with no signal; the manual needs one.** The notes travel with the stock list on the device. The
   card says where the manual opens and that it needs a signal, so nobody presses it in a basement and waits.
6. **Combining products** keeps the kept one's manual and notes, and takes the other's where it has none.

## What it doesn't do yet

- **Freelancers on their link** have no camera scan and no stock list; they see none of this yet. Step 2 gives the
  call sheet's kit list the same help.
- **A manual kept as a file**, for sites with no signal, and **Claude finding the manual's address** when a product is
  finished, are left until the links have been used for a while.

## Consequences

- Two new columns on `models` (`manual_link`, `setup_notes`), sent to every role with the rest of the product: neither
  is money or about a person.
- Repair notes are now read by crew on site, not only by whoever repairs next. They always could be read on the
  item's own page; the card puts one item's fix in front of whoever holds another of the same product.
