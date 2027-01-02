# ADR 0308: The privacy page says what's switched on, and the download has everything

- **Status:** accepted; everything held on a person is a page in words first, with the file beside it, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md); backups and files are said to be locked only while the server has the key, by [ADR 0388](0388-every-way-in-says-who-it-is-for.md)
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026, choosing the first eight findings of the audit of 22 December 2026 to build.
  This is finding 7.
- **Amends:** [ADR 0193](0193-payment-details-kept-locked.md) (the privacy page, the notice on the Apply page and the
  company's record), [ADR 0027](0027-erasing-a-person-on-request.md) (three more places erasing reaches) and
  [ADR 0305](0305-combining-moves-everything-and-says-what.md) (combining two people changes lists kept inside a setting too).

## Context

Three things say what the company keeps about people: the page anyone can open at `/privacy`, the record of processing it
keeps for the regulator (`docs/data-protection.md`), and the file a freelancer downloads from their page of everything held on
them. Each was written by hand for the app as it was that day, and the app gets a new part most weeks, some of them behind a
switch. So all three had to be remembered each time, by whoever built the part. The website, both app stores and both phone
apps link to the page, and it has to be right without anyone remembering.

## Decision

**The page is drawn from what's switched on.** The server draws `/privacy` each time it's opened, from one list of the companies
the app uses (`server/src/privacy/services.ts`), each with what it does for us, what it's sent and where, and from the switches
in Admin. A company named only while a switch is on is on the page only then: Claude, Current RMS, notifications, trackers, error
reports. It's written for everyone the company keeps details of, not only crew: people who apply, staff, clients, venues,
suppliers, and whoever emails the office. It has what the law asks people be told (GDPR articles 13 and 14) and what both app
stores ask of a privacy policy: the short version first, each line of it going to its part.

**The build stops when it falls behind.** `server/test/privacy.test.ts` reads the code itself:

- every outside address in the server, the app and what they share, and every package, is one of a company's on the list, or on a
  short list of those sent nothing of anyone's, each with why;
- the day at the top of the page moves whenever its words do, and only then;
- every place in the database that names a person, or the account they sign in with, is in a part of the download, or listed as
  left out with why. Each part is then read with a row of somebody's in every place it covers, so it's known to have them.

**The download has everything kept with a person's name to it.** It's one list of parts (`server/src/privacy/own-data.ts`), each
saying which places it holds. It opens nothing (no link, code or calendar address, as the file can be passed on like the link it
came from), shows payment and passport details only masked, as their page does, and has no other person's record in it. It ends
with what isn't in it, such as emails and the notes on a job, and how to ask the office for those.

**The lists inside a setting are one file's business.** Who's copied in on every quote email, whose working day differs and who a
switch is being tried on are lists inside a row, which nothing that asks the database where people are can find.
`server/src/office/listed.ts` holds them for combining two people, erasing one, and the download.

**Erasing reaches three more places:** those lists; the log of codes sent to check a phone; and what went to a client. A quote's
email, a damage statement and what was said of a job's billing are the company's and stay, but say "Erased person" did it, on
every device, and lose the address of anyone copied in.

**One press from where it matters.** The sign-in screen has "How we look after your details" under the button, before Google
hands anything over, and so does You. In the phone apps it opens over the app, as any page of ours does there, since a new tab
is a blank page on Android and leaves the app on iPhone.

**The company's own record says the same.** `docs/data-protection.md` has everything above in the regulator's terms: each kind of
person, what's kept, why, who sees it and for how long; each company, where it keeps things and where its data agreement is; what
to do when someone asks for their details. It covers the app and what the app uses. What the company uses beside the app is for a
director to add there and to "Who else we give it to" on the page.

## Considered

- **A page kept in Admin for the office to edit.** It would let anyone correct a word, and it would be behind the app within a
  month. The words that depend on the company, its name, its email and what's switched on, are already the office's to change.
- **Saying which agreement covers each company on the page.** Some are part of a company's terms and some are signed separately,
  which the app can't know. The page says what each company says of itself, and to ask for a copy; the record has the links.
- **The whole history in the download.** What someone did, and how many times, is in it. Each change one by one has the names of
  clients and other people in it, so the office looks through it when asked, as the law lets it.
- **Asking people to agree to the page.** Nothing here rests on that: each reason is on the page, and the two that are a yes are
  asked for where they're given.

## Consequences

- A new company, package, table or column that has to do with people fails a test until it's on the page, in the download, or
  listed as neither with why. Changing any of the page's words means moving its date, on purpose.
- What each company says of where it keeps things was looked up on 23 December 2026. Nothing in the code notices a company
  changing its own terms: the record says to look again each year.
- Not legal advice: the reasons the law asks for, and what someone can't eat in particular, are for a data protection adviser to
  confirm.
