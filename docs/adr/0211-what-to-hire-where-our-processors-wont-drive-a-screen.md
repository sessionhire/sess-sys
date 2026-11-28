# ADR 0211: What to hire where our own processors won't drive a screen

- **Status:** accepted
- **Date:** 28 November 2026
- **Asked for by:** Colly, 28 November 2026. Of the seven things [the research](../research/led-processors.md) said
  the LED screen builder could do next, Colly chose "All of it, hired kit included". This is the fifth in its list
  and the fifth built, on Colly's "Go for step 5". The same day Colly asked which processor suits a hired screen of
  ROE's V4ST, 26 metres by 10, from a company that runs Colorlight or Brompton. The research works that through by
  hand, and this is the builder doing the same sum.
- **Builds on:** [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the builder),
  [ADR 0208](0208-a-screens-data-lines-and-what-takes-them-to-it.md) and
  [ADR 0209](0209-a-backup-on-every-data-line.md) (data lines and their backups),
  [ADR 0210](0210-a-panels-receiving-card-and-the-processors-that-drive-it.md) (a panel's receiving card, and only
  the processors that drive it offered) and [ADR 0075](0075-dry-hire-stock-and-the-rack-designer.md) (dry hire:
  kit we hire in, kept in the stock list as a product).

## Context

Since ADR 0210 the builder offers only the processors that drive the receiving card in a panel. That is right, and
it left a dead end. For a hired panel on Brompton's or Colorlight's cards nothing we hold drives it, and the
processor's line said "No processor in the stock list drives this panel" and stopped. The other end was quieter: a
screen past our biggest processor was sent two or three of ours, with no word that one bigger unit, hired in, would
drive it whole.

What to hire comes off makers' sheets: what a unit loads, how many lines leave it, what a line carries, how wide a
picture it lays out, and for Brompton's bigger units the boxes that turn its fibre into data lines and the licence
it is sold with. The research did that by hand for the V4ST screen. It is the builder's own sum with other figures.

A second finding of the research belongs here, because it is about which of ours is the right one. A VX4S and a
NovaPro HD take in a picture no bigger than HD (1,920 × 1,200 and 1,920 × 1,080) and scale it. On a screen with
more pixels than that the picture is stretched, and the builder sent them to such a screen without saying so.

## Decision

1. **Other makers' processors are known by name, with their makers' figures.** Brompton's Tessera T1, S4, S8, SX40
   and SQ200, each from Brompton's own data sheet; Colorlight's X8 and X16; and of NovaStar's, the VX400 Pro, VX600
   Pro and VX1000 Pro beside the ones known before. Thirty in all. Each holds what the builder already checks (the
   pixels it loads, its ports, the widest and tallest picture) and now its make, what one of its lines carries
   (525,000 pixels on Brompton's and 655,360 on Colorlight's, both at 60 Hz in 8-bit colour) and the picture it
   takes in. A short model name is trusted only beside its maker's: "S8" or "X8" alone names too many things, so it
   is read as Brompton's only in a name that says Brompton or Tessera, and as Colorlight's only in one that says
   Colorlight.
2. **Where nothing in the stock list drives the screen, the processor's line says what to hire.** Of the processors
   known here of the make the panel's card is, and that drive that card: the fewest units first, and of those the
   smallest. "To hire for it: 1 × Brompton Tessera SQ200 with 3 XD boxes and 1 QD-S box, licensed for 18 million
   pixels or more", and then how it would be loaded, in the words used for ours. Where the first is a single unit
   and two of a smaller one would do it, those are a second line: "Or 2 × Brompton Tessera SX40 with 4 XD boxes."
   Two of the next size down is a real choice, and often what a hire company has on the shelf, so it is said and
   not left to be worked out. No third line: past two the list is a catalogue, not an answer.
3. **Where ours would take two or more, it says when fewer of a bigger one would do it.** "Hired in, fewer would
   drive it: 1 × NovaStar VX2000 Pro." Ours are still what is sent. The line sits beside them, not in their place.
4. **A hired processor's boxes and licence are said, and are not counted as kit.** Brompton's SX40 sends its lines
   over fibre to XD boxes, ten lines to a box, and the SQ200 through a QD-S box to as many as twelve of them. An
   SQ200 is sold by the pixels it sends, in steps of 9, 18, 27 and 36 million. The suggestion says how many boxes
   and which licence, and a listed unit's line says the same as something to check: "Its data lines leave by 4 XD
   boxes on fibre, 10 lines to a box. Those aren't counted here: add them where they're priced apart from the
   processor." They aren't added as lines, because whether a box is priced with its processor or on its own is the
   supplier's to say. A box in the stock list is never offered as a processor.
5. **One press lists the processor as dry hire.** Beside each suggestion, for whoever may keep the stock list:
   "List it as dry hire". It makes a dry hire product (ADR 0075) under the maker's name for it, in Video, in the LED
   Processor category, with no price and no supplier, and picks it for this screen. A toast says so, and the place
   moves to its line, which now reads as any processor's does, with "No price yet". From then on the builder finds
   it as it finds ours, on this quote and every later one, and it goes on the quote as a line to price. It is
   offered and never done unasked, since it puts a product in the stock list. Somebody who may not keep stock reads
   the suggestion without the button.
6. **With nothing in the stock list to count by, the screen is counted as the first one to hire carries it.** Its
   data lines are counted at what that processor's line carries, so the lines in the screen's facts and the long
   data cables are right for what will drive it: 26 lines for the V4ST screen on Brompton's cards. The cables are
   said to run "from its XD box to the screen" where that is so.
7. **Fibre to the screen isn't offered for a panel on another maker's card.** The fibre converters in the stock list
   are NovaStar's and carry only its data. The tick is left out, and How it was worked out says why.
8. **Where a processor scales the picture up, its line says so.** "It takes in a picture of 1,920 × 1,200 pixels at
   most, and scales that up to fill this screen, which is 2,496 × 624." Where one of ours takes a picture as big as
   the screen it is named: "Novastar UHD Jnr takes one of 3,840 × 2,160, enough to show it pixel for pixel." It is a
   note and not a refusal: an HD picture scaled across a wide screen is how plenty of shows run, and the smallest
   that drives the screen is still sent first. It is said of the units known to take less than 4K, where the screen,
   or one unit's part of it, has more pixels across or down than the unit takes in.
9. **Left out: a processor the list doesn't know asking once for its pixels and ports.** It was the last part of
   this step as planned. It needs a new fact kept on a product (what it loads, its ports, what a line carries), and
   so the product's record, the server and the product's page, as a panel's card did in ADR 0210. A processor with
   no figures is still offered with its capacity to be checked, so nothing is blocked. For a card of a make the
   builder has no figures for (Linsn, Megapixel, "Another make") the line now says what to do: "List the one hired
   with it as a dry hire product in the LED Processor category, and it is offered here." The rest waits for its own
   go.

## Consequences

- For the hired V4ST screen, 26 metres by 10 on Brompton's cards, the builder says what the research worked out by
  hand: one SQ200 with three XD boxes and a QD-S, licensed for 18 million pixels or more, or two SX40s with four XD
  boxes. With a backup on every line, six XD boxes either way. On Colorlight's cards, two X16s.
- What it suggests is by the figures alone. It doesn't know what the office can get, from whom or for how much: How
  it was worked out says to check it with whoever supplies it. The hire list the research asks the office for
  would let it suggest only what is on that list, with its price.
- A listed processor has no price and no supplier. Its line on the quote says no price yet, until it is priced
  there or given a hire price on its product.
- A product is now made from the quote form. One made in error is marked as added by mistake on its page, once it
  is on no job's kit.
- The figures are for 60 Hz in 8-bit colour, as all the builder's are. A Brompton line carries less in 10-bit, which
  the research gives and the last step, frame rate and colour depth, would count.
- A unit is held to its standard canvas as its sheet gives it: an S4 to 1,920 × 1,080, an S8 and an SX40 to 4,096 ×
  2,160. A tall screen that such a unit could drive with its canvas turned isn't suggested on it. That is the safe
  side.
- Colorlight's bigger units (the Z8t, the X26m) aren't known here: their figures came only from distributors'
  pages. Linsn's and Megapixel's aren't known at all.
- The app is about 3.4 KB bigger as it travels.
- Not here: the unknown processor's pixels and ports (point 9); the boxes as lines of their own; a whole second
  processor standing by. Next in [the research](../research/led-processors.md)'s order: the crew's wiring plan,
  then frame rate and colour depth.
