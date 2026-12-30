# ADR 0343: A line array on a job's layout

- **Status:** accepted
- **Date:** 30 December 2026
- **Asked for by:** Colly, 30 December 2026, choosing "Build steps 1 and 2" of the plan to bring our own PA array sums into the app. This is
  step 1, an array on the plan. Step 2, what the seats hear, gets a record of its own.
- **Builds on:** [ADR 0335](0335-rooms-and-a-jobs-layout-in-its-venue.md) (a job's layout in its venue),
  [ADR 0338](0338-what-a-jobs-layout-means.md) (what the layout means) and [ADR 0342](0342-the-rigging-plot-on-a-job.md) (the rigging plot).

## Context

A speaker on a job's layout was a box of whatever size was typed. A hang of twelve J8 and a pair of wedges looked alike, the hang's weight
was whatever someone remembered to type, and nothing said a stack was taller than its maker allows. The quote already says which boxes are
going, and how big a box is, what it weighs and what its joints set to are in its maker's published sheets and manuals.

## Decision

1. **A speaker can be a line array:** which box, how many, which of the family each one is, whether it hangs or stands on the ground, the
   angle at each joint and how the whole of it is aimed. Nine boxes to start: d&b's J, V, Y, Q1 and T10, and L-Acoustics' K2, K3, Kara II
   and A10. They are one list in the shared code, where a fly sheet for the crew can read the same boxes.
2. **Every figure is the maker's own, and says where it was read.** One that wasn't read is said as not known. It is never guessed, and
   never taken to mean there is no limit. Nothing comes from the makers' design software, which their terms keep closed.
3. **The makers' limits are held, where they were read.** A joint is only offered the angles the box has. No more boxes stand in a stack
   than the maker allows on the base it names, and the bottom box sits only how that base sets it. No more hang in one array than the maker
   gives as the most. The server holds the same, so nothing gets round the form.
4. **Past that it says whose call it is.** How many may hang at a given set of angles comes from the load on each link, which this doesn't
   work out. So a hang inside the maker's most is taken, with the words that it is for the maker's software to say.
5. **Its size follows its boxes.** It is drawn a cabinet at a time, at its true size and curve, with its frame and a motor when it hangs.
   What's kept is the size of the whole of it, so clashes, doors and what the seats see work as they did. A hang is placed by the top of
   its top box, which is what's typed; where its lowest point comes is worked out.
6. **Its weight is its boxes and its frame**, where the frame's weight was read. That sum starts the weight box, with the words to add the
   cable and the motor, and follows the boxes until someone types their own. With no weight typed, the rigging check counts the boxes as
   "at least", and never calls that point fine.
7. **The quote's PA boxes are offered to place**, found by name as the stock list writes them. Half of an even number is offered first, as
   one side of a left and a right, and never more than hang in one array. What's left is offered after.
8. **Crew see the drawing, the boxes, the size and how high its top is.** The angles and the worked-out lowest point stay with the office.
   Crew hang from the plot ([ADR 0342](0342-the-rigging-plot-on-a-job.md)), and a figure of ours on a call sheet would read as signed
   off ([ADR 0338](0338-what-a-jobs-layout-means.md), point 7).
9. **An app from before this leaves an array as it was** when it saves the speaker, and the server still holds the limits for it.

## Consequences

- This is how big an array is, what it weighs and what its boxes set to. It isn't a rigging design, and the form says so where it matters.
- L-Acoustics' rigging manuals weren't read, so K2, K3 and A10 have no limits here and no frame weight: their weight box starts empty and
  says why. Nine Kara II in a stack, whole degrees for Q1, and an A10's joint as half of each box's own angle are our reading of the
  papers. Each is marked in the list.
- A sub, or two families in one array, isn't an array here. It stays a speaker sized by hand.
- The cabinets are drawn by the shared venue code, so the other apps that take it draw an array when they next take a copy.
- Typing fifteen angles from a plot is slow. Working them out is step 2.
- Not tried on a real job, or held against a real plot.
