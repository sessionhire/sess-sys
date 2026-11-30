# ADR 0228: Bringing in the crew form, with passport, date of birth, home and emergency contact

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "Can you review this [the crew form's results sheet] And use it to update
  the crew list. Any fields that we are missing you can add". Colly agreed the plan: "Go ahead".
- **Builds on:** [ADR 0025](0025-crew-profiles-and-bringing-in-the-list.md) (bringing in the crew list),
  [ADR 0193](0193-payment-details-kept-locked.md) (payment details kept locked),
  [ADR 0184](0184-sole-trader-or-company.md) (sole trader or company),
  [ADR 0064](0064-making-another-email-the-main-one.md) (other addresses), [ADR 0221](0221-who-holds-a-company-email-address.md)
  and [ADR 0226](0226-staff-sign-in-with-their-own-google-account.md) (company addresses and staff sign-in).

## Context

The office sent freelancers an online form asking who they are, how to pay them, what they do and their certificates.
Its results sheet has about fifty people, most already on Crew. It asks for things the app had nowhere to keep: date of
birth, passport number, home address, an emergency contact and dietary needs. The crew list upload (ADR 0025) read a
plainer sheet and didn't know the form's long questions, its address split over seven columns, or that its second
"First name", "Last name" and "Phone number" are the emergency contact's.

## Decision

1. **New on a person:** home address, emergency contact (name and phone) and dietary needs or allergies. They go in the
   change feed but are held back from anyone who can't see a person's contact details, as their phone and email are, and
   are on the profile's Change form under "Home, emergency contact, dietary needs".
2. **Passport number and date of birth are kept locked, as payment details are** (ADR 0193): sealed on the server under
   the same key, never sent to devices, read only by directors and the office on a "Passport and date of birth" card,
   masked (the year of birth, the passport's last three) until a director asks to see them in full, which the history
   records. Only a director can take them off. They go when the person is archived, erased, combined away, or after 12
   months without a booking, by the same daily rule.
3. **The upload reads the form.** Its questions are known by their words; the address is put back together as lines;
   the first department ticked is the person's, the others and the "specific areas" go in as skills; sole trader or
   company is read; placeholder answers ("n/a", "0000000000") count as blank. Answers that don't read (a date of birth,
   passport, IBAN or emergency contact that is their own number) are left out with a note on the row, never blocking it.
4. **Payment and identity details from a file are locked before the preview** and only kept for someone who has none:
   a file never replaces what the app already holds, since the person or the office may have corrected it since. The
   history says how many were kept, never whose. Someone who doesn't see money, or a server without the key, brings in
   the rest without them, and the row says so.
5. **The app's own word wins where the office has chosen:** the person's name stays the app's unless it was only spelt
   from their address; their department stays the app's when one is set; a staff member's company address stays their
   main one (their own address would let them sign in, ADR 0226, so it isn't added for them).
6. **Nobody is contacted.** Bringing in the list sends no invite, message or calendar change.

## Consequences

- Duplicates the form shows up (one person on Crew twice under two addresses) still need combining by hand; the upload
  warns when an unmatched row has the same name as someone on Crew.
- Nothing reads the passport or date of birth for anything yet; they are kept for travel and insurance.
