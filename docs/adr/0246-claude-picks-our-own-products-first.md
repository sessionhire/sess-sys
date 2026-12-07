# ADR 0246: Claude picks our own products first

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, on 7 December: when Claude reads the operations mailbox to draft quotes, it should pick
  products the company holds as its first preference, and only do what it did before as a fallback.
- **Builds on:** Claude reading enquiries ([ADR 0096](0096-claude-inside-the-app.md)) and the operations mailbox
  ([ADR 0098](0098-claude-drafts-quotes-from-the-mailbox.md)), the kit-notes matcher and product aliases
  ([ADR 0070](0070-finding-a-product-by-typing.md)).

## Context

Claude wrote each kit line as the client named it ("8 line array tops", "4 radio mics"), and the device then tried to
match those words to the stock list. Only a sure match (the product's name, another name for it, or its code) became
the product, named and priced from the lists. Anything else went on the draft as the words, at no price, for the
office to sort. So a client who asked for a kind of thing, or for a make the company doesn't hold, got a draft full of
unpriced lines even when the warehouse had just the thing. Claude never saw the stock list, so it couldn't choose.

## Decision

1. **Claude is sent the company's stock list** with every enquiry and mailbox read: each product as the screens name it
   (a cable with its length), a line per department. Products made by mistake or combined into another are left out.
2. **Each kit line says which of our products it is**, in a new `product` field beside the words as asked, written
   exactly as on the list, or "" for none. The rules, in order: the product asked for, by name or another name; for a
   kind of thing or "or similar", the best fit; for a make or model we don't hold, our product that does the same job
   at the same size, with a question for the client naming both; a cable of a stated length is that length or the
   next longer; "" for a package, a whole system, or nothing that will do. Claude never adds kit to pick a product.
3. **The product Claude picked comes first.** The device looks its name up on the same list, any case, and the line is
   named and priced as that product. When Claude picked none, or a name not on the list, the words are matched as
   before, and a line with no sure match goes on as asked: the fallback is the old behaviour unchanged.
4. **The same for changes from later mail** (a line Claude suggests adding) and for an enquiry pasted in.
5. **The list is kept at Anthropic between asks.** It goes ahead of the rest of what Claude is told, marked to be
   cached, so the mailbox's reads in one look pay a tenth for it after the first.

## Consequences

- Each ask is sent about 5,000 more words' worth of tokens on the live list of about 460 products: around 2 cents
  the first time in a few minutes, a tenth of that after. The month's limit counts it as before (at the full price, so
  it never undercounts).
- An answer from before (no `product`) reads as having picked none.
- A product renamed between the read and the draft isn't found by its old name and falls back to the words.
- Two products of one name: the one made first (by id) is picked, the same on the server and the device.
