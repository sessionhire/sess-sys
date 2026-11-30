# ADR 0221: Who holds a company email address

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "set up an action that checks who is currently holding a @sessionhire.com
  email", "to remove old staff". Colly chose a card in the app's Admin over a weekly GitHub report or a one-off check.
- **Builds on:** [ADR 0052](0052-google-only-for-staff.md) (Google is the only way in for staff),
  [ADR 0098](0098-claude-drafts-quotes-from-the-mailbox.md) (connecting a Google account under Admin › Connections, its
  key locked) and the breach plan's sign out everywhere (docs/data-protection.md).

## Context

Every member of staff has a Google Workspace account at sessionhire.com, and that account is also their way into the
app. When someone leaves, two things should happen: their person on Crew is archived (which signs them out of the app),
and their Google account is suspended or deleted. Nothing joined the two, so an address could stay live, and paid for,
long after its holder left, with nobody noticing.

## Decision

1. **A card under Admin › Connections, "Company email addresses", for the directors** (`company`), as everything about
   who can get in is. The office doesn't see it.
2. **A Workspace admin connects it once**, signing in with Google and allowing one thing: to see the list of users
   (`admin.directory.user.readonly`). The app can't read anyone's mail, see their files, or change an account. The key is
   locked as the calendar's and the mailbox's are, in its own one-row table, `company_accounts_link`, left out of the
   export.
3. **The list is read from Google each time the card opens, and never kept.** It reads each account's name, address,
   whether it's suspended, archived or an admin, when it was made and when it was last signed in to.
4. **Each account is set beside Crew and the app's sign-ins**, and flagged for a look, the strongest reason first:
   - its person is **archived on Crew** but the address is still live;
   - **nobody has signed in to it for 60 days**, or it was never signed in to and was made over 60 days ago;
   - **nobody on Crew has the address**: a shared mailbox such as operations@, or someone not in the app.
   A suspended or archived account is never flagged; it's listed apart, with a note that Google still charges for a
   suspended one until it's deleted or archived. Staff on Crew, not archived, whose company address Google no longer
   has are listed too, to archive.
5. **The app removes nothing.** Each row links to the account's page in Google Admin, where it's suspended or deleted,
   and to the person on Crew, where they're archived.

## Consequences

- Google's Admin SDK API has to be on for the app's Google Cloud project, and the person connecting has to be allowed to
  see users in Google Admin. If either is missing, the card says so and asks to connect again.
- The record of a person's last Google sign-in is Google's: it can lag a day.
- Nothing is sent to anyone. Reading the list is all the app does with the connection.
