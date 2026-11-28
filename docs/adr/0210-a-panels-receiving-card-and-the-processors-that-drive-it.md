# ADR 0210: A panel's receiving card, and the processors that drive it

- **Status:** accepted
- **Date:** 28 November 2026
- **Asked for by:** Colly, 28 November 2026. Of the seven things [the research](../research/led-processors.md) said
  the LED screen builder could do next, Colly chose "All of it, hired kit included". This is the third in its list
  and the fourth built. Of our own panels, the same day: "The absen has A5 receiving cards, the gloshine has A4",
  and then of the Absen's, "they are a5 plus".
- **Builds on:** [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the builder, and a panel's size kept on its
  product), [ADR 0208](0208-a-screens-data-lines-and-what-takes-them-to-it.md) and
  [ADR 0209](0209-a-backup-on-every-data-line.md) (the processor counted by its data lines and their backups).

## Context

Inside every LED panel is a receiving card. It takes the data the processor sends and drives the panel's LEDs. A
processor and a card have to be of one maker: a NovaStar processor lights nothing through a Brompton card.

Within NovaStar it goes further. Its MX and KU processors, the range it calls COEX, drive only some of its own
cards: the A5s Plus, the A7s Plus, the A8s and its series, the A10s Plus-N, the A10s Pro and the B6s. That is the
list in the MX40 Pro's own sheet (V1.5.1, April 2026, "Supported receiving card models") and on NovaStar's wiki,
which says of the older cards, "For MRV series and DH series, the answer is no." Its VX, NovaPro and MCTRL
processors drive every NovaStar card: "There is no limitation on controllers."

We hold both kinds of processor, and panels with both kinds of card. An MX30 or an MX40 drives the Absen, whose
cards are the A5s Plus, and not the Gloshine, whose cards are the A4s.

The builder knew none of this. It sent the smallest of ours that drives the screen by its pixels and ports, which
for a Gloshine screen too big for a VX4S is an MX30. That is found out on site, with the screen built and dark.

One letter decides it. An A5s and an A5s Plus are different cards, and only the second is driven by an MX. Said in
passing, both are "an A5".

## Decision

1. **The receiving card is one of a panel's facts, kept on its product.** With its size and its pixels, by the name
   its maker gives it: "A5s Plus". It is optional. A panel without one is a panel whose card isn't known, which is
   what every panel was before this.
2. **It is picked from a list, not typed.** "Not known" first; then NovaStar's cards one by one (A4s, A5s, A5s Plus,
   A7s, A7s Plus, A8s, A8s-N, A8s Pro, A9s, A10s Plus, A10s Plus-N, A10s Pro, B6s, MRV or DH series, Another
   NovaStar card); then other makes by the make alone (Brompton, Colorlight, Linsn, Megapixel, Another make), since
   for those the make is all that decides it. A list because the A5s and the A5s Plus have to be seen as two
   choices, because nobody should have to type "A10s Plus-N" right, and because a name read off a label is found
   faster than it is typed. It is a plain drop-down, as the kit list's choices are, which is also the easiest thing
   to work on a phone.
3. **It is asked where the panel's other facts are asked.** In the builder the first time a panel is used, in the
   block that says "Asked once, then kept on its product", with a line on what it is for: "Its receiving card, named
   on the card inside the panel, says which processors drive it." And on the panel's product page, behind "Change
   its size or card", where it reads "500 × 500 mm, 128 × 128 pixels · 3.9 mm pitch · A5s Plus receiving card".
4. **A panel that has its size and no card says so, with the way to give it.** Under the panels in the builder: "Not
   on this panel's product yet: its receiving card. Add it". The press opens the panel's facts with the cursor in
   the one that is missing, in view. It asks each time until the card is given, since until then nothing can be
   left out.
5. **A processor that doesn't drive the card is never offered.** Not another maker's; not an MX or KU for a
   NovaStar card that isn't on its list. It can't be picked, and one picked before the card was known isn't kept
   to. The processor's part says which were left out and why: "Novastar MX30 and Novastar MX40 aren't offered: they
   don't drive the A4s receiving card in this panel." More than three are counted and not named. Beside it is
   "Change the card", which opens the panel's facts with the cursor on its card: a card given wrong is put right
   from the line that shows what it did.
6. **Where the card has a sister the MX does drive, that is said.** "…they don't drive the A5s receiving card in
   this panel, only the A5s Plus." It is the thing to look for on the card's label, and the commonest way for the
   card to have been given wrong.
7. **Where nothing in the stock list drives it, that is said in place of a processor.** "No processor in the stock
   list drives the Brompton receiving card in this panel." The part can't be ticked, and "Change the card" is
   beside this line too. The screen's data lines are still counted, as any processor's would be.
8. **Not known, every processor is offered, and the safe one is sent.** Where one of each would drive the screen, a
   processor that drives every card of its maker goes before one that drives only some: a UHD Jnr before an MX30.
   An MX is still sent where it is the fewest, where it is the one usually sent, or where it is picked, and then
   its line asks first: "Check the panel's receiving card, which isn't given: this drives only the A5s Plus, the
   A7s Plus, any A8s, the A10s Plus-N, the A10s Pro and the B6s."
9. **What is known in part asks for a look. It doesn't decide.** "Another NovaStar card" with an MX: "Check it
   drives the panel's receiving card: it drives only…". A processor whose maker can't be told from its name,
   against a card whose maker is known, is offered last and asked about with its load: "Check it drives 1,835,008
   pixels, and the A4s receiving card in this panel: what it loads and who makes it aren't known here." For a card
   of "Another make" nothing whose maker is known is offered.
10. **Whose a processor is, is read from its name.** Every processor the builder has figures for is NovaStar's.
    Another is told by its maker's name or its range's (Brompton or Tessera, Colorlight, Linsn, Megapixel or
    Helios), and an MX, KU or CX the builder has no figures for is still of NovaStar's COEX range.
11. **A screen already on a quote opens as the quote has it, and says what the card changes before it does.** If
    its processor is no longer offered because the card was given since, the part stays ticked with the processor
    that is offered now, and "What this changes on the quote" lists the swap with its reason: "Added: 1 × Novastar
    vx4s Processor. Taken off: 1 × Novastar MX30. Novastar MX30 isn't offered: it doesn't drive the A5s receiving
    card in this panel, only the A5s Plus." The quote is as it was until "Update the screen" is pressed.
12. **It is kept as its name.** A card a later version adds reads in an earlier one as not known, is said so
    ("which isn't one known here") and is shown in the list as it is kept. A change to the panel that doesn't
    mention its card leaves the card it has, which is what a phone still on the version before this sends. "Not
    known" takes it away.
13. **The working says what was gone by.** Under "How it was worked out": "A processor drives only its own maker's
    receiving cards, and this panel's is NovaStar's. Its MX and KU processors drive only the A5s Plus, the A7s
    Plus, any A8s, the A10s Plus-N, the A10s Pro and the B6s; its others drive every NovaStar card."
14. **The history says the card with the size.** "Changed the product ROE CB5: its panel size to 600 × 1,200 mm
    (Brompton receiving card)".

## Consequences

- Each panel's card has to be given once, by somebody who can read it off the card or see it in NovaLCT or VMP.
  Until it is, the builder leaves nothing out for that panel, and asks.
- For what we hold: with "A5s Plus" on the Absen every processor is offered for it, and with "A4s" on the Gloshine
  the MX30 and the MX40 never are.
- For a panel with no card yet, a UHD Jnr is now sent where an MX30 was, wherever one of either drives the screen.
  The MX30 is one pick away and says what to check.
- The list of cards is NovaStar's as it stood in April 2026. A card not on it is given as "Another NovaStar card",
  which asks for a look where an MX is sent. Its 5G cards are not listed.
- A card given wrong leaves out a processor that would have worked, or offers one that won't. The first is said on
  the sheet every time, by name, with the reason and the way to change the card. The second is the same risk as
  before the card was asked.
- The builder is about 1 KB bigger as it travels, about 24 KB in all, and still comes with the rest of the app.
- Moved to the next step, what to hire past ours: the processors of other makers known by what they load, and a
  processor the list doesn't know asking once for its pixels and ports, as a panel does. Until then one the
  builder has no figures for is offered with its capacity to be checked, as before.
- Not here, and next in [the research](../research/led-processors.md)'s order: what to hire past ours, which is
  where "no processor in the stock list drives it" gets its answer; the crew's wiring plan; frame rate and colour
  depth.
