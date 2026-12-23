# ADR 0230: Claude fills in what a product on To finish is missing

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "on the items to finish in the stock list can we have a claude function there
  also to populate the remaining outstanding items on it." Colly said yes to the plan, with the replacement value, the
  same evening.
- **Amended by:** [ADR 0309](0309-claude-looks-one-product-up-from-its-page.md): the look-up on a product's page is on every
  product, and has its own ask.
- **Builds on:** To finish ([ADR 0224](0224-products-the-office-adds-for-the-warehouse-to-finish.md)), reading products
  from photos ([ADR 0203](0203-adding-many-products-from-photos.md)), the fill-in that only fills what's empty
  ([ADR 0219](0219-several-things-in-one-photo.md)), and the replacement value check
  ([ADR 0206](0206-claude-checks-replacement-values.md)).

## Context

The office adds a product by its name while quoting or planning, and it waits on Stock › To finish for its photo, weight,
power, rack size and labels or a count. Most of those figures are on the maker's page, and Claude already finds them
for Add products from a photo. Finding them for a product that has only a name is the same search without the photo.

## Decision

1. **One ask a product**, `POST /api/stock/finish/look-up` with its id, for anyone who can add products (`products`).
   The server reads the product from the list, tells Claude what it has and what it's missing, and Claude searches the
   web (three searches at most, the maker's page first) for its weight, the most it draws, its rack units and depth when
   it goes on a rack, and what one costs new. Turned down as every ask is unless Claude is set up, on and within the
   month's limit; counted as `finish` in its uses.
2. **Suggested, never saved.** What comes back shows under the product's row, said in words as Claude's, with how sure it
   is (sure from the maker's own figures, likely from another page, a guess otherwise), a sentence on where it came from
   and links to the pages. The sure ones come ticked; one press, "Fill in N ticked products", takes what's ticked, one
   fill a product, through `model.fill`, which fills only what's empty. On the product's page the same suggestion has its
   own "Fill these in".
3. **All at once or one by one.** "Look up all N products" asks three at a time with a bar, Stop, and the cost beforehand
   (about 10 cents a product against what's left of the month); each row also has "Look it up with Claude". What's been
   looked up is kept while the app is open, so a product's page and back doesn't lose it.
4. **The replacement value too**, when the product has none (Colly), from the same search: no extra cost. It isn't one of
   To finish's gaps, so it doesn't keep a product on the list.
5. **What needs the kit in hand stays the warehouse's**: a photo of our own kit, labels and a count. A product leaves the
   list by itself once Claude's figures fill its last gap.

## Consequences

- A figure for the wrong model is the risk: Claude is told never to give one, the name alone may be vague, and so nothing
  is ticked unless the maker's own page gave it.
- Power on a cable is never asked for or filled (ADR 0202): a cable draws nothing.
- Following the design system: "Suggested by Claude" in words in neutral ink, and a ticked list taken in one press,
  pre-ticked by how sure it is (principles.md).
