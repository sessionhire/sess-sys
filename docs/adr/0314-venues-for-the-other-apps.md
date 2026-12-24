# ADR 0314: Venues for the other apps

- **Status:** proposed; point 3 replaced by [ADR 0323](0323-corrections-to-a-venue-from-the-other-apps.md)
- **Date:** 23 December 2026
- **Asked for by:** Colly: "Can all the apps just get a feed of the venues from the sess-sys project?"
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md) (a venue's 3D plan) and [ADR 0012](0012-personal-calendar-feeds.md) (a private address as the way in).

## Context

A venue's 3D plan is kept on its page here, but Pixel Map Maker and Throw Calc only got it as a file someone saved from one
and opened in the other. Both are public web pages with no sign-in, and Pixel Map Maker has no server of its own, so
nothing there can hold a password for everyone. A building's drawing isn't for everyone either.

## Decision

1. **A feed of venues' 3D plans, read with a private link.** The link answers with a list; the link and a plan's id answer with
   that plan's venue file, just as it's kept. The list says what version of itself it is.
2. **It gives the venue's name, and each plan's name, size and when it was put there.** No address (people type access notes
   there), contact, notes or jobs. No other kind of document can be read with it.
3. **It only reads.** A plan put right in another app is saved there and replaces the old one on the venue's page, by someone
   signed in.
4. **A link for each place it's used**, named by whoever makes it, so one can be turned off without the rest. Admin says when each
   was last used, to the hour. Turning one off works at once, but what was already opened stays on that computer.
5. **Directors make them and turn them off**, as everything about who can get in is theirs.
6. **The link is shown once.** Only a hash of its code is kept, so neither the database, a backup nor an export can give it away.
   It's masked in the server's log, as a freelancer's is.
7. **Any web page may ask.** The code is what lets it in, and no cookie is looked at, so allowing only certain sites would keep
   nobody out while stopping Light and preview copies. Requests are limited by address.
8. **The apps keep the link in the browser**, never in a map or a layout, as those get passed on.

## Consequences

- Whoever has a link has every venue's 3D plan until it's turned off. There's no link to just one venue.
- Restoring a backup brings back links turned off since it was made. They need turning off again.
- Start fresh takes the links with everything else.
- Light and Crewbox can read the same feed when they're made to. Crewbox works with no internet, so the show pack still carries
  the plan to site.
