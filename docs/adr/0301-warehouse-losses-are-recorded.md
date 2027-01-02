# ADR 0301: Warehouse losses are recorded

- **Status:** accepted; point 1 now has an Undo, a limit at what the shelf holds and room from Count out, by [ADR 0371](0371-a-slip-on-missing-is-taken-back-with-undo.md)
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026: "Go with 5 and 6, merge as I go" of the missing-kit plan (step 5:
  "Can't find it going out, a short count recorded as missing, and a yearly loss total").
- **Builds on:** faults and missing kit (ADR 0018), stock counts (ADR 0030), pick lists (ADR 0017, ADR 0072),
  [ADR 0299](0299-missing-kit-is-chased.md) (missing kit is chased) and
  [ADR 0300](0300-the-vans-loaded-when-a-person-says-so.md) (which left a gap's reason to this step).

## Context

Kit lost in the warehouse left no record. A picker who couldn't find cables the stock list said were on the shelf
had nothing to press: the row stayed short and the reason stayed in their head. A stock count that came up short
offered one fix, "Set to 17", which lowered the record and so erased the loss: nothing on Repairs, nothing chased,
nothing to add up. And nowhere said what a year's losses came to.

## Decision

1. **Can't find it, on a pick row going out.** Where the job still needs counted kit that the stock list says is on
   the shelf, the row's count line has **Can't find them** beside Count out. With nothing typed it takes all the
   job still needs (and no more than the shelf is said to hold); a number typed first takes that many. It reports
   them missing (`fault.report`, as any missing report), with the note "Couldn't be found on the shelf, picking for
   <job>".
   - **Not put on the job.** The loss is the warehouse's, so the report carries no job and never reaches a client's
     damage statement.
   - The row then says "3 of these are reported missing, so fewer are on the shelf than it says", because missing
     counted kit stays in its place's count until it is found or written off (ADR 0018).
   - Numbered items are reported from the item, as before: a picker can't say which number isn't there.
2. **A short count records what's missing.** On a count's page a short line now offers **Record 3 missing** first,
   then Set to 17. Recording reports the gap missing ("Short at the count of Bay C2") and leaves the record as it
   was: found, nothing changes; written off, the count comes down then, with the loss in the history. Set to stays
   for the record that was simply wrong. "Set all" no longer sets short lines: a loss is decided line by line.
3. **Lost this year.** Repairs ends with "Lost in 2026: 14 pieces written off as missing, about €630 to replace",
   from the missing reports written off since January. Pieces with no value on their product are counted and not
   priced.
4. **Chased like any missing kit.** Both reports ring the bell, sit on the to-do list due in a week, and show their
   worth on Repairs (ADR 0299). No new record, command or table.

## What it doesn't do

- No reason picker (broken, swapped, lent). The note says where it was found out; more than that hasn't been asked
  for.
- It doesn't lower what a place holds when kit can't be found. The count is the record of what should be there, and
  the missing report is what takes it off what's free.

## Consequences

- A short count set with Set to still leaves no loss record: that is now a choice made beside the better one.
- The year's figure only counts what was written off, so it grows as open reports are decided, not as they're made.
