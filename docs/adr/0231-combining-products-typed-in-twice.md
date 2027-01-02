# ADR 0231: Combining products typed in twice

- **Status:** accepted; the consumable setting, a load-out's short list and two more places follow the kept product, a test searches every table for the old one, and a product others were combined into can't be removed, by [ADR 0386](0386-done-once-tried-again-and-asleep-while-nothing-waits.md)
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "Can you create a function in the admin area to merge similar products
  together?" and "There are a few that look like duplicates". Colly agreed the plan the same evening ("yes to all").
- **Builds on:** combining people brought in twice ([ADR 0055](0055-combining-people-brought-in-twice.md)), products
  added by mistake (audit, 20 October 2026, finding 19), a name and a length making a product
  ([ADR 0202](0202-a-cables-length-beside-its-name.md)), and codes that say what something is
  ([ADR 0195](0195-codes-that-say-what-something-is.md)).

## Context

The stock list came in from Current RMS and has been added to by hand since. Some products are in it twice under two
spellings ("PIONEER RMX1000" and "Pioneer RMX 1000", "D&B D80" and "D&B D80 Amplifier"). Each copy has part of the
stock, the jobs, the quotes and the prices, so neither copy shows what is really there or what is really booked.

## Decision

1. **`model.merge {id, from}`**, for the office and directors (the `settings` ability). It changes jobs, quotes and
   prices at once and can't be undone in one go.
   - Everything that names one of `from` becomes `id`'s. That covers items, kit lines, scans out and in, faults,
     labels set aside, rack layouts (as the rack and as kit in one), names remembered from jobs' notes, quote lines and
     LED screens on them (deleted versions too), package items, how a job's screens are cabled, and the products found
     in counts.
   - Counts in the same place or case are added together. A package or a count that had both products has one entry,
     with the amounts added. Kit lines stay as they were, one each, so a quote tied to either line still is.
   - The kept product's price stands. If it has none, the first of the others' prices comes with it. The rest are
     removed.
   - The text on a quote line stays as it was written, so a quote that was sent still reads as sent.
   - The kept product keeps its own details. Any it lacks are filled in from the others: category, replacement value,
     test intervals, margin, Current RMS id, stock code, sizes, weight, power, supplier and LED panel. The
     others' names become names it also goes by (without commas, since other names are typed split at commas). Their
     notes are added after its own.
   - Photos ([ADR 0233](0233-several-photos-of-a-product.md)): the kept product keeps its cover; with none, the newest of
     the others' covers becomes it. Every other photo, the others' covers and their other photos, goes among the kept
     product's other photos, oldest first, up to 12 in all. Any past 12 are deleted.
2. **The others keep their rows**, marked as added by mistake and with `merged_into` saying which product they are
   now. Anything a later change adds that names a product can't be left pointing at nothing. The history still reads
   their names, and their product numbers are never given out again.
   - A code printed with one of their numbers ("0456-003", or "0456" on a bag of cables) opens the kept product and
     can be stuck on its items.
   - A product's page opened at the old address says which product it is part of now, with a link.
3. **A phone that was offline** while products were combined still sends the old ids. When a command arrives, any
   `modelId`, `rackId` or `panel` naming a combined product is changed to the kept one, so a count, a scan, kit or a
   quote line lands on the kept product. A change to the old product itself (`model.update` and the like) is turned
   down with "X is now part of Y, so make the change there." It could carry the old name onto the kept product.
4. **What the server checks before combining:**
   - The same length: a 5 m XLR and a 10 m XLR are two products.
   - Nothing out of the stock list already.
   - Numbered items never go onto a counted product (keep the numbered one).
   - Cases never go onto something that isn't a case.
   - Stock of our own never goes onto dry hire.
   - Only one rack layout, and no rack inside its own layout.
   - The device makes the first two checks itself, so it doesn't ask a question that can't end well.
5. **The device waits for the server.** Combining moves too much that only the server holds for the device to show it
   while it waits, so it is one of the commands not laid over (server/test/parity.ts).
6. **Suggestions** (`sameProducts`) pair two products only when all of these hold:
   - Their names have the same numbers in the same order.
   - All the words of one name are in the other. A few letters just before a number are one word with it, so "RMX 1000"
     is rmx1000, and D12 is not J12. Words that say what kind of thing it is (cable, amplifier, mixer, mic…) are left
     out.
   - They have the same length.
   - One-word names don't pair unless the word is a model with a two-digit number. "Fan" and "NL4 cable" say too little.

   Names that are the same apart from spacing and capitals are listed first. On the live list of 30 November (460
   products) it offers 14 pairs; most are real duplicates, and none differ only by a model number.
7. **`model.notSame {id, other}`** records that a pair isn't the same product, on both products (`not_same`). The pair
   isn't offered again. When products are combined, the kept product keeps what the others had said.
8. **Where it is:**
   - Admin › Data has a card, "Products that might be the same". It lists the pairs and starts with the most-used product
     picked to keep (Default Effect).
   - A product's page has "Combine with…", which combines it with any other product picked by name.
   - None of this goes on Stock or Home, following the rule of no tidy-up notices on main views.

## Amended 2 December 2026: pick each detail side by side

Colly asked to see both products and choose, detail by detail, which to keep. The single "Keep the name and details
of" pick became a side-by-side view: each product a column, a row for each detail where they differ, each row a pick
of one.

- The **name** row says which product is kept (the record whose id, items and type stay); it starts at the most used.
- Every other row (`PICKED_FACTS` in `shared/src/merge-products.ts`: category, stock code, price a day, value, margin
  target, supplier, hire price, PAT and thorough-examination months, sizes, weight, power, power limit) starts at the
  kept one's own value, or the other's where it has none, so an unchanged press does what combining always did
  (Default Effect).
- `model.merge` takes `keep`, a detail-to-product-id map; a picked value is taken as it is, even none. The price a
  day (ADR 0042) is picked the same way and moved by `movePrice`. Details nobody reads to choose (the list id, an LED
  panel's facts) are still only filled in, and notes, photos and other names still come from both.
- What kind of product it is (counted or numbered, a case, a rack, dry hire, a length) isn't a pick: it goes with the
  name row, and the refusals above still apply.

## Consequences

- Combining can't be undone in one go. The confirm says so, and the history keeps a record of it ("Made X part of Y, as
  one product").
- Two kit lines for the same product on one job can be left side by side. A device already allows that (kit.update can
  change a line's product), and the pick list adds them up.
- A new place that holds a product id has to be added to `server/src/stock/merge.ts`. If it isn't, it keeps pointing at
  a product that is out of every list (not at nothing, thanks to point 2).
