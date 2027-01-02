# ADR 0390: A job's fly sheets: typed from the design, issued by name, ticked with no signal

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "Work in the rest of these", of the fly sheet plan's steps after the rigging plot.
  These are its steps 2 (our own sheet) and 3 (changes and no signal), together: the plan says ours shouldn't be relied on
  at a gig before the second is in.
- **Builds on:** [ADR 0342](0342-the-rigging-plot-on-a-job.md) (the rigging plot it is typed from), [ADR
  0021](0021-call-sheets.md) (who a call sheet is for), [ADR 0304](0304-two-people-in-one-form-dont-undo-each-other.md).

## Context

Crew flying a PA array work from a printout: each box from the top down and the angle it's set to. When the design moves, the
old printout is still on the truck, and two people on a hang don't know which joints the other has done. The maker's software
makes the design; we aren't a source for any of its numbers.

## Decision

1. **A sheet is a hang**, on the job's Show pack tab: boxes from the top down with the angle at each joint, the frame and how
   it's tipped, heights, weight, points with their loads, which design it is from, and a note.
2. **Nothing is worked out.** No number comes from our own array calculator, none is suggested, and one not given reads "Not
   given". An angle the box can't set to is refused; more boxes than the maker allows is warned of. A sheet can't be issued
   without its design's name or with an angle unchosen.
3. **Issued by name.** What's typed is the office's until someone says they've checked every number against the design. The
   issue names the save they checked, so a change made meanwhile turns it down. Whoever can change a job can issue.
4. **Versions.** Issued again, each changed line says what it was and since which version. A tick made before its line
   changed no longer counts, nor one on a box whose upper neighbour changed, as that joint has to be undone.
5. **Ticks are shared and aren't a sign-off**, which every sheet says. The latest press on a line stands, by the time it was
   made on the server's clock.
6. **Read on the call sheet**, by everyone booked on the job, as a page of its own. Nobody is messaged about one. The card
   tells the office who hasn't opened the version that's out: the audio crew, or everyone where no call says audio.
7. **With no signal.** Opening the call sheet keeps its fly sheets on the phone, until the day after the job is over. The
   worker the call notifications use opens them when the network doesn't answer, or takes six seconds. Ticks wait on the
   phone and go when they can. The page says as of when it's true. The page asks every half minute while it's on screen, and
   a newer version stops it: nothing more is ticked until the new one is loaded. The copy goes when the sheet has gone, and
   on signing out.

## Design

- **Job:** the crew's page: set the next joint right. The card: get a checked sheet to the crew.
- **For:** Loss Aversion: what a changed line was, and that the sheet in hand is out of date, are the loudest things on the
  page. Default Effect, kept away from: no angle is filled in, as a plausible default at a joint would go unread. Goal
  Gradient: how many lines are done stays in view.
- **Heuristics:** visibility of status (version, who stands behind it, as of when); error prevention (the whole sheet is
  read back before the issue button); recognition (the same lines in the same order on the screen, the phone and paper).
  Open 2: a phone with no signal can't know a newer version is out. It says so by the time it was last right.
- **Departures:** a tick takes effect at once where the design system would use a switch: a checklist on a rig is ticked, on
  paper and on a phone. A tick that's done is the accent, as the system's checkbox is, never green, as it isn't a sign-off.

## Not done

Reading the numbers from the maker's own PDF waits on real examples and the maker's word. A real iPhone and Android phone with
no signal haven't been tried.
