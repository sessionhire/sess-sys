# ADR 0265: Renaming a product category on every product in it

- **Status:** accepted
- **Date:** 9 December 2026
- **Asked for by:** Colly, 9 December 2026: "Can we have a part of the system where we can view and edit the product
  categories? I've noticed a typo on one of them."

## Context

A product's category is words on the product ([ADR 0013](0013-warehouse-catalogue.md)), typed on New product with the
categories already in use offered, and brought in from Current RMS. There is no list of categories of its own, so there
was nowhere to see them all, and a typo ("Pipe & Drpae", on nine products in the live list) could only be put right one
product at a time. The live list also writes some categories two ways ("microphones" on 34 products, "Microphones" on
8), which the catalogue's filter already reads as one.

## Decision

1. **Categories stay words on each product.** No table of categories is added: a category is whatever its products
   say, it appears when a product is given it and goes when none has it. There is nothing to add or remove.
2. **Stock › Categories** (`#stock/categories`, along Stock's row under More, and in the Menu) lists every category in
   use, A to Z or by how many products, with how many products are in each and which departments they are in, found by
   name and filtered by department. A category is the same one however it is capitalised; one written more than one
   way says "Written 2 ways" and how. Its name opens the catalogue filtered to it. Products added by mistake are not
   counted.
3. **`category.rename { from, to }`** puts every product in `from`, however it is capitalised there, in `to`, in one
   change, for whoever runs the stock (the role that changes a product). A product that already says `to` is left as
   it is. Named as another category, the two are one: the form says so before it is pressed ("Puts its 1 product in
   Microphones, with the 34 there: they become one category") and the button says "Make it part of Microphones". A
   category with nothing in it any more (renamed on another device) is refused with a reason.
4. **Undo** on the pop-up that follows puts each product back as it was written, one product change each, so it also
   undoes two made one.
5. The device lays the rename over at once, as the server will make it, and the history reads "Renamed the product
   category Pipe & Drpae to Pipe & Drape".

6. **Combine categories** (Colly, 9 December 2026: "can we make it possible to merge catagories together also?"):
   whoever runs the stock ticks two or more categories in the list and names the one they become, the fullest one's
   name to start with. It sends a `category.rename` for each, so the history says each, and Undo puts every product
   back as it was. Undo is sent at once, as every other change is.

## Consequences

- A typo is put right on every product, pick list, quote and filter at once.
- Moving a product to another department is a different change, on each
  product's page; this is only the category.
