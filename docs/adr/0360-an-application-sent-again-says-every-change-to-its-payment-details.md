# ADR 0360: An application sent again says every change to its payment details

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing what to fix next from the audit of 1 January 2027 (finding 13).
- **Builds on:** ADR 0190 (applications to join: one email is one application, and sending again replaces it), ADR 0193 (payment
  details kept locked).

## Context

Someone who applies again with the same email replaces their waiting application, so they can put right a typo or add what they
left out. The Apply form invites people to leave payment details for later. Since November 2026 the office's card says when a later
application has different payment details from the one it replaced, so that they ring to check before paying anyone. The check
before paying is done by phone, so the mobile on the card matters as much as the account.

## Decision

1. **None is a value like any other.** Payment details added to an application that had none, or taken off one that had some, are
   a change, and the card says so as it does for one account swapped for another.
2. **The card says when the mobile changed as well**, and then asks for the check to be made another way: a number the office had
   before, or in person. The mobile on the card is no longer called one to trust.
3. **It stays said** however often the application is sent after, and goes with the person's payment details when they are taken
   on, as before.
4. **The card never says what changed**, only that it did: the details stay locked (ADR 0193).

## Consequences

- Someone who applies, then sends again with the bank details they left out, is flagged. That costs the office one phone call before
  the first payment, which they would make for a new payee anyway.
- An application that never had payment details and still has none is not flagged, however often it is sent.
