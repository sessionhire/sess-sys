# ADR 0223: Crew subsistence switched on or off on its row

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "Crew subsistence - Can you make this a toggleable thing on the quotes?"
- **Builds on:** [ADR 0086](0086-travel-and-subsistence-on-quotes.md) (travel and subsistence worked out by the quote),
  [ADR 0100](0100-the-quote-form-redrawn.md) (worked-out rows on the draft quote).

## Context

A quote has charged the crew's subsistence by itself since ADR 0086: the per diem set in Admin › Company (€40 on the
live app) for each crew day. The only way to leave it off was to open the "Crew subsistence" row and turn on "Meals
provided". That switch was hidden until the row was opened, and it read backwards: on meant no charge. On the live app
no quote had ever used it, while the office wanted to leave subsistence off some quotes.

## Decision

1. **The subsistence row is its own switch, "Charge crew subsistence".** It sits where other rows have their pencil, and
   pressing anywhere on the row flips it. On, the row shows the line as before; off, it reads "Crew subsistence, Not
   charged on this quote." with no amount, and the line leaves the quote and its printed copy.
2. **On by default**, as quotes have always been, so every quote already made keeps its total.
3. **"Meals provided" goes.** The switch covers it, for meals or any other reason. It is stored in the quote's existing
   `meals_provided` field (now meaning "subsistence switched off"), so no data moves and older quotes read as before.
4. **Crew are told "Per diems: not approved"** when it is off, no longer "as meals are provided", since the office may
   switch it off for another reason.

Travel and accommodation keep their rows as they were: travel opens to its distance, accommodation to "Accommodation
provided".

## Consequences

- One press, seen without opening anything, to leave subsistence off a quote.
- The stored name says less than it means; the code says so where it is read.
