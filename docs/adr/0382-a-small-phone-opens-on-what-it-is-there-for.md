# ADR 0382: A small phone opens on what it is there for, and a line names the device in the hand

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about a phone).
- **Builds on:** [ADR 0057](0057-venues-on-the-map.md) (the map above the Venues list),
  [ADR 0272](0272-the-pick-bar-on-a-phone.md) and [ADR 0273](0273-the-camera-band-and-the-list-follows-the-scan.md) (the pick
  list's bar and camera on a phone), [ADR 0104](0104-stages-tasks-and-one-next-button.md) (the five stages named across
  a job), [ADR 0242](0242-the-finish-moves-text-size-and-shorter-pages.md) (a phone's larger text),
  [ADR 0054](0054-charts-on-home.md) (Home's charts) and [ADR 0160](0160-new-asks-the-kind-first-and-quotes-live-on-jobs.md)
  (the add on Jobs says "New").

## Context

The audit's small findings about a phone were each an hour's work, and each left a person on a phone a step short of
what they had opened the screen for.

- **Venues opened on a map that filled the screen.** On a 390 by 844 phone the search box started at 780px, behind the
  bar at the foot, and the first venue at 900px. Every other list shows its search and its first rows at once.
- **A camera that could not be turned on said to type the number "in the field above", and no field was there.** On a
  phone the pick list's number box waits out of sight until it is asked for. The button at the foot read "Stop
  camera" with no camera running. The catalogue said the same with its search box scrolled away.
- **Lines named the wrong device.** A phone was told to plug a printer into "this computer", and a desk that a count
  was "kept on this phone".
- **The largest text on the smallest phone.** At 360px across with the text at 1.3 times, Week opened with the end of
  today off the side, the five stage names on a job ran into each other ("QuotingPlanningGoing out"), Stock's New
  product ran past the edge, and the pick list's row of departments hid its last one with nothing to say so.
- **Words.** With nothing in the app yet, the warehouse and staff crew were told to press New job and New person,
  which they are not given. Home's season chart called its two halves "First week" and "Second week". The Offer form
  wrote a day as 2027-01-24 and said "1 aren't".
- **"Show as table"** on Home was wider than a phone and pushed Menu off the bar at the foot.
- **A pick row's item numbers** were the smallest, greyest text on the row, two to a line, each a finger's slip from
  the next one's Not going.

## Decision

1. **On a phone, the Venues list opens on its search and its venues, and the map is a press above them.** Under 640px
   the map is a shut fold, "Map of 52 venues", in the place the map had. Open, it is the map as it was, with its line
   and Find the rest. From 640px it is drawn open, as before. The map's own code is not fetched on a phone until it is
   asked for.
2. **A camera that cannot be turned on tells the screen it is on** (`onProblem`, `web/src/stock/Scanner.tsx`). The
   pick list brings its number box out over the message, with the cursor in it, as More's Type a number does. The
   button at the foot reads "Put the camera away", since nothing is running to stop. The message says where a number
   is typed on that screen: "in the Find box above" on the catalogue.
3. **A line about what is kept or done here names what the app is open on: "this phone", "this tablet" or "this
   computer"** (`web/src/thisDevice.ts`). A phone and an Android tablet say what they are. An iPad says it is a Mac,
   so a tablet is told by having only a finger to point with. No line in the app writes one of the three by hand,
   but for the screens only a phone opens. A card is "held a moment" before it is dragged only where it is in a hand.
4. **At the largest text on the smallest phone, what is there gives way before it runs off the side.**
   - The five stages are equal parts unless a name's longest word is wider than its fifth. That stage then takes the
     room its word needs and the others share the rest. The rule between two dots is drawn as a half from each, so it
     meets where the two stages do. Under about 340px the names stop growing with the phone's text.
   - In Week the names column is no wider than a third of the screen, and a day is no wider than the room beside the
     names and the fade. Today opens whole.
   - A title and its add that cannot share a line put the add under the title, at the right. A title of several words
     still wraps beside its add.
   - The pick list's row of departments fades at the edge with more past it, as every Views row does.
5. **"Nothing here yet" names the add only to someone who has it.** Anyone else reads "The office adds jobs" or "The
   office adds crew".
6. **A chart's screenfuls on a phone are called by what they show.** The season's two are their months, "Jul to Jan"
   and "Feb to Jun".
7. **A day on the Offer form's "why not free" lines is written as crew write it**, "Sun 24 Jan" and a run as "Sun 24
   Jan to Tue 26 Jan", through the one helper every other day goes through.
8. **"Show as table" scrolls sideways inside its own box**, which a keyboard reaches, and its headings wrap. The page
   keeps the phone's width.
9. **A pick row's item numbers are in the ink, and one to a line where the pointer is a finger**, each beside its own
   Not going. They stay the quieter thing on the row by weight, as the review of 5 November 2026 decided.

## Consequences

- On a phone the Venues map is one press further away than it was. Its count is on the button, and the line that
  says which venues are not on it yet is inside.
- An iPad in a desk browser's mode with a trackpad attached reads "this computer".
- A fold with no field in it (a map, a list of earlier days) now puts the focus on its Close as it opens. Before, the
  button that was pressed went away and the focus was left on nothing.
- At the largest text the five stages are no longer equal widths on a small phone.

## Left as it is

- **The add on Jobs still says "New".** That is Colly's decision of 12 November 2026 (ADR 0160): a job can be a gig,
  an errand or a meeting. The line shown with no jobs yet pointed at "New job", which is not on the button, and now
  says "with New, at the top".
- **On a 360px phone at the largest text the pick list keeps under half the screen.** Giving it more means reshaping
  the bar at the foot, which was settled with Colly over four steps (ADRs 0272 to 0275) and is theirs to see on a
  phone first.
- **Home's chart columns are narrower than a fingertip at the largest text**, as ADR 0381 left them.
