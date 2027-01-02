# ADR 0324: Freelancers by name in Admin › Use

- **Status:** accepted; the link pages have their names, and what a 3D page fetches for itself isn't counted as a page, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 25 December 2026
- **Asked for by:** Colly, 25 December 2026: "I can't see the names of freelancers in the stats section. Is that by
  design? I'd like to be able to see them".
- **Changes:** [ADR 0215](0215-a-record-of-the-screens-people-open.md) and [ADR 0318](0318-who-is-in-the-app-now.md),
  which counted freelancers' pages with nobody to them. The rest of both stands.

## Context

Admin › Use names staff but only counted freelancers' pages, so directors couldn't tell who uses their page and who
never opens it. That was by decision, not a limit: the server knows whose page it is serving.

## Decision

**A freelancer's own page is recorded with who they are**, in a new `person_id` on `use_screens`: which part of their
page and when, never which job, and never their link.

**Only where the browser has shown it's theirs:** signed in with a code (ADR 0312), or a phone that has opened their
link before (ADR 0114). WhatsApp and the like fetch a link to draw its preview the moment it's sent, which would read as
"opened it" for someone who hasn't. So the first look on a new phone has no name, and every one after it does.

**Not when it's the office looking.** A page opened in a browser signed in to the app as someone else has no name.

**Shown in two places in Admin › Use,** to directors alone:

- **In the app now › Also in the last hour:** each freelancer with the last part of their page they opened. Their pages
  hold no live connection, so the app can say when a page was opened, not whether it's still open.
- **Who used it › Freelancers, on their own page:** how many pages, on how many days, and when last.

**The same limits as staff's.** The record's switch covers it. 90 days, then a count with nobody named. It goes when
they're erased, follows them when two people are combined, and is in the file of everything held on them. It is never
used to measure anyone's work.

**The privacy page says so,** with its date moved on. So does [data-protection.md](../data-protection.md).

## Consequences

- Pages opened before this have no name, and can't be given one: nothing kept says whose they were.
- The office opening someone's link in a browser that isn't signed in to the app, twice, still reads as them.
- A freelancer can object to it (it rests on legitimate interest). The switch is for everyone, so one person's objection
  would need a change to the app.
- The data protection adviser reading the privacy page should read this part too.

## Rejected

- **Naming every look at a link.** A preview would count as the person.
- **Freelancers' paths, journeys and the download.** They stay staff's: a page from a link has no visit to follow.
- **Clients and applicants by name.** Not asked for.
