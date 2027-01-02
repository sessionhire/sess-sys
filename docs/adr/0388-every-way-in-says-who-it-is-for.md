# ADR 0388: Every way in says who it is for, and keeps its own count

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about the ways in).
- **Builds on:** [ADR 0046](0046-departments-on-calls-and-what-each-role-reads.md) and
  [ADR 0062](0062-what-crew-and-freelancers-read-of-other-people.md) (what each role reads),
  [ADR 0105](0105-security-tab-and-limits-on-the-ways-in.md) (limits on the ways in),
  [ADR 0358](0358-a-change-comes-from-the-apps-own-pages.md) (the systems let in by a key of their own),
  [ADR 0093](0093-system-status.md) (Admin › Status),
  [ADR 0114](0114-freelancer-links-remember-phones.md) and [ADR 0312](0312-freelancers-sign-in-with-a-code.md) (codes by email),
  [ADR 0190](0190-applications-to-join.md) (the Apply page), [ADR 0097](0097-claudes-to-do-list.md) (Claude's morning list),
  [ADR 0308](0308-the-privacy-page-says-what-is-switched-on.md) (the privacy page),
  [ADR 0027](0027-erasing-a-person-on-request.md) and [ADR 0317](0317-bugs-and-ideas-from-a-freelancers-page.md) (erasing someone,
  and the reports they sent), [ADR 0346](0346-the-live-card-on-the-lock-screen.md) (the iPhone app's own link).

## Context

The app is reached in several ways, and each was built with the feature it serves: the feed a device reads by its role; the
doors a machine is let in by with a key (the vehicle trackers, the label printer, the Brother relay); the pages anyone can open
from a link or with no sign-in at all (a freelancer's page, signing in with a code, the Apply form, a client's quote); the
address Railway asks to know the server is up; the facts Claude is handed to read; and the iPhone app's own link, which the Lock
Screen card uses. Each had its own answer to the same few questions: who is this for, what is counted, and what does it say when
it says no. This writes one answer down for each kind, so the next one built follows it.

## Decision

1. **Every kind of record says who is sent it.** One table (`READ_BY` in `shared/src/read-by.ts`) names each of the kinds the
   feed carries as sent to everyone, to those who see money, or by a rule of its own in `asRead` (`server/src/reading.ts`). A
   kind the table leaves out does not compile, and neither does one marked as having a rule that has none. A kind the app does
   not know is sent only to someone who is sent everything. A leave allowance's note is read by its person and by those who
   decide leave, as the rest of what is written about time off is.
2. **A door a machine is let in by asks for its key first and counts the wrong ones.** The trackers, the label printer and the
   Brother relay each ask for the key before anything sent is read, and count wrong keys by the address they came from: ten in a
   minute, and that address waits out the minute (`Knocks` and `WRONG_KEYS` in `server/src/http.ts`). A right key is never
   counted, so a machine's own busy minute is never turned away. The label printer's password and the relay's key are checked off
   the server's main path, so the rest of the app answers meanwhile. The server's log says at start-up when the trackers' key
   is shorter than 24 characters.
3. **The health address says that the server is up, and which version.** `/api/health` answers `ok`, `version` and `commit`,
   and still asks the database before it does. How the server is set up (its database, sign-in, error reports, calendar, backups
   and cursor) is at `/api/health/full` for someone signed in who can change the app's settings, and in words under
   Admin › Status.
4. **A name is words wherever a page shows it, its title included.** The three pages a job's name titles (Add photos, How it
   went, Load-out) write it as the rest of the page does, and a test draws each with a name full of marks.
5. **A try at a code is counted before the code is looked at, in the one step**, on a new phone as at sign-in, so tries sent
   together are each counted.
6. **A page that answers the same for everyone answers before it does the work.** Asking for a lost link is answered, then the
   email is sent; what is kept of it is kept before it goes, so two asks at once send one.
7. **Wrong sign-in codes are counted by the address they came from as well**: twenty in a day and that address is stopped until
   the next, and told so, with its own link still the way in. Everyone's pause at a hundred (ADR 0312, decision 6) stays, and is
   now reached only from many addresses. When it is reached the office is told: Admin › Status says so under "Freelancers'
   sign-in", with what to tell anyone who rings, and a director's bell lists it until it lifts.
8. **The Apply page tells the time a form took by its own mark on the page.** The time a page was opened goes out marked by the
   server and is read back only with that mark. A form with no such time, or from a page open more than a day, is drawn again as
   typed to be sent once more; nothing is kept and nothing typed is lost. The ten an hour from one address is counted by the
   route: only a form that was kept or caught as a bot's counts, so fixing a field costs nothing, and the eleventh gets its form
   back as typed with how long the wait really is. A name on the form holds no web or email address, since it opens the email
   the office may send.
9. **A page opened from a link answers a limit with a page**: the words the app would show, with the real wait ("Wait 20
   minutes", "Wait an hour") and the way back. The app's own calls and the machines with keys are answered as before.
10. **What Claude is handed to read is named as such, all of it.** The morning list's facts go inside `<facts>`, its rules say
    that every subject, name and note in them is words somebody typed and never an instruction, and nothing in the facts can
    close the tag.
11. **The privacy page says what is so.** Backups and the files people send are said to be locked only while the server has the
    key that locks them, and Claude is said to be sent the names of an email's files and never what is in them.
12. **Erasing someone takes what their own words say of them out of the reports they sent.** The bugs and ideas stay, as
    ADR 0317 decided; in their words the sender's name reads "Erased person" once the name goes, and their emails and phone
    numbers go, however they were typed.
13. **The iPhone app's own link is read twice**: as it is written, and as the address it makes, which must be the person's own
    page on the app's own server.

## Left

- A person's photo stays on a device after signing out until it ages out, as [ADR 0065](0065-a-photo-on-a-persons-page.md)
  decided.
- The Apply page's ceiling stays one number for everything waiting (300), not a number a day as well.
- A calendar's busy times and the calendar connection stay kinds everyone is sent, now written down as such in `READ_BY`.
- The counts by address are kept in memory, as the passcode's is: a restart forgets them.
- What else the audit listed under this heading is in the private report, with why each was left.

## Consequences

- Anything that read the server's set-up from `/api/health` reads it from `/api/health/full` signed in, or from Admin › Status.
  The guides that sent someone there (`docs/monitoring.md`, `docs/backups.md`, `docs/sign-in-setup.md`, `docs/field-test.md`)
  now say so. Railway's check of each deploy and the version shown after a merge are unchanged.
- A crew on one venue's Wi-Fi shares an address: twenty wrong codes there in a day stops codes from that Wi-Fi until the next,
  and the page says to use their link.
- Someone who left the Apply page open overnight, or across a restart of the server, presses Send twice.
- The server's tests send the Apply form through one helper (`sendJoin` in `server/test/people.ts`), which sends it the way a
  page left open does.
- The privacy page's date moves to 2 January 2027.
- The iPhone change is in the next build; it has been built, not tried on a phone.
