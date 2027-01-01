# ADR 0353: A comma before three digits is thousands in every number box

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027: "begin one doing the fixes from the audit", of the audit of 1 January 2027 (finding 4).
- **Builds on:** ADR 0023 (money reads as typed), ADR 0251 (a product's weight on the Load card).

## Context

ADR 0023 gave price boxes one reader: "1,250" is one thousand two hundred and fifty euro. Every other number box had its own
few lines, and each read a comma as a decimal point, as ADR 0251 says for a weight such as "7,5". So "1,000" was kept as 1:
a tonne of truss on a venue's layout as one kilo, the most a rigging point holds as one kilo, a thousand of something on a
quote as one, a 2,000 W lamp as 2 W. Nothing was said, and the box still showed what was typed until the page was opened
again. The app itself writes thousands with a comma ("from 1 to 10,000", "1,240 kg"), and on a quote line the how many box
sits beside a price box that reads the same text the other way.

## Decision

1. **One reader for a typed number that isn't money**, `numberTyped` in `shared/src/typed-number.ts`, used by every box that
   took a comma: how many, days and the discount on a quote line, weights, lengths, heights, a plan's real size, percentages,
   a rigging point's limit, a new product's sizes.
2. **A comma with exactly three digits after it splits thousands**, as it does in a price and as the app writes them:
   "1,000", "12,500", "1,250,000", and "1,250.5" with a point after them.
3. **Any other comma is still a decimal point**: "1,5", "12,5", "7,25", and "0,125", since no thousands start with a nought.
   A dot is always a decimal point here; only money takes one between thousands.
4. **Anything else is not a number**, and the box refuses it in its own words, as before.
5. **Whole-number boxes that took digits only** (a product's power, rack units and depth on its page) read thousands the same
   way, in place of refusing them.

## Consequences

- A weight or a count typed the way the app prints it is kept as typed. Someone who writes one and a quarter as "1,250" now
  gets 1,250: three decimals after a comma were already rare, and a box with a limit says when the number is past it.
- Boxes that take digits only and have no reader of their own (a package's how many, the next quote number, a delivery's
  kilometres) still refuse a comma in words, which is wrong in the safe direction.
- Numbers already kept wrong by the old reading are not found by this: a layout weight or a point's limit that reads a
  thousand times too small needs a look by whoever entered it.
