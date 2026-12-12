# ADR 0175: Labelling as the count goes

- **Status:** accepted
- **Date:** 13 November 2026
- **Asked for by:** Colly, 13 November 2026 ("We'll be getting ready to do
  the first full stock count once the new system goes live. Nothing is
  currently stickered either so we'll have to label stock as we count
  too"), who then picked all six improvements from the review, starting
  with this one.
- **Builds on:** [ADR 0015](0015-printing-labels.md) (labels claimed on
  scan) and [ADR 0030](0030-stocktakes-and-rolling-counts.md) (counts).

## Context

The first full stocktake is also when the kit gets its labels: everything
from Current RMS came in counted ([ADR 0056](0056-bringing-the-stock-in-from-current-rms.md)),
the numbered products "not labelled yet". Trying it on a test copy showed
two things in the way.

- **Counting and labelling were two passes.** A new label scanned on a
  count was only noted ("put the label on its item from the Stock search
  afterwards"), so every label was scanned twice, once on the count and
  again in the Stock search, with the product and place said there.
- **"How many" meant two things.** For a numbered product part labelled,
  the field counts only those without a label, but said only "Not labelled
  yet" beside its name. Labelling 3 of 24 speakers and typing 24 said "3
  over" and offered Set to 24, which would have made 27; and the 3 put on
  from the Stock search, not scanned on the count, were "not found".

## Decision

- **A new label on a count is put on there.** Scanning a Session Hire label
  no item has (written "SH-000123" or "sh 123", or all six digits as a
  scanner reads a label) opens, under the scan field, "SH-000123 isn't on
  anything yet": which product it's on. Kept at the place or in the case
  being counted, it becomes that product's item there, one of those
  counted there without a label when there are some (taken off that count,
  as claiming always has), and is counted as found. A short run of digits
  could be a maker's serial, so it is only noted, as before.
- **The product carries over**, kept with the count on the phone: the next
  label opens with it named and the button focused, so labelling a shelf
  is a scan and a press, as in the Stock search. The button names the
  product ("Put SH-000124 on a d&b Y10P"), so a shelf of something else
  shows before it's pressed.
- **Not now** leaves the label noted on the count, as any number no item
  has. Under Not as recorded, a noted label from a run set aside has **Put
  it on its item**, which opens the same question.
- **Those without a label, said as such.** On a count, a numbered product's
  field says "Without a label only", and once some here are labelled, "the
  5 labelled here are scanned instead"; its placeholder is "No label". The
  count's page names it "d&b Y10P without a label". A number typed before a
  label went on comes down by one as each label goes on from that count, so
  what was typed stays true.
- **A label put on from the Stock search** while a count of where it's kept
  is under way on this phone is found on that count too, and comes off the
  number typed in the same way.
- The count's page and its record are unchanged: an item labelled on a
  count is an item found. The count says "4 labels put on during this
  count" while it's under way.

## Consequences

- Labelling the warehouse is part of the baseline count, a bay at a time:
  scan, say the product for the first of a shelf, press for the rest, and
  type how many are left without a label.
- Putting a label on still needs the item to be numbered: a counted
  product refuses, with how to change it.
- Kit recorded at another place (the one place everything came in at from
  Current RMS) is the next step: labelled here, it's added here, not taken
  off that place.

## The maker's serial (13 November 2026, the fifth improvement)

Current RMS brought in no serials, and the kit's own serial is what an
insurer, a maker's repair desk or the Gardaí ask for. So putting a label on,
on a count or from the Stock search, has an optional **Maker's serial**
box, under the button so labelling a shelf stays a scan and a press. It's
never carried over to the next label, since each item has its
own, and a keyboard scanner reads a maker's barcode straight into it. A
serial only one item has finds that item in the Stock search, as it always
has.

## Labels printed from the count (12 December 2026)

Asked for by Colly, 12 December 2026 ("Build them all", of fixes 8 to 10 in
the labelling review). Until now the count could not print: the labels for a
shelf were made on the product's page, four presses away, and the person had
to remember how many. On a count, under a numbered product's number in
Counted kit, there is now **Print 24 labels**, where 24 is the number the
person has just typed for those without a label. One press sets that many of
the product's codes aside ([ADR 0195](0195-codes-that-say-what-something-is.md))
and sends them to the label printer; without the printer connected it sets
them aside and offers the other ways to print, in place.

- **The count stays blind.** Nothing is offered until a number is typed, and
  the number shown is the person's own, never the record's.
- **Never the same shelf twice.** Labels set aside for the product and not on
  an item yet count towards the number, so after a print, a reload or a
  label stuck on, the button offers only what is still missing, and says how
  many are waiting with a link to them.
- **A slip is said back.** More than the product has (or ten) asks first, as
  the product's page does.


## A scan is enough for a product's own label (12 December 2026)

Asked for by Colly, 12 December 2026 (fix 9 of the labelling review). A
label printed for a product carries the product in its code, "0123-004"
([ADR 0195](0195-codes-that-say-what-something-is.md)), so the press after
its scan confirmed nothing the label had not already said, about 3,500
times over a first count. On a count, such a label now goes on with the
scan alone: the item is made, kept here, one fewer without a label, and
found, and the line that says so has **Undo** beside it until the next scan.

- **Undo** marks the item as added by mistake and puts back the one it came
  off (here, or the place it was all brought in at), and the number typed
  on the count. Nothing is deleted, so the history shows both.
- **Scanned again**, a label taken off this way goes back on where it is
  scanned, as its first scan put it. So a label scanned in the wrong bay is
  an Undo there and a scan in the right one.
- **A plain SH label keeps its press**, since only the person knows what it
  is on, and so does a code for a product that is counted, not numbered.
- **The maker's serial** is no longer under a button that is not there:
  "Add its maker's serial" beside Undo opens a box for it.

A second read of the same label before the screen has caught up is ignored,
so one label is never two items.
