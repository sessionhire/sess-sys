# ADR 0317: Bugs and ideas from a freelancer's own page

- **Status:** accepted; erasing the sender takes their name, emails and phone numbers out of a report’s words, by [ADR 0388](0388-every-way-in-says-who-it-is-for.md)
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026 ("add in the freelancers page a way to request a feature or report a bug")
- **Builds on:** [ADR 0002](0002-crew-booking-links.md) (their page is plain HTML), [ADR 0058](0058-notifications.md)
  (notifications), [ADR 0108](0108-the-purchase-list-on-a-freelancers-link.md) (a list on their link) and
  [ADR 0308](0308-the-privacy-page-says-what-is-switched-on.md) (what we hold on them).

## Context

A freelancer whose page did something odd, or who wished it did something more, had only the office's phone number.

## Decision

1. **One form on their page**, "Report a bug or send an idea", near the foot: which of the two, and what it is, in their words. The
   kind of phone or computer goes with it, and the form says so. No choice is made for them, as a wrong one would mislead the office.
2. **Admin › Reports** lists them for the office and directors, open ones first. Each is marked Done or Not doing, and can be
   opened again. Heads and crew don't have it, as they don't have Admin.
3. **The sender sees where each is at** under the form: Sent, Done or Not doing. They see only their own.
4. **It's on the bell** of the office and directors while it's open. Nothing is emailed or texted to anyone.
5. **Kept on the server only** (`app_reports`), not in the sync: no other screen needs it. The history says a report was sent, not
   what it says. It is in the sender's own download, the export and the backups; combining people moves it, and erasing someone keeps it
   with no name.
6. **Twenty a day from one person**, so a link passed on can't fill the list.

## Consequences

- The bell looks when the office's app opens or other news arrives, so a report can take a while to show there.
- No screenshots at first: [ADR 0319](0319-screenshots-with-a-report.md) added them.
- Open, Done and Not doing became five steps, tracked on GitHub, in [ADR 0322](0322-where-a-report-is-at-tracked-on-github.md).
- Staff have no form of their own. The same table would take theirs.
