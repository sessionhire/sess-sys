# ADR 0215: A record of the screens people open

- **Status:** accepted; freelancers are named since [ADR 0324](0324-freelancers-by-name-in-admin-use.md)
- **Date:** 29 November 2026
- **Asked for by:** Colly, 29 November 2026: "Can you build some basic analytics into the app, users/page views/paths/
  flows? I want there to be a source of data we can use for investigation where the expected user path through the app
  is different to what is observed." Asked whether staff are recorded by name or by role only, Colly chose **by name,
  directors only**.
- **Builds on:** the user flows map of 13 November 2026 ([docs/user-flows-2026-11-13.md](../user-flows-2026-11-13.md))
  and its review of 24 November, which are the *expected* paths; [ADR 0006](0006-audit-trail-and-export.md) (the
  history already says what each device changed and when); [ADR 0027](0027-erasing-a-person-on-request.md) (erasing someone);
  [ADR 0034](0034-roles-and-what-each-can-change.md) (what directors alone may do).

## Context

The flows map says how the app expects a job to go. Nothing says how people really move through it: the history holds
what was *changed*, not what was looked at, so a person who opens five screens to find one thing, or who never finds
it, leaves no trace. Colly wants that trace, as data to investigate with.

This is step 1 of 3, agreed with Colly before building: **the record** (this ADR), then pages in Admin that read it
(people, screens, where people go next), then the expected journeys set beside the observed ones.

## Decision

**In the app's own database, and nowhere else.** No outside analytics service: the people are staff signed in with
Google and freelancers on private links, the data is about how named colleagues work, and the app already has a
database, backups, an export and an erasure path. A third party would add a processor, a cookie question and a script
from another origin for nothing the app can't do itself.

**What is kept: the shape of each screen opened.** The app's addresses already say where a person is, tabs included
(`#jobs/<id>/crew`). Each time the address changes, the device notes its *shape*: plain words (places, tabs) stay, a
day becomes `:day`, and anything else, which is a record's id, becomes `:id`. So `#jobs/:id/crew`, never which job
(`screenShape` in `shared/src/use.ts`; the server takes only strings of that shape, so nothing typed can come
through). With it: when, the visit it was part of (a random id for the tab, a new one after 30 minutes with nothing
opened), the device's sync id, phone or desk, and the app's version.

**Actions are not recorded again.** The history (the `mutations` table) already has every change with the same
device id and the time it was made. A path with its actions (Jobs, a job, its Quote tab, *sent the quote*) is the two
read together by device and time; step 3 does that. No button needs tracking code.

**Who.** Staff rows carry the account and the role, by Colly's choice, so that an odd path can be followed up by
asking the person. Only directors read them (the `company` ability). The server's own pages, which freelancers,
clients and the public open (a freelancer's link pages, a client's quote page, Apply, Privacy), are counted as they're
served, by the route as the code names it (`/f/:token/sheet/:id`) and never the address, with no person, no visit and
no device: a count of pages, not a path.

**How it travels.** The device keeps what it has noted (up to 200, in its own storage, so a warehouse phone with no
signal loses nothing short of that) and sends them every 15 seconds and as the page is hidden, each with how long ago
it was opened, so the server's clock is the one kept, as the history does. Nothing is sent or noted while the record
is off.

**How long.** Each screen opened is kept **90 days**. Past that it becomes a count for its day, kind of person and
screen (`use_days`), with nobody named, and the row goes. Erasing a person deletes the rows of their staff account
at once. Backups and Download everything include both tables, as every table.

**The switch.** On unless a director turns it off: **Admin › Data › How the app is used › Record the screens people
open** (`use.record`, in the history like any setting). It starts on because it reaches nobody outside the app, and a
record that starts at launch is worth more than one started after the first complaint. The card says how many screens
are kept, from how many people, since when.

**Said plainly.** The privacy page tells crew and applicants their pages are counted with nothing saying who. The
record of processing ([docs/data-protection.md](../data-protection.md)) has a row for staff: legitimate interest, to
fix the app; **never to measure anyone's work**; directors only; 90 days.

## Consequences

- Colly should tell staff the app notes the screens they open, and why, before launch; the changelog entry says it too.
- The record starts when this ships; there is nothing from before.
- A screen that changes without its address changing (the search palette, a sheet opened over a page) isn't seen.
  If step 3 shows a gap that matters, that screen gets an address or a named event then, not a general click tracker.
- The table grows by a row a screen: a busy office of ten, a few thousand a day, a few hundred thousand in the 90 days.
  Small beside the change feed.
- The desk and phone are told apart by the layout in use (two columns or one), not the device.

## Rejected

- **A hosted tracker (Plausible, PostHog, Google Analytics).** Another processor for staff's working patterns, and a
  second place to erase from.
- **Recording by role only.** Offered; Colly chose names. With a team this size the useful next step after an odd
  path is a question to the person.
- **Tracking every tap.** More data than anyone will read, and it would carry labels with names in them.
- **Paths for freelancers.** Following one freelancer across their pages needs something that stands for them; a
  count answers "which of their pages get used" without it.
