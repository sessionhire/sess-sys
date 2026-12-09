# ADR 0244: A function test after every job

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, who on 6 December chose both ways for a function test to fall due, and on 7 December said to
  build the second: after every job.
- **Builds on:** function tests ([ADR 0243](0243-function-tests.md)), inspections ([ADR 0020](0020-inspections.md)) and
  scanning kit out and back ([ADR 0017](0017-pick-lists-and-scanning-out-and-in.md)).

## Context

Some kit takes a knock every time it goes out: moving lights, LED screens, desks in a truck. A function test every few
months doesn't catch the one that came back from last weekend broken. The warehouse wants that kit checked each time it
comes back, and kept in until it has been.

## Decision

1. **A product can need a function test after every job**, a tick beside the months on Change details. It can have
   both: every six months and after every job.
2. **Kit back from a job since its last function test can't go out** until it passes one. "Back" is a scan back on a
   pick list, of the item or of the case it's in now. An Undo and the scan it takes back don't count, as for what went
   out. It shows as "Function test needed since it came back on …", in the same places and colour as an overdue test,
   and the item's card says which job it came back from.
3. **Only from when the tick is set.** The server notes when it was set (`function_after_job_from`), and only kit back
   after that waits. Setting it on a product whose items have been out for years doesn't stop them all at once.
   Unticking it clears the note.
4. **Scanning it back says so**, as what happens next rather than as something wrong: "It needs a function test before it
   goes out again." The scan's answer stays green.
5. **Kit waiting for its test is off what's free for jobs**, as kit overdue a test is. Testing it puts it back.

## Consequences

- Stock migration: `models.function_after_job` and `models.function_after_job_from`.
- A phone's clock decides the order of a scan back and a test, as it already does for scans: a test recorded before the
  scan back, by a phone's time, doesn't count for it.
- Not yet: a checklist of what a product's function test covers (offered, not asked for).
