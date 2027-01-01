# ADR 0356: Who changes what gets someone in

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing what to fix next from the audit of 1 January 2027 (findings 7 and 8).
- **Builds on:** ADR 0034 (roles), ADR 0060 (system admins, and who changes how a role holder signs in), ADR 0046 and ADR 0062 (a
  head of department is sent the links and rates of their own department), ADR 0114 (a link remembers phones), ADR 0312 (freelancers
  sign in with a code sent to their email), ADR 0350 (a sign-in ended on purpose).

## Context

Three things on a person's record decide who gets in as them, and each already has an owner:

- **How someone who holds a role signs in** (their email and type) is changed by a role that changes settings, and a director's by
  a director.
- **A freelancer's email** is where their sign-in code, their link check and a lost link are sent, so it is as good as their link.
  A link is given out, and changed, by the roles that are sent it: the office, directors and the head of the person's own
  department.
- **A person's department** decides which head is sent their link and their rate.

The app asks these questions in several places: the person form, the contact form, combining two records, making another address
the main one, and archiving. This decision gives each of those places the same answer, from one rule each, on the server and on the
device.

## Decision

1. **Archiving someone who holds a role asks what changing their sign-in asks.** A role that changes settings archives the office,
   a head or the warehouse; a director archives a director. Archiving signs a person out everywhere and takes their payment details
   off, so it is held to the same hands as their sign-in. Staff crew and freelancers are archived as before, by anyone who changes
   crew. (`mayArchive` in `shared/src/roles.ts`.)
2. **A freelancer's email is changed by a role that is sent their link**: the office, directors, and the head of their own
   department. That covers the person form, the contact form and making another of their addresses the main one.
   (`linkReadersOnly` in `shared/src/reading.ts`.)
3. **A person's department is changed by a role that is sent their link** too. A head moves people within their own department's
   list and adds new people to it; someone in another department, or in none, is moved by the office or a director.
4. **Combining two records needs both to be the sender's to read**, since combining gives one person the other's email.
5. **A freelancer whose email changes signs in again.** Their sign-ins on every device end with the change, so the next is by a code
   sent to the address that is theirs now.
6. **The screen says so before the press.** Where someone can't change an email or a department the field is read-only with the
   reason under it, and where they can't archive, the reason stands in place of the button. Each refusal names who can.

## Consequences

- A head of department still adds crew, edits their own people and archives staff crew and freelancers. For a person outside their
  department they ask the office, and the form says so.
- A freelancer whose email the office corrects is asked for a code again on their phone. That is one extra step for them, once.
- Changes to payment details from a freelancer's own page go on raising the "ring before paying" note and the office's bell, as
  they did; nothing is added there.
- Nobody signed in and no link changes what they can read.
