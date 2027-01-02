# ADR 0373: A colour word that is part of a name is left in it

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 27).
- **Amends:** [ADR 0247](0247-a-products-own-colour.md) (a product's own colour, and Stock › Colours in names, which
  moves a colour out of the name into the fact).

## Context

Colours in names lists every product whose name says a colour, each ticked, with one press to move them all. It took
any of sixteen colour words anywhere in the name as the colour. So "Clear-Com HelixNet" was offered as clear and would
have been renamed "-Com HelixNet", and "ROE Black Pearl BP2" as black, renamed "ROE Pearl BP2". A renamed product is
renamed on every quote and pick list that shows it. The screen is one the office is sent to before the first stock
take.

## Decision

1. **A name the trade knows is not a colour.** A colour word joined to the next or the last word by a hyphen is part of
   a longer name and is left alone (Clear-Com, Infra-Red), and so is one inside a short list of names kept in the code:
   Clear Com, Black Pearl, Black Magic, Green-GO, Gold Mount, Yellow Jacket, green screen, blue screen, black wrap, red
   head. These are not offered at all.
2. **A doubtful one is offered, unticked.** Where the colour word has a capital and sits between two other capitalised
   words ("Martin Blue Whale"), it may be what the thing is called. The line is on the list, says so, and starts
   unticked, so the one press moves only the ones nobody has to think about.
3. **The screen says what to look for.** The line under the heading tells the reader to leave unticked any where the
   word is part of what the thing is called. Each line already shows the name as it would read.
4. **The first colour that is a colour counts.** A name with a maker's colour word and then its own ("Clear-Com beltpack
   (yellow)") is offered for the second.

## Consequences

- A new trade name with a colour in it is one line added to the list in `shared/src/product-colour.ts`, with a test.
- The rule for a doubtful name is about capitals, so a name typed all in lower case is not caught by it. The line still
  shows how the name would read before anything moves, and a move is undone by renaming.

## Left out

- Asking Claude whether a word is a colour. The list is short, the screen is used a handful of times, and a rule the
  office can read beats one it can't.
