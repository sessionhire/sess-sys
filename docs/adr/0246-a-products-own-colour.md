# ADR 0246: A product's own colour

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, who asked on 7 December whether colour could be a product and stock property where the same
  item is held in more than one colour, and chose "each colour its own product" over one product with colours inside it.
- **Builds on:** a cable's length beside its name ([ADR 0202](0202-a-cables-length-beside-its-name.md)) and the warehouse
  catalogue ([ADR 0013](0013-warehouse-catalogue.md)).

## Context

The stock list says a colour only in names, and only on a few products: Pipe & Drape Black and Pipe & Drape White,
black A-type truss, Black square truss section, Sennheiser e 609 Silver and ADJ Element H6 Pak Chrome (live list, 7
December 2026). A colour in the name is spelt however it was typed ("black a type truss", "Pipe & Drape Black"), can't be
read or sorted by, and nothing stops "Pipe & Drape" being added again as another product with half the stock.

There were two ways to hold it:

- **Each colour its own product, with a Colour field.** Black and white drape keep their own counts, numbered items,
  prices, photos and stock codes, so what's free on a day is right for each colour, and a quote, kit list or pick list
  already says which colour without asking. It's how a length works since ADR 0202.
- **One product with colours inside it**, counts and items per colour, quotes and pick lists asking which. Every part
  that counts stock (availability, shortages, counts, pick lists, labels, quotes, packages, racks) would learn a second
  key beside the product.

Colly chose the first.

## Decision

1. **A product has a Colour**, free text up to 30 letters, tidied ("black" is "Black"), none for most products. The forms
   offer the colours in use first, then the usual ones (Black, White, Silver, Chrome…).
2. **It's shown after the name everywhere**, before the length: "Pipe & Drape" in black 5 m long is "Pipe & Drape Black
   5 m". It goes through `nameWithLength`, so every list, picker, pick list, kit list, call sheet, quote line and label
   that already showed the length shows the colour. A name that already says the colour says it once.
3. **A name, a length and a colour together make a product.** "Pipe & Drape" in black and in white are two;
   "Pipe & Drape Black" and "Pipe & Drape" in black are one, so the second is refused as the first already there. The
   app and the server check the name without its colour; the database's unique index takes the colour too.
4. **A colour typed in the name is offered over to the field**, on New product, on Change details ("Move Black to
   Colour") and on the product's page ("Move Black out of the name"), as a length is.
5. **Stock › Colours in names** (`#stock/colours`, under Menu) is the one-off tidy: every product whose name holds a
   colour word, with what it becomes. Nothing changes until a person picks which and confirms. A colour in brackets, as
   in "DI box (blue rubber housing)", is more likely a description, so it isn't picked to start with; one whose Colour
   already says something else is shown but can't be picked.
6. **Combining products keeps colours apart**: products of different colours aren't suggested as the same and can't be
   combined, as different lengths can't.

The word in the app is "Colour". It is not a cable's length colour (ADR 0106), which is the tape on a cable's ends; the
product page and the tidy say "colour" only for the thing itself.

## Consequences

- Seeing the colours of one thing together (a product page saying "Also in White"), a picker that groups them, and
  "Make a white one" to copy a product into a new colour are step 2, on Colly's go.
- A quote line for "any colour", with the pick list asking which, is only built if the office quotes that way.
- A product kept before colours has none: `checks` in `warehouseView` gives it null, and the server reads the column as
  null.
