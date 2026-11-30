# ADR 0222: One rule for every product: a week 3 days, a month 8

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "For office staff - put in the daily/weekly/monthly rates in the product
  page - a item is checked out for the full duration of the gig - the charge is 1 day for daily, 3 days, for weekly
  ... monthly is 8 days. So only the 1 day rate is needed to be input per product." Asked whether quotes should
  charge a month as 8 days too, Colly chose "Yes, one rule for all products".
- **Changes:** [ADR 0085](0085-rate-rules-discounts-and-an-agreed-price.md) (each product's price charged by one of
  Current RMS's three rules) and [ADR 0132](0132-hire-prices-from-current-rms.md) (prices filled in from Current RMS
  with their rule).

## Context

Each product's price carried one of three rules brought over from Current RMS: Daily, 3 Day Week (a day price, never
more than three days charged in any seven) and Weekly (the price is for a week). The 3 Day Week already charged a
week as three days, but nothing charged a month as eight: under it four weeks out came to twelve days. The product
page didn't show what a product hires out at at all.

## Decision

1. **Every product is charged by one rule, "3 Day Week, 8 Day Month"** (`month8`): only its day price is set. Each
   whole 30 days out is 8 days charged; what's left is 3 days for each week and the odd days up to 3, never more than
   8. So 1 day is 1, a week 3, two weeks 6, three weeks or a month 8, 31 days 9 (`chargedFor`).
2. **The prices kept are moved onto it** by a migration: a Weekly price becomes a day price, the week's divided by 3
   (rounded to the cent), and every price takes the rule; each device is told. The price list loses the rule beside
   each price and "Copy rules from Current RMS", and shows each product's week and month under its name.
   `price.rulesFromRms` from an older device is turned down in words, and `price.product` sets the rule whatever an
   older device sends.
3. **Filling in from Current RMS** takes its price as a day price: one Current RMS has for a week is divided by 3.
4. **The product page shows "To hire"** to those who see money (the office and directors, not freelancers): the day
   price, a week (3 ×) and a month (8 ×), worked out from it, with a link to the price list where it's set.
5. **What stays:** quotes made before keep their lines as charged. A quote line's Charged can still be set to Daily, 3
   Day Week or Weekly for one line, and a line taken from a past Current RMS quote is charged as it was there.
   Packages keep their own rule, and can take the new one.

## Consequences

- A product's page, its price list row and a new quote line agree on what a week or a month costs.
- A package charged Weekly now counts its products as unpriced in its worth (they're day prices); its own price is
  unchanged.
- A month is 30 days out. A hire of 31 to 33 days adds the extra days on top of the month's 8.
