# ADR 0304: Two people in one form don't undo each other

- **Status:** accepted; a save of an older copy doesn't bring back a record someone else removed since, by [ADR 0366](0366-something-removed-is-not-brought-back-by-an-older-copy.md); a form with a name of its own keeps its typed boxes on the device until it is saved, by [ADR 0380](0380-a-form-keeps-what-is-typed-until-it-is-saved.md); what travels with a box (a place's room and drawing, a size's panels) is kept or turned down with it, by [ADR 0387](0387-a-phone-says-what-is-really-wrong-and-keeps-what-it-was-told.md)
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026, choosing the first eight findings of the audit of 22 December 2026 to build.
  This is findings 1 and 2.
- **Amends:** [ADR 0049](0049-holding-up-at-real-size.md) (an edit made against an old copy), which looked only at what a
  device hadn't heard of yet.
- **Keeps:** [ADR 0113](0113-two-people-on-one-draft.md): a quote's draft, which saves itself, is still merged line by line.

## Context

A form copied its record as it opened and saved that copy. With one job open on a desk and on a phone, whoever pressed Save
second put back every box the first had changed, and neither was told.

ADR 0049's check didn't catch it. A change says how far its device had read (`seen`), and the server looks for what others
have changed after that. But a device with signal hears of the other person's change within a second or two, so by the time
the form was saved its device had read past the change, and the server saw nothing newer.

Its list had gone out of date too: it held 24 of the 74 commands two people can send about one record. Boxes were added
to forms over two months and not to the list, which nothing noticed, so the office's notes on a job, an emergency contact, a
place in a rack, a client's answer to a quote, hours on site, a debrief, a task and most of Admin's cards were saved over
whether or not the device had heard.

## Decision

**A box follows the record until someone types in it.** A form asks for its boxes with `useBoxes`
([web/src/boxes.ts](../../web/src/boxes.ts)), giving it what each would say for the record as the device has it now. One
nobody has touched shows another person's change as it comes in, and that is what's saved for it. One the person has typed
in keeps what they typed, and remembers what it said when they began.

**A box they both changed is said before it's sent.** On Save, a box somebody else has changed since the person began on
it, to something else, stops the save with a line beside the button: "Someone changed the notes to “Load in at the front
gate” while you had this open. What you typed is still here: save again to use yours instead." Pressing Save again is on
purpose, and goes. It says what the other person put wherever a line can hold it.

**A change says how far the device had read when its form was drawn,** not when it was sent, so the server's own look
(`server/src/seen.ts`) covers the gap between the two. Nothing new is sent: it's the `seen` every change already carries.

**Every box is looked at, and a new one can't be forgotten.** [`shared/src/checked.ts`](../../shared/src/checked.ts) puts
every command in one of two lists: checked, with each box it sets in words, or not, with why two people couldn't save over
each other. A test fails for a command in neither, and for anything a checked command carries that is neither a box nor
explained. Each checked command is also run against a server and every box it set read back from the change feed under the
name the check uses, so one listed under the wrong name is caught as well.

**What doesn't go as a command is held to the same.** A file sent with its details says how far its device had read. The
details kept locked on the server (payment, passport and date of birth) are saved whole and never in the feed, so those
forms say when the ones they were drawn from had last changed, and the server turns down a save over newer ones, saying who
changed them.

## Not done

- Two people's words in one box are not merged: the second is told, and chooses.
- A line says "Someone", not a name: the feed a device reads doesn't carry who. Admin › History does.
- One press on or off, and what only adds, moves on or takes away, is as it was: the later press is what's wanted, or the
  server already turns the second down.

## Consequences

- Two people can have one job, person, product or card in Admin open and both save, and both keep what they did.
- A form stays level with the record while it's open, so a box can change under someone who isn't typing in it.
- A new form uses `useBoxes`, and a new command goes in one of the two lists, before the tests pass.
