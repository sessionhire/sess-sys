# ADR 0213: The frame rate and colour depth an LED screen is counted for

- **Status:** accepted
- **Date:** 29 November 2026
- **Asked for by:** Colly, 29 November 2026: "Start on step 7". It is the seventh and last of the things
  [the research](../research/led-processors.md) said the LED screen builder could do next: "Two choices under
  "More": 50, 60 or 120 Hz, and 8, 10 or 12-bit. They change what a line carries, and on an MX40 Pro what the unit
  loads."
- **Builds on:** [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the builder, and the screen kept on its quote
  line), [ADR 0208](0208-a-screens-data-lines-and-what-takes-them-to-it.md) (data lines counted as they are
  cabled), [ADR 0210](0210-a-panels-receiving-card-and-the-processors-that-drive-it.md) (a panel's receiving card),
  [ADR 0211](0211-what-to-hire-where-our-processors-wont-drive-a-screen.md) (which processor, and what to hire) and
  [ADR 0212](0212-a-wiring-plan-for-the-crew-who-cable-an-led-screen.md) (the crew's wiring plan).

## Context

Every figure the builder held was for 60 Hz in 8-bit colour. That is what every maker sizes a processor by, and
it is the right thing to assume. But a data line is a wire with so many bits a second on it and no more. A picture
sent 120 times a second takes twice the bits of one sent 60 times, and a pixel in 10-bit or 12-bit colour takes
more bits than one in 8-bit. So the same line carries half as many pixels, or fewer.

A screen quoted for 60 Hz in 8-bit and then run at 120 Hz for a camera, or in 10-bit, arrives on site with half the
data lines it needs, and perhaps with a processor that can't drive it at all. The other way round, a show run at
50 Hz gets more on a line with some processors, and an MX40 Pro then loads a bigger screen than it does at 60.

How much changes depends on the maker, the model and, on NovaStar's MX range, the panel's receiving card. NovaStar's
wiki gives a sum and tables for its MX and KU range. Brompton publishes a capacity calculator with a sum of its
own. An older NovaStar sheet gives one figure, or none. No one rule fits all of them, and a rule that is wrong on
the generous side is the one that hurts on site.

## Decision

1. **A screen is asked two more things: its frame rate (50, 60 or 120 Hz) and its colour depth (8, 10 or 12-bit).**
   They start at 60 Hz and 8-bit. The builder counts the data lines for what is chosen, and with them the
   processor, the data cables, the converters and the fibre. The line that says what would change before Add or
   Save says the difference, as it does for any other change: of a data cable, "7, where there were 10."

2. **They are kept on the screen's quote line, and only where they aren't the usual.** A screen kept before this
   reads as 60 Hz in 8-bit, with nothing to bring across. The line's head on the quote says only what is unusual:
   "20 panels wide by 12 high · 2,560 × 1,536 pixels · 50 Hz, 10-bit colour". Two people's changes to one quote are
   merged with the two counted as part of the screen, and a line whose frame rate alone was changed is a changed
   line.

3. **They sit in a fold that starts shut and says where they stand.** Under "How many like this" is a fold named
   "Frame rate and colour depth", with its value beside the name: "60 Hz, 8-bit". Most screens never open it, which
   keeps the research's promise of two questions "hidden unless opened". Shut, it still answers what the screen is
   counted for. On a screen kept at something else it opens by itself, and its value reads in full ink with
   "· changed" after it. Inside are two rows of three choices, one line on what they are for, and, where they
   aren't the usual, one button: "Back to 60 Hz in 8-bit colour". The button goes as it is pressed, so focus is
   put on the 60 Hz choice.

4. **Nothing remembers the choice from one screen to the next.** On each device the builder remembers the panel and
   the product picked for each part, because a house mostly uses the same ones. It doesn't remember these two. What
   last week's show ran at says nothing of this one's, and a remembered 120 Hz would double a quote's data lines
   without a word. Every new screen starts at the usual, and whatever a screen is counted for is said where it
   can't be missed: on the fold when shut, on the quote line, and on the wiring plan.

5. **A processor is counted at the frame rate and depth by its maker's own figures, where they were read.**
   - *NovaStar's MX and KU range, by [its wiki](https://coex.wiki/).* A line carries 950 million bits a second, 95%
     of a gigabit, over the bits a pixel times the frame rate. A pixel is 24 bits in 8-bit colour, 32 in 10-bit on
     the two receiving cards that take it so (the A10s Pro and the A8s Pro), and 48 in 10-bit on any other card and
     in 12-bit. So a line is 659,722 pixels at 60 Hz in 8-bit as before, 791,666 at 50 Hz, 494,791 in 10-bit on
     those two cards, and 329,861 at 120 Hz, in 12-bit, or in 10-bit on any other card. A unit drives no more than
     its picture has room for at that frame rate: an MX40 Pro's 9 million at 60 Hz is 10.8 million at 50 Hz and 4.5
     million at 120 Hz, and the wiki takes it as far as 18 million at frame rates slower than the builder offers.
     An MX30 and an MX20 load no more at 50 Hz than at 60. Nor does a unit drive more than its ports' worth as the wiki's tables count them: 650,000 a
     port in 8-bit, 480,000 in 10-bit on those two cards, 325,000 in deeper colour, and half of each at 120 Hz. An
     MX40 Pro takes 12-bit; an MX30 and an MX20 take 10-bit and no deeper; a KU20 takes 8-bit only.
   - *Brompton's Tessera range, by its capacity calculator.* A port carries 252 million over the frame rate times
     the bits a colour: 525,000 pixels at 60 Hz in 8-bit, 630,000 at 50 Hz, 420,000 in 10-bit, 350,000 in 12-bit and
     262,500 at 120 Hz. A T1 and an S4 take 60 Hz at most. An S8 and an SX40 send 540 million pixels a second at
     most, which at 120 Hz is 4.5 million. All four take 12-bit. An SQ200 isn't in the calculator: it is counted as
     the others are, by the same sum for a port, and faster than 60 Hz or in deeper colour it is marked as counted
     by a rule of thumb, to be checked.
   - *NovaStar's older ranges, and everyone else.* A NovaPro UHD Jr's sheet gives a line 320,000 pixels in 10-bit
     or 12-bit colour, and that is taken as it stands. Where a sheet gives no figure there is a rule of thumb:
     320,000 of every 650,000 in colour deeper than 8-bit, which is that same share; as much less as the frame rate
     is faster than 60 Hz; and no more at a slower one, since only some makers say a line then carries more. By
     their sheets a VX4S takes 10-bit and 60 Hz at most, a NovaPro HD 12-bit and 60 Hz, a UHD Jr 12-bit and 120 Hz.

6. **Whatever is counted by the rule of thumb says so, and comes after what isn't.** Under such a processor:
   "Counted for 120 Hz in 12-bit colour at 160,000 pixels a line and 2.56 million in all, by a rule of thumb: check
   what its maker gives for it." Among our own, and among what to hire, a processor whose figures at that frame
   rate and depth are its maker's is offered before one counted by the rule of thumb, where both take as few units.

7. **Away from 60 Hz in 8-bit, no unit is said to drive more than its ports carry between them.** That is how
   Brompton's calculator counts a unit too. A UHD Jr in 10-bit is 16 ports of 320,000, which is 5.12 million, and
   not the 10.4 million it loads in 8-bit. A VX4S in 10-bit is 1.28 million. Without this the builder said "drives
   10.4 million" of a unit that then needed more ports than it has.

8. **A processor that doesn't take the frame rate or the depth isn't offered, and the processor's line says which
   and why.** "Novastar MX30 and Novastar vx4s Processor aren't offered for 120 Hz in 12-bit colour: each takes
   10-bit colour at most." It is the pattern of [ADR 0210](0210-a-panels-receiving-card-and-the-processors-that-drive-it.md):
   what was left out is named with its reason, so nobody wonders where the VX4S went.

9. **With no processor to go by, a line is the planning figure by the rule of thumb.** 650,000 pixels at 60 Hz or
   slower in 8-bit, 320,000 in deeper colour, and half of either at 120 Hz. Where the stock list has no processor
   and one is suggested for hire, the lines are counted as that one carries them.

10. **The wiring plan says what its lines were counted for, where that isn't the usual.** In its facts: "10 data
    lines from 1 × Novastar MX40, counted for 50 Hz in 10-bit colour." And as a note under the drawing: "The lines
    are counted for 50 Hz in 10-bit colour: a faster frame rate or a deeper colour may be more than they carry."
    Whoever sets the processor up on site is the one who can undo the count, by picking 60 Hz where the quote
    counted 50.

11. **How it was worked out says whose sum a line's figure is.** NovaStar's, with the sum written out ("a line's
    pixels × 24 bits × 50 Hz, under 95% of a gigabit") and, in 10-bit, which of the two weights this panel's card
    takes. Brompton's. A sheet's own figure. Or the rule of thumb in full.

12. **A unit's pixels are said to the thousand, rounded down.** "3.25 million", "5.12 million", "8.294 million".
    Said to one place, a unit of 3.25 million would read as 3.3 million beside a screen of 3.28 million that it
    doesn't drive.

## Consequences

- A 10 by 6 metre screen of the 3.9 mm panel is 2,560 × 1,536 pixels. On the MX range it takes 7 data lines at
  60 Hz in 8-bit and 5 at 50 Hz. At 50 Hz in 10-bit it takes 10, on an MX40 Pro, since an MX30 no longer drives it
  whole. At 120 Hz it takes 20, which is every port of an MX40 Pro. At 120 Hz in 12-bit it takes two MX40 Pros side
  by side. Before, the quote said 7 lines and one MX30 whichever of those the show ran at.
- With what the house holds, a screen in 12-bit colour is given the NovaPro UHD Jr before the MX40 Pro, up to the
  5.12 million pixels its sheet's figure allows: it is the smallest of ours that drives it, which is the rule of
  [ADR 0211](0211-what-to-hire-where-our-processors-wont-drive-a-screen.md). The office picks the MX40 Pro from the
  list where it would rather have it. The rule is left as it is.
- Three frame rates and three depths, the ones the research named. A show at 25, 30 or 48 Hz is counted at 50 or
  60, since a slower picture takes no more of a line. One at 100 Hz is counted at 120. Nothing faster than 120 Hz
  is offered. The line inside the fold says to count for the fastest and deepest the show uses.
- Counted for the frame rate and the colour depth alone. By the wiki, 3D halves a line and a unit on the MX range.
  By Brompton's calculator, ultra-low latency halves a Tessera line. The builder asks about neither. Choosing
  120 Hz comes to the same on an S8 or an SX40 at 60 Hz, and to within a panel a line on the MX range, but the
  builder doesn't say so: a show that uses either has its figures checked by whoever runs the processor.
- Not counted, from Brompton's calculator: it holds a port to 50 panels unless network switches are used, and on an
  S8 or an SX40 it counts a panel under 64 pixels a side as 64. The first bears on coarse panels, under about 100
  pixels a side, where 525,000 pixels is more than 50 of them: a line of those on a Tessera processor may be
  counted longer than Brompton allows without a switch.
- The wiki rounds its table of a line's pixels to the nearest one (791,667 at 50 Hz) where the builder rounds down
  (791,666). It is never a panel's difference.
- Colorlight's processors, and any other whose sheet wasn't read for this, are counted by the rule of thumb in
  deeper colour or at 120 Hz, and say so.
- A quote's price moves with the choice where its kit does: more data cables, more converters, a bigger processor
  or a second one.
- The app is about 2.3 KB bigger as it travels.
- This is the last of the research's seven. What is left of them is the last part of step 5, a processor the list
  doesn't know being asked once for its pixels and ports, which waits for Colly's go.
