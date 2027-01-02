# ADR 0347: What the seats hear from a job's line arrays

- **Status:** accepted; what the seats see and hear is a card of its own on the plan's page, apart from the other checks, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 30 December 2026
- **Asked for by:** Colly, 30 December 2026, choosing "Build steps 1 and 2" of the plan to bring our own PA array sums into the app, where
  step 2 "says on screen that it is not yet compared with a real design". This is step 2.
- **Builds on:** [ADR 0343](0343-a-line-array-on-a-jobs-layout.md) (a line array on a job's layout),
  [ADR 0338](0338-what-a-jobs-layout-means.md) (what the layout means) and
  [ADR 0331](0331-a-3d-plan-is-moved-on-the-whole-screen-on-a-phone.md) (a plan moved on the whole screen).

## Context

A job's layout says what the seats see. Once a speaker could be a line array it drew the array too, and still said nothing of what an array
is for: whether the back row gets what the front row does. Its angles were typed from a plot, a joint at a time. Seats were always a flat
floor, so a raked hall, where the question matters most, couldn't be laid out.

The makers' own software answers this properly. It is closed, it takes a trained hand, and nothing may be taken out of it. What a maker
prints is enough for a first answer: how tall each box is, what its joints set to and how wide it covers.

## Decision

1. **What the seats hear is a check on the layout**, beside what the seats see ([ADR 0338](0338-what-a-jobs-layout-means.md)). For each
   block of seats it says how far under the loudest seat it is, where its quietest part is and how even it is, in three bands: low at
   250 Hz, where the length of the array decides, the middle at 1 kHz, and high at 4 kHz, where its angles do. It's worked out on the
   device from the layout as it's kept, and nothing of it is saved.
2. **It sets one seat against another. It never says how loud.** How much any box puts out isn't held here, so every figure is dB under
   the loudest seat. For the same reason two families of boxes on one job are worked out apart and never added together.
3. **It is the sound straight from the boxes.** Each box is a strip that moves air evenly from top to bottom, added up with its timing,
   which is what makes boxes help or cancel each other. A box that covers a fixed angle by itself, as an A10 does, is a slice of an arc.
   Side to side a box is as wide as its maker says, and opens as the frequency falls. Air takes its share, in a hall at 20 °C. Two arrays
   are taken as playing the same thing at the same level, and what each gives a seat is added. Nothing comes back off a wall, a floor or
   a roof, nothing stands in the way, subs aren't in it, and no box has been measured.
4. **It says whose sum it is before any figure.** "Our own sum, not yet compared with a real design." is under the check's heading, beside
   the map's key, under the plan on the whole screen and by the button that works angles out. What it leaves out is said under the
   figures, with what this layout adds to that: speakers that aren't line arrays, and families worked out apart.
5. **It's drawn on the plan.** A tile sits over each place it was worked out at, at the height of people's ears, in five steps of 3 dB
   under the loudest seat, with the key beside the plan. Three dB is about the least that's heard as louder from one part of a room to
   another. The steps run opposite ways in light and in dark, the loudest furthest from the ground in each, so the map is drawn again
   when the app is switched between them and never reads back to front against its key. The quietest seat is marked and said until
   another is pressed, and a press on a seat says where it is and its figure in each band. Everything the map shows is also said in
   words, and as a table by how far back, so it reads with no colour and no 3D.
6. **With a finger, a seat is picked on the whole screen.** A tap on the plan in the page opens it on the whole screen
   ([ADR 0331](0331-a-3d-plan-is-moved-on-the-whole-screen-on-a-phone.md)) and picks nothing. There a tap picks a seat, and the line under
   the plan says it.
7. **It says when an array aims clear of every seat.** Against the loudest seat, seats read as even when none of them is played to: a hang
   left straight and level over the front rows is the evenest there is. So before any figure the check names each array that aims over
   every head in front of it, or at the floor in front of the first row, or has no seats in front of it at all.
8. **A block of seats can rise towards the back:** how much higher its back row is than its front one. Rows are 0.9 m deep and step up
   evenly from the front row, which is the block's edge nearest the stage and turns with it. It is drawn stepped. What the seats see
   counts it too: each row's eyes are where that row is, and the head in front is a step lower. Crew see the steps and the rise on their
   page.
9. **An array's angles can be worked out from the seats in front of it.** A button on its form tries angles until the level around 2 and
   5 kHz is as even over those rows as these boxes can make it. It uses only angles the box sets to, and for a stack only what its frame
   sets its bottom box to. The top box never aims more than 2 degrees over the last row: sound sent over the last heads only comes back
   off the wall, and is the cheap way to look even. Over one level of seats the angles only grow down the array. The bottom box is kept on
   the front row where the boxes allow. Where they don't, it says so: more boxes than these seats need, or a stack that sits under
   people's ears. It fills in the form. Nothing is kept until the form is saved, and one press puts the angles back as they were.
10. **The same question gets the same answer on every device.** Where the tries start and how many there are is fixed. The sums are done
    off the page, so a big room doesn't hold the app up. A very big one is worked out at fewer places, each standing for more seats, and
    the notes say how far apart they are.
11. **How wide a box covers side to side is part of the array** where that's set on the box, as it is on L-Acoustics' K2, K3, Kara II
    and A10: 110°, 70°, or 90° and wider to one side. It is one setting for the whole array, taken as 110° until someone says.
12. **It is for the office.** The crew's page draws the seats as they rise and shows nothing of this sum. A figure of ours on a call sheet
    would read as signed off ([ADR 0338](0338-what-a-jobs-layout-means.md), point 7, and
    [ADR 0343](0343-a-line-array-on-a-jobs-layout.md), point 8).
13. **An app from before this leaves a block's rise as it was** when it saves the seats.

## Consequences

- It has not been set beside a real design. Until someone who does our sound designs runs a real job through the maker's software and
  compares the two, this finds what is plainly wrong. It doesn't confirm what is right.
- What it was held against is what's in print, in a sketch made before any of it was in the app. Against the measured eight-box curved
  array in M. S. Ureda's "Analysis of Loudspeaker Line Arrays" (J. Audio Eng. Soc., May 2004), it was within about 1 dB inside the beam up
  to 1.6 kHz and about 3 dB up to 8 kHz. Beside the beam the real array was 2 to 7 dB louder from 3 kHz up. So the edge of an array's cover
  is where this knows least, which is what point 7 guards. Side to side, d&b's printed diagrams for the Q1 and the T10 were matched from
  1 kHz up to 2 to 3 degrees on the 6 dB line, on average, and 5 to 6 on the 12 dB line. The figures read off those diagrams aren't in
  this code.
- The tests hold the sums to what can be known without a measurement: 6 dB down at the maker's angle for every box and every setting, the
  same answer when an array and its seats are moved and turned together, two arrays 3 dB over one, each box against the long way round of
  400 points at their true distances, and the rules on where the top and bottom boxes aim in every room tried.
- With no room in it, the back of a real hall gets more than this says, from the walls and the roof, and hears it less clearly. A balcony
  over seats, a pillar, and the crowd in front of a ground stack all shade seats, and none of them is counted.
- A delay hang is added in as if it were another main. Its level and its time are set on the day, and nothing here knows them.
- A floor that changes slope part way back is two blocks of seats. A balcony is a block of its own, put up off the floor.
- The check reads the layout as it's kept, so the map follows an array's new angles once its form is saved, not while they're typed.
- Not tried on a real job, in a real room, or by someone who does designs.
