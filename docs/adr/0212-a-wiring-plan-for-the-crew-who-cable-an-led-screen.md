# ADR 0212: A wiring plan for the crew who cable an LED screen

- **Status:** accepted
- **Date:** 28 November 2026
- **Asked for by:** Colly, 28 November 2026. Of the seven things [the research](../research/led-processors.md) said
  the LED screen builder could do next, Colly chose "All of it, hired kit included". This is the sixth in its list
  and the sixth built, on Colly's "go for step 6": "a drawing on the show pack: the screen from behind, each data
  line numbered with its port, each power circuit with its way on the distro".
- **Builds on:** [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the builder, and the screen kept on its quote
  line), [ADR 0208](0208-a-screens-data-lines-and-what-takes-them-to-it.md) and
  [ADR 0209](0209-a-backup-on-every-data-line.md) (data lines, fibre and backups),
  [ADR 0210](0210-a-panels-receiving-card-and-the-processors-that-drive-it.md) and
  [ADR 0211](0211-what-to-hire-where-our-processors-wont-drive-a-screen.md) (which processor, and what one
  carries), [ADR 0021](0021-call-sheets.md) (the call sheet on a person's own link) and
  [ADR 0042](0042-quotes-prices-and-a-money-view.md) (quotes are sent only to the roles that see money).

## Context

The builder counts an LED screen for a quote: how many data lines, which processor, how many power circuits and
which distro. It says "4 data lines" and stops. On site somebody still has to decide which panels each line takes,
which port it goes into, where its backup comes back, and which panels share a 16 A circuit, and they decide it
standing behind the screen with the quote nowhere near. Two crews decide it two ways, and the processor's own
layout then has to be made to match whatever was plugged.

The sums already know the answer. To count four lines the builder lays the screen out in blocks a line can carry,
and to count eight circuits it adds panels up along the columns. The plan is that same working, drawn.

Who needs it is the difficulty. The crew who cable a screen are mostly freelancers. A freelancer has no sign-in:
they open a private link, and nothing of a quote is ever sent to it. Staff crew sign in, but a phone is sent quotes
only where its role sees money. So the people the drawing is for are the people whose phones can't draw it.

## Decision

1. **The plan is worked out from the screen's line on the quote, by the sums that counted it, and is kept
   nowhere.** `screenPlan` now hands back what a wiring needs with its rows (`wires`: the shape, what one line
   carries, the processor, whether by fibre and with backups, a panel's power, the distro). `screenWiring` lays it
   out, and `keptPlan` builds both from a screen kept on a quote: its answers from the screen's own line, its parts
   from the products on the lines under it (`partsKept`, which the builder's "change it" now uses too). There is no
   new record, nothing new is synced and there is no migration. The layout decisions were lifted out of the
   counting into helpers both use, so the plan can't say a number the quote doesn't: a test lays out 6,144 screens
   and holds every one to the builder's own counts.

2. **It is drawn from the quote that counts.** The invoiced one, else the newest that has gone to the client, else
   the newest draft (`quoteToWire`). A draft being worked on doesn't change what the crew see while a sent quote
   stands.

3. **A data line takes its panels the way the builder counted them.** Where the screen divides into equal blocks,
   a block runs along its columns as a snake, starting at the fed end and at the audience's left; a band of whole
   rows runs along its rows only where it is wider than it is tall. Where it doesn't divide, the lines are one snake
   down the columns cut every so many panels. Blocks are numbered from the fed end, then from the audience's left.

4. **A line's port is its number on its own processor, none left idle.** Several screens on one processor number
   on from the last; a screen split between processors numbers each part from 1, and a heavy outline shows what
   each drives. A backup goes back into the next ports after the processor's lines, or on a processor that keeps
   every line by fibre into the second half of its ports. By fibre the plan says which converter and which output,
   ten lines to a converter, with a backup on the same output of a second set; with a maker's own boxes (Brompton's
   XD) it says which box. They are a suggestion, and the plan says so: cable it this way and lay the processor's
   screen out to match, or cable it to the layout the processor already has.

5. **A power circuit takes whole columns wherever the distro on the quote has the ways.** A column's panels are
   linked to each other anyway, so a circuit that stops halfway down one is harder to plug and to find again. Where
   a column fits a circuit and the distro has ways enough, circuits are cut at column ends, which can be a circuit
   or two more than the fewest; the plan says how many more and why. Otherwise it is the fewest circuits, cut
   evenly along the columns. Circuits number on across screens and across distros ("Distro 2, way 1"), and a way is
   given only where the distro's name says how many it has.

6. **The screen is drawn from behind, and said in words under the drawing.** Column 1, the audience's left, is on
   the right, with every number written the right way round and the rows numbered down both sides. A run is a line
   through its panels in the order its cable goes: a ring on its first panel holds its port or its way, an arrowhead
   marks its last, and where a backup goes back from it a square holds the backup's port. "From behind: column 1,
   the audience's left, is on the right" is under every drawing, since it is the thing to get wrong. Then the same
   again as a list, a line each: "Port 1: 28 panels: column 1, row 1 to column 4, row 1. Backup into port 5". The
   list is the plan for anyone who can't see the drawing, and the check on it for anyone who can. A list of more
   than twelve is folded behind its count.

7. **Runs side by side take the design system's three series colours in turn.** Which run is which is said by its
   number, never by its colour: colour only parts one run from the next, and with more than three runs it comes
   round again. Text is ink. That is the system's rule for a chart (never colour alone) bent one way: its series
   colours are meant for up to three series, and here they are a way to tell neighbours apart, not a key.

8. **It is never drawn smaller than its numbers can be read.** The numbers are set at 12px, the smallest the app
   sets anything, and the drawing is never shrunk to fit. A screen wider than the page sits in a box that is pushed
   sideways, and only sideways, so a thumb on it still moves the page (the rule against scroll caught inside
   scroll). The box opens at its right end, where column 1 and port 1 are. It can be reached and pushed from the
   keyboard.

9. **Fed from the top where it is hung, from the bottom where it is ground stacked, and turned by a tick.** That
   is where the cables come from on each. "Fed from the bottom" (or the top) draws every line and circuit from the
   other end. It isn't kept: it is a way of looking, and each person's copy has its own.
   *Replaced on 29 November 2026 by [ADR 0214](0214-a-wiring-plan-cabled-from-any-edge-its-data-and-its-power-apart.md):
   the data lines and the power circuits are each cabled from any edge of the screen, or in the fewest.*

10. **The office has it on the job's Show pack tab.** A Wiring plan card, on a device that holds the job's quote,
    drawn there with no signal. Print the wiring plan prints it alone, under the job's name: black on white, every
    list open, and the page turned on its side where a drawing is wider than an upright one takes at its own size.

11. **The crew have it on their call sheet, drawn by the server.** Where the quote of a call's job has a screen,
    the call sheet has an "LED screen" section with a link, Wiring plan, to `/f/<token>/sheet/<call>/wiring`. The
    server draws the page with the same code as the app, from the quote as it stands when the page is opened. It is
    for whoever the call sheet is for and only while it is: a person who has said yes to that call or is booked on
    it, while the call goes ahead (ADR 0021). It carries the screen's shape and what feeds it, and never a price,
    a client or a total. With no script on the page, the other end is a link, and what the page folds is written
    again for paper.

12. **Where it can't draw, it says why.** A panel with no pixels on its product has no data lines drawn, and one
    with no power no circuits. A quote with no processor under the screen has its ports numbered as the builder's
    choice would carry them, and says so; one with no distro, or a distro whose name doesn't say its ways, has its
    circuits numbered and not given a way. A panel gone from the stock list has no plan and says to open the screen
    on the quote. A line of more than 10,000 panels isn't worked out at all and says to check its size: that is
    several times any screen that is hired, and it is what a slip on the quote makes (400 across for 40), which
    would otherwise stall a phone, or the server for everybody.

13. **A processor with one port can't take a backup, and the builder now knows it.** Laying out every screen found
    it: with a Brompton Tessera T1, which has a single port, the builder counted a line "with a backup". It is no
    longer suggested to hire where a backup is wanted, it is offered after every processor that can, and chosen by
    hand its line says "It has one port, so it can't take a backup on its data line: choose one with a second
    port". The plan draws no backup for it.

## Consequences

- A crew member on any phone, with no sign-in, opens the same plan the office prints. A change to the quote changes
  it the next time it is opened, with nothing for the office to do. A plan already printed doesn't change: the
  crew's page says to open it again on the day.
- The wiring is a reading of the quote and holds nothing of its own, so there is nothing to keep in step, to move
  when jobs are combined or to erase.
- Signed-in staff whose role doesn't see money don't get the card in the app, since their phone has no quote. They
  have the plan the way a freelancer does, from their call sheet.
- The builder still counts the fewest power circuits, and the plan may draw one or two more to keep columns whole.
  The distro on the quote has the ways for them or the plan wouldn't draw them, and it says so. The builder's own
  count isn't changed here.
- It is a first pass to cable from. The short links between panels and the mains cables aren't counted, phases
  aren't balanced, and it is not an electrical check. It is counted for 60 Hz in 8-bit colour, as all the builder's
  sums are until frame rate and colour depth are asked.
- The server reads a job's quote once more for each call sheet opened, to know whether to show the link, and loads
  the sums only when a plan is opened.
- The app is about 6.3 KB bigger as it travels.
- Not here: the fed end kept with the screen; a line fed from the side; the links between panels counted and drawn;
  the plan sent to the processor's own software; a drawing from the front. Next in
  [the research](../research/led-processors.md)'s order, on Colly's go: frame rate and colour depth.
