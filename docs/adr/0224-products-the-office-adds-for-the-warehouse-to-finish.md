# ADR 0224: Products the office adds, for the warehouse to finish

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "On the warehouse - flag when new products have been added by the office - so
  that they can be fully populated by the warehouse staff". Colly agreed the plan, and that what warehouse crew fill in on
  such a product stands without the office looking it over.
- **Builds on:** [ADR 0203](0203-adding-many-products-from-photos.md) (anyone adds products; what crew add waits for the office to
  look over), [ADR 0219](0219-several-things-in-one-photo.md) (filling in only what a product has nothing for) and
  [ADR 0083](0083-product-photos-and-the-rack-sheet.md) (a product's photo).

## Context

The office adds products while quoting or planning (New product, kit from the notes, a quote, Add products), knowing a
name, a department and maybe a value. The rest (a photo, its weight and power, rack size, labels or a count) is best given
by the warehouse with the thing in hand. Nothing told the warehouse a product was waiting. ADR 0203 flags the other way
round only: what crew add, for the office to look over.

## Decision

1. **A product added in the app by someone who makes jobs** (director or office) is marked **to finish**, with the email
   of who added it. Not dry hire (not ours to weigh or label), racks or rack parts (built in the warehouse already), not
   what waits to be looked over (ADR 0203), and not while roles are off, when nothing says who is office and who is
   warehouse. It's `models.to_finish` and `models.finish_by`.
2. **What's missing is worked out, not stored** (`finishGaps`, shared): no photo; no weight; no power, except for a cable
   (a product with a length), where 0 says "draws none"; rack units or depth for rack-mount kit; and nothing labelled or
   counted. A product leaves the list by itself once nothing is missing, with no step for anyone.
3. **Stock › To finish** (`#stock/finish`) lists them, the oldest product number first, each with
   what it lacks and who added it; the count beside it in Stock's views is shown to whoever runs the stock, as the other
   counts there are. It stays in Stock: nothing on Home, Jobs or Crew (Colly, 10 November 2026).
4. **The product's page says the same at the top.** Whoever runs the stock changes its details as ever, and can say
   **Finished** (`model.finished`, needs `stock`) for kit that has no photo or weight to give.
5. **Warehouse crew without stock fill in weight, power and rack size there** with `model.fill` (only what's empty, as
   ADR 0219). On a product to finish, what they fill in stands: it doesn't wait for the office to look over it, as the
   office asked for exactly that. A freelancer's link still waits, as before.

## Consequences

- Products made before this aren't marked; the flag only starts with new ones.
- A photo and labels still need someone who runs the stock, as before.
- The quote's own "New product…" sheet, when it lands, is covered by rule 1 without more work, as it makes a product with
  `model.create`.
