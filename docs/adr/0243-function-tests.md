# ADR 0243: Function tests, that kit works as it should

- **Status:** accepted
- **Date:** 6 December 2026
- **Asked for by:** Colly, 4 December 2026: "add in another test for equipment similar to PAT tests to make sure
  equipment is functioning". On 6 December Colly chose both ways for one to fall due: every so many months, set on the
  product, and after every job, built in two steps.
- **Builds on:** inspections ([ADR 0020](0020-inspections.md)) and certificates on items
  ([ADR 0094](0094-certificates-on-items.md)).

## Context

A PAT says an item is electrically safe, and a thorough examination says lifting gear is fit to lift. Neither says it
works: an amp can pass its PAT with a dead channel, and a desk with a dead fader. The warehouse checks that kit works,
but the app had nowhere to keep it, and nothing stopped kit that failed the check from going out.

## Decision

1. **A function test is a third kind of inspection**, beside the PAT and the thorough examination, kept the same way:
   on a numbered item, passed or failed, who did it, when, and a note. It's recorded on the item's page or a batch at a
   time on the Testing page, where Function test is a third choice beside PAT and Thorough examination.
2. **A product says how often its items need one**, in months, from 1 to 60, or blank for never, as for the other two.
   Six is suggested. Counted stock has none, as it has no PAT: a pile of cables can't be tested one by one.
3. **It stops kit as the others do.** An item whose last function test failed, or that's overdue, can't go out until
   it passes, and it shows on the Stock tab's Inspections due with the rest. One never recorded is listed, not stopped.
4. **No certificate.** It's our own check: no law asks for it and no tester issues one, so nothing asks for a
   certificate for it, and the Testing page offers none for a round of function tests.

## Consequences

- Stock migration: `models.function_months`, and `inspections.kind` takes `function`.
- Step 2, still to build on Colly's go: a tick on a product for kit that needs a function test after every job, so kit
  back from a job waits for one before it can go out again.
- Not yet: a checklist of what a product's function test covers (offered, not asked for).
