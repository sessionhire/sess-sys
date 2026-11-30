# ADR 0226: Staff sign in with their own Google account too

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "Can we change the login for staff to be Gmail accounts used too, for those
  who we set the role as staff for". Colly agreed the plan, and chose any Google account over Gmail addresses alone:
  "that's fine to allow others".
- **Changes:** [ADR 0003](0003-staff-sign-in.md) and [ADR 0052](0052-google-only-for-staff.md) (Google the only way in
  for staff, and only the company's Workspace). Google is still the only way in.
- **Builds on:** [ADR 0034](0034-roles-and-what-each-can-change.md) (roles, matched by email),
  [ADR 0064](0064-making-another-email-the-main-one.md) (other addresses a person answers to),
  [ADR 0221](0221-who-holds-a-company-email-address.md) (who holds a company address).

## Context

Staff signed in only with a sessionhire.com Workspace account (Google's `hd` claim), or an address named in the
server's settings (`STAFF_EMAILS`). Some staff work from their own Gmail and don't have, or don't use, a company
account, so the only way to let them in was a Railway variable per person.

## Decision

1. **Anyone whose type is Staff on Crew, and not archived, may sign in with any Google account whose address is on their
   page**: their email or one of their other addresses. Google must have verified the address.
2. **Company addresses still come in only through the Workspace.** A personal Google account can be made with a
   sessionhire.com address, so an address on a `STAFF_DOMAINS` domain is never let in this way, only with the
   Workspace's `hd`.
3. **Everyone else is still turned away**: freelancers (they keep their links, ADR 0114), archived people, and any
   address nobody on Crew has. Signing in never adds anyone to Crew.
4. **An account let in this way is held to Crew on every request.** `users.outside` marks it, and its sessions count
   only while someone on Crew is staff, not archived, with its address. Archiving them, making them a freelancer or
   taking the address off their page signs that account out at once. Workspace accounts are not held to Crew.
5. **Who can change that is the office and directors** (`settings`), as with a role holder's addresses: a staff
   person's email and type, putting someone on Crew as staff with an address, combining addresses into a staff person,
   and bringing a member of staff back from the archive. Heads of department, who could change staff crew's email
   before, can't now; freelancers' they still can.
6. **Google's account picker is no longer narrowed to sessionhire.com** (the `hd` hint), so it offers every account
   the browser holds.
7. **Admin › Connections lists, for the directors, "Signing in from outside sessionhire.com"**: every address of staff
   on Crew that isn't a company one, with its person and when it last signed in to the app.

## Consequences

- Nothing to set on Railway or in Google. `STAFF_EMAILS` still works, and is no longer needed for staff on Crew.
- Staff imported from the calendars with a personal address can sign in as soon as this is live. The new Admin list
  shows who they are.
- What a signed-in account can do is unchanged: its role, from its person on Crew (ADR 0034).
- A Google account's address can be changed by its holder to another address they can verify. The app matches by
  address on each sign-in and each request, so an account that moves to an address nobody on Crew has stops working.
