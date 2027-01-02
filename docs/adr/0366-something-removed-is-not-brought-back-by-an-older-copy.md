# ADR 0366: Something removed isn't brought back by a save of an older copy

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 19).
- **Amends:** [ADR 0304](0304-two-people-in-one-form-dont-undo-each-other.md) (two people in one form), whose check looked
  only at a record that was still there.
- **Builds on:** [ADR 0049](0049-holding-up-at-real-size.md) (an edit made against an old copy) and
  [ADR 0135](0135-an-admin-can-delete-a-quote.md) (a deleted quote isn't brought back by a save).

## Context

Many saves make their record if it isn't there, so that one form both adds and changes. That is also what a save from a
phone with no signal looks like after someone else has removed the record: the phone still has its copy, the person
changes a note on it, and when the signal comes back the server, finding nothing there, made it again. The person who
removed it wasn't told, and neither was the one who saved.

It happened to a mark on a venue's plan, something in a job's layout, a task, a supplier, a package, a place in the
warehouse, and a document (which came back without its file). A person who had been combined into another came back
as a second record the same way.

## Decision

1. **A save says what removes its record.** In the list of what is checked for a clash (`shared/src/checked.ts`), each
   save that can make its record names the change that takes the record away. Eleven do: a supplier, a place, a package,
   a person's document, a document on a venue or client, a mark on a plan, something in a layout, a task, an item's
   certificate, a place in a rack and a vehicle's document.
2. **The server turns the save down when someone else removed the record after the device last read it.** It reads the
   record's last entry in the feed since then: if that is a removal, and it wasn't made from this device, the save isn't
   applied. The person reads "Someone removed the task “Order haze” on another device before your change got here, so it
   wasn't put back. Add it again if it's still wanted.", with what they typed kept beside it as for any refusal.
3. **Whoever removed it can put it back, and so can anyone who knows it has gone.** A save from the device that made the
   removal is applied (an Undo is one), and so is a save from a device that has already read the removal.
4. **A person combined into another isn't made again.** A save of the record that was folded in is refused, whatever
   the device says it had read: "This person was combined with Dara Quinn, so they're one record now and this wasn't
   saved. Open Dara Quinn to change their details."
5. **A test keeps the list whole.** Every save, upsert and set that is checked for a clash either names what removes its
   record, clears by its own rule, or says in the test why it needs neither (a client is never removed; a sight line's
   save never makes one).

## Consequences

- A phone back from a day with no signal can be told that something it changed has gone. It is one line in its Not done
  list, with the words to add it again.
- A save from a copy of the app old enough to say nothing of what it had read is applied as before, except for a combined
  person.
- What a removal took with it (a document's file) is not brought back by adding the record again: the file is sent again.
