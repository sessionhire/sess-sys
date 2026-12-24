# ADR 0319: Screenshots with a bug or an idea

- **Status:** accepted
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026 ("Add the ability to upload screenshots")
- **Builds on:** [ADR 0317](0317-bugs-and-ideas-from-a-freelancers-page.md) (the reports) and
  [ADR 0029](0029-documents.md) (files in the storage)

## Context

"The map is blank" says less than a picture of it. ADR 0317 left screenshots out, as they need the private file storage.

## Decision

1. **Up to three with a report**, chosen from the phone in the same form, and never asked for: most reports need only words.
2. **JPEG, PNG and WebP**, up to 10 MB each, told by their first bytes. Those are what every browser shows; an iPhone turns its own
   kind of photo into a JPEG for a form that asks for these. They're kept as sent, as a screenshot made smaller can't be read.
3. **The form still needs no script.** It posts as the documents form does. One from a page opened before this came still goes through.
4. **All or nothing.** If a picture is refused, or the storage is away, nothing is sent: what was typed is drawn back, and the page asks
   for the screenshots again, as no browser lets a page keep them. The refusal says it can go without them.
5. **The office and directors open them** under Admin › Reports, whole. The sender's page says how many went with each.
6. **Erasing someone deletes theirs.** A screen of theirs can show their name, days or pay. The words stay, with no name, as ADR 0317
   has it.

## Consequences

- The nightly backup lists them but doesn't hold them, as for every other file (ADR 0029).
- A photo taken with the phone's camera, rather than a screenshot, can carry where it was taken. Only the office can open it.
