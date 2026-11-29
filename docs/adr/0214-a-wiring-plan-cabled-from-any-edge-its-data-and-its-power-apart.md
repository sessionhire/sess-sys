# ADR 0214: A wiring plan cabled from any edge, its data and its power apart

- **Status:** accepted
- **Date:** 29 November 2026
- **Asked for by:** Colly, 29 November 2026: "In the wiring diagram - can we prefer that lines start and end on an
  edge for both data and power. And give options for cabling to start/end going horizontally too, from left to
  right." And then: "Maybe give a few options - Cable from top, cable from bottom, cable from left, cable from
  right, and least cables. Can you do this for the data and power separately".
- **Builds on:** [ADR 0212](0212-a-wiring-plan-for-the-crew-who-cable-an-led-screen.md) (the crew's wiring plan,
  whose ninth decision this replaces), [ADR 0208](0208-a-screens-data-lines-and-what-takes-them-to-it.md) (data
  lines counted as they are cabled), [ADR 0209](0209-a-backup-on-every-data-line.md) (a backup on every line) and
  [ADR 0213](0213-the-frame-rate-and-colour-depth-a-screen-is-counted-for.md) (what a line is counted for).

## Context

The wiring plan drew every data line and every power circuit from one end of the screen: the top where it is hung,
the bottom where it is ground stacked. Both ran along the columns. One tick, "Fed from the bottom", drew both from
the other end. That is how the builder counts a screen's data lines, and it is one true way to cable one. It is not
the only way, and on some screens it is not a good one.

- **A cable that starts or ends in the middle of a screen is work.** Its first panel has to be reached across the
  back of the screen, and so does its last, which is where a backup goes back from. On a screen 12 panels wide and
  24 high, the lines drawn from the top are blocks three columns wide and half the screen high: 6 of the 8 start or
  end away from the edge. Laid along the rows, every one of the 8 starts on one side and ends on a side.
- **Power was drawn in the fewest circuits wherever whole columns took more than the distro had ways for.** Each
  circuit then carried on from the foot of one column into the next, so most began in the middle of the screen. A
  screen 20 wide and 12 high was drawn in 12 circuits that way, when a row of 20 is what one circuit feeds.
- **The kit doesn't always stand above or below the screen.** The processor and the distro stand at the side of a
  stage as often as under it, and a crew then cables along the rows from that side.
- **Data and power don't always come from the same place.** The distro may be at one side while the processor's
  lines come down from the truss.

The screens named here are of a half-metre panel that draws 147 W at most, so that a 16 A circuit feeds 20 of them,
on a NovaStar MX30 with an 18 way distro, unless another is named.

## Decision

1. **A screen's data lines and its power circuits are each cabled one of five ways: from the top, from the bottom,
   from the left, from the right, or in the fewest cables.** They are chosen apart, so the data can come from the top
   while the power comes from a side. "From" an edge means every run starts there. "Fewest cables" means the fewest
   lines, or circuits, that carry the screen, whichever way each then runs.

2. **Left and right are as the plan is drawn, which is from behind.** The left of the drawing is the audience's
   right. The plan says so each time it names a side: "Cabled from the left as it's drawn (the audience's right)".
   Whoever chooses is looking at the drawing, and whoever cables is standing behind the screen, so the side they
   see is the one to name. Columns are still counted from the audience's left, as before.

3. **Data lines from the top or the bottom are the lines the builder counted.** The same lines, with the same panels
   on each, started from that end. Nothing about the quote changes with the choice.

4. **Data lines from a side run along the rows.** A line takes as many whole rows as it carries. Where the
   processor hasn't the ports for that many lines, the rows are cut into two blocks across, then three, as the
   builder cuts columns. Where a line needn't be a tidy block (NovaStar's MX and KU range), the last resort is one
   run along the rows, cut wherever a line is full. A strip that is taller than it is wide isn't offered as a way
   from a side: it is whole columns by another name.

5. **Data lines in the fewest are the fewest from any edge.** Each part of a screen is tried from all four edges,
   as counted, in tidy blocks, and running on. The fewest lines win. Between ways that take as few, the one with
   fewer ends away from the edge wins, and after that the usual end, the usual side, the far side and the far end.
   Each part chooses for itself, so the two halves of a screen that two processors drive are each cabled from their
   own side.

6. **Power from an edge is whole columns, or whole rows, to a circuit.** From the top or the bottom a circuit feeds
   as many whole columns as it can; from a side, as many whole rows. Where one column alone, or one row, is more
   than a circuit feeds, each is cut on its own into as few as feed it, so that no circuit carries on from one
   into the next.

7. **Power in the fewest is the fewest circuits that feed the screen.** That is whole columns from the usual end,
   or whole rows from the usual side, wherever either already is the fewest. Otherwise it is one run along the
   columns, cut evenly, each circuit carrying on from one column into the next, as the plan drew it before.

8. **Left alone, the plan takes the way that starts and ends every run on an edge, wherever the kit on the quote
   carries it that way.** The way it takes is marked "(suggested)" in each choice.
   - *Data.* The usual end, as the builder counted: the top where hung, the bottom where ground stacked. But where
     that leaves any line starting further in or ending away from the edge, and from the usual side none does in no
     more lines, the plan takes the side.
   - *Power.* Whole columns from the usual end, where a column fits on one circuit and that is either the fewest or
     within the ways of the distro on the quote. Otherwise whole rows from the usual side, on the same terms.
     Otherwise the fewest.
   - The usual side is column 1's: the audience's left, which is the right of the drawing.

9. **The usual end comes first, even where a side would take a cable fewer.** A screen 16 wide and 7 high is fed
   from the top by 8 circuits of whole columns, though 7 of whole rows would feed it. Most screens are cabled from
   where they hang or stand, and a plan that changed sides for one circuit would be harder to trust than one that
   costs a cable. "From the right" and "Fewest cables" are one choice away, and each says what it takes.

10. **The plan says what a way takes, against the quote and against the edge.**
    - Fewer data lines than the builder counted: "6 data lines from 1 × Novastar MX30. That is 1 fewer than the quote
      counts." The plan's own way never takes more lines than the quote counts.
    - More circuits than the fewest: "That is 2 more than the fewest, so that no column is split between two."
    - Runs that start or end away from the edge, where a way leaves any: "13 of them start or end away from the
      screen's edge."
    - Runs that start further in than the edge they are cabled from. On a screen that two processors share, a line
      of the far half starts at the join, not at the edge. The note under the drawing says how many do.

11. **A way the kit on the quote doesn't carry is said, not hidden.**
    - *More data lines than the processor has ports.* The plan can't draw it, so it draws its own way and says why:
      "Cabled from the left as it's drawn (the audience's right) this would take 6 data lines, more than Novastar
      VX4S has ports for. It's drawn from the top."
    - *More data lines than the quote counts.* It is drawn, with a warning to add what they take to the quote or to
      cable it another way. The quote's data cables, and its converters by fibre, are counted for the builder's
      lines.
    - *More circuits than the distro has ways.* It is drawn, each circuit numbered and none given a way, with a
      warning to cable it another way or to change the distro on the quote.

12. **The choice is a way of looking, and is kept nowhere.** On the office's card it lasts while the card is open.
    On a crew member's page it is in the address alone (`?data1=left&power1=fewest`, screens counted from 1), so
    the page drawn again is the same page, and the plain link draws the plan's own. Nothing is written to the job,
    the quote or the call. This is what ADR 0212 decided of its tick, for the same reason: the
    plan is read from the quote each time and holds nothing of its own.
    *Replaced on 29 November 2026 by [ADR 0217](0217-the-offices-cabling-kept-with-the-job.md): the office's choice
    is kept with the job, and is the way every crew copy opens. A crew member's own choice is still in the address
    alone.*

13. **On the office's card each screen has two choices under its name: "Data cabled" and "Power cabled".** Each
    is a select of the five ways. A row of five buttons is what the design system gives a choice of up to five,
    but "From the bottom" and "Fewest cables" don't fit five across at 320px, and its own rule for labels that
    don't fit is a select. Under them: "Left and right are as it's drawn, from behind. The choice isn't kept: the
    crew make their own on their copy." Once either is changed, a button, "Back to the suggested cabling", puts both
    back. It goes as it is pressed, so focus moves to the first choice.
    *Changed by [ADR 0217](0217-the-offices-cabling-kept-with-the-job.md): a choice here is kept as it is made, and
    the words under the choices say so.*

14. **The choices come before everything they change.** A choice changes the facts ("Cabled from the left as it's
    drawn…"), may add a warning, and redraws the drawing. All of that sits under the two choices, so choosing never
    moves the thing just pressed, and whoever reads the page top to bottom, by eye or by screen reader, meets the
    choice and then what it comes to.

15. **On the crew's page the same two choices are a form with a button, "Draw it this way".** The page has no
    script ([ADR 0212](0212-a-wiring-plan-for-the-crew-who-cable-an-led-screen.md)), so the server draws the plan
    again and the page comes back at that screen. A link, "Back to the suggested cabling", shows once it is changed.
    With more than one screen, changing one leaves the others as they were. The form sits where the office's
    choices do, under the screen's name.

16. **What is printed is what is on the screen.** The office's print and the crew's both print the plan as it is
    cabled when Print is pressed, with the choices themselves left off the paper. The words under each drawing say
    which way it is.

17. **"Fed from the bottom" is gone.** The tick of ADR 0212 turned both the data and the power to the other end.
    "From the bottom", chosen for either, is the same thing.

## Consequences

- What the plan now takes for itself, on three screens:
  - *20 wide by 12 high.* Data: 7 lines from the top in whole columns, as the quote counts. Power: 12 circuits
    from the right in whole rows, one row of 20 to a circuit. Before, it was 12 circuits that each began where the
    last ended. From the top it would be 20 circuits, 2 more than the distro has ways.
  - *12 wide by 24 high.* Data: 8 lines from the right in whole rows, where from the top 6 of the 8 start or end
    away from the edge. Power: the fewest, 15 circuits, and the plan says 13 of them start or end away from the
    edge. Whole rows would take 24 circuits, 6 more than the distro has ways.
  - *16 wide by 7 high.* Data: 4 lines from the top. Power: 8 circuits from the top, 2 columns to each. From a
    side, 7. In the fewest, 6, each starting or ending away from the edge.
- The plan can now show fewer data lines than the quote: 20 by 12 from a side is 6 lines of two rows where the
  quote counts 7 of three columns. The builder's count is left as it is. A quote that counts a line too many has a
  spare cable on site; one that counted too few would not.
- Chosen by hand, a way can ask for more than the quote holds: 26 wide by 10 high from a side is 10 data lines
  where the quote counts 7. The plan draws it and says to add what the extra lines take.
- A screen's two halves on two processors, cabled from one side, have the far half's lines start at the join. The
  plan says how many, and "Fewest cables" cables each half from its own side.
- Every way is laid by the figures the builder counted with, and tested over six thousand screens: each of the five
  ways, for data and for power, puts every panel on exactly one line and one circuit, never more on a line than it
  carries, and starts every run where it says it does.
- Not here: the office's choice kept with the job, so that every crew phone opens on it. That needs a field kept
  and synced with the job, and was not asked for. *(Asked for the same day, and built:
  [ADR 0217](0217-the-offices-cabling-kept-with-the-job.md).)* Nor the builder counting a screen's lines from a side, so that
  the quote and the plan agree where a side takes fewer. Nor one edge for one screen and another for the next
  chosen in one go, a line drawn by hand, or a cable's length.
- The crew's page is drawn again by the server for each choice, which needs a signal. The plan as it first opened
  stays on the phone as before.
- The app is about 2.6 KB bigger as it travels.
