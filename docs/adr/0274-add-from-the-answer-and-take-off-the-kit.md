# ADR 0274: Add to the kit from a scan's answer, and take kit added at the pick list off again

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: step 3 of the pick list redesign for phones, chosen on its card. It
  takes in his questions of the same day about adding kit at the pick list: whether scanning kit that isn't listed
  adds it (it doesn't: it counts out as "Not on the kit"), and whether kit added there can come off after (only the
  office could, on the job's page).
- **Builds on:** [ADR 0272](0272-the-pick-bar-on-a-phone.md) (the answer and its Undo in the pick bar) and the kit
  the warehouse adds at the pick list (3 December 2026, the note that starts "Added at the pick list").

## Context

A scan of something the kit hasn't got said so, and told the person to add it. The button to do that was on the
item's row, which could be anywhere in the list. And once kit was on the job from the pick list, the person who put
it there couldn't take it off: a slip stayed until the office removed it.

## Decision

1. **The answer to a scan of kit that isn't on the job offers "Add to the kit"**, beside Undo, for those who may
   change kit, for as long as it's still off the kit and out. One press puts as many as are out on the kit for the
   whole job, marked as added at the pick list, as the row's own button does. The answer's words are shorter where
   the button is there: the buttons are what to do about it.
2. **Adding has an Undo**, from the answer or from the row: it takes the line off again.
3. **Kit added at the pick list is tagged on its row**, "Added at the pick list", with why, in place of the plain
   note.
4. **"Take off the kit"**, in words on that row, going out, for those who may change kit. It removes the lines added
   at the pick list. When the product then has no line left, the numbered items scanned out for it aren't going
   either: each goes back in stock, as Not going does. What was counted out, not scanned, stays on the row as not on
   the kit, to be counted back, and the answer says how many. **Undo** puts the lines and the scans back.
5. In the bar, an answer with two things to press takes the row, and the two share the next one.

## Design

- **Job of the view:** get the kit out or back, and know at each scan that it took.
- **For:** *Default Effect* (the likely next step for kit scanned out and not listed is one press, where the eye
  is); *Loss Aversion* and forgiveness (every add and take off has an Undo, so neither needs a question first).
- **Heuristics:** error recovery (a wrong add no longer needs the office); user control; recognition (the tag says
  who put it there). Button levels (ADR 0239): Add to the kit is a plain outline beside the bar's one fill; Take off
  the kit is words, as a line's Remove is.
- **Departures:** none.
- **Left open (rated 2):** a row that is all out folds under what's done, so its Take off the kit is a tap further
  away. Counted kit isn't sent back by Take off, since a count has no one scan to take back.

## Consequences

- The office's notice and the quote's "New on the job" read the kit as it stands, so kit taken off again drops out
  of them.
