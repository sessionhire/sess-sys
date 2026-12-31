# ADR 0351: The warehouse is a role again, and crew suggestions reach past an exact skill

- **Status:** accepted
- **Date:** 31 December 2026
- **Asked for by:** Colly, 30 December 2026: "work through all the audit findings", of the audit of 22 December 2026 (findings 29
  to 32, "crew and warehouse").
- **Changes:** [ADR 0051](0051-freelancer-in-place-of-warehouse.md), which took Warehouse out of the list of roles.
- **Builds on:** ADR 0034 (roles), ADR 0046 (what each role reads), ADR 0073 (staff crew and their own steps), ADR 0234 (who Offer
  suggests), ADR 0125 (offers on WhatsApp).

## Context

Since ADR 0051 the warehouse has been a department run by its head, so the person who picks, scans and checks kit back needed a head
of department's role. That role also books crew, and can be let see rates. The audit found that nobody had been given it for that
reason alone: 38 kit moves were recorded on five jobs and none of them was scanned.

The same audit found three smaller things in how crew are asked. Offer's suggestions matched a role's words to a skill's exactly, so 13
of the 21 roles offered since 20 November suggested nobody while 28 people had "Audio". Sending an offer to several people one after
another kept each offer as it was when Offer was pressed. And an offer's row said "Going on WhatsApp." for ever where WhatsApp was
switched on in the app but not set up on the server.

## Decision

1. **Warehouse is a role, between head of department and staff crew.** It changes kit on jobs, stock and the warehouse (pick lists,
   scanning out and back, labels, counts, faults), and is otherwise staff crew: its own leave, offers and tasks, photos, the purchase
   list. It does not change crew, bookings, jobs or settings.
2. **It reads what staff crew read.** No rates, no money, nobody's link, email, notes or documents but its own; phones as crew see them.
3. **It is held to its own work as staff crew are** (ADR 0073): it ticks the steps and tasks given to it, and doesn't order the Board or
   give work out. Scanning kit out and back moves a job's steps by itself, as it always has.
4. **Home starts on the Warehouse view**, with Me beside it.
5. **Nobody's role changes by itself.** Whoever ADR 0051 made a head stays one until a director picks Warehouse for them on their page.
6. **Where too few people have a role as a skill to fill it, Offer also suggests those near it**: a skill that is part of the role's
   words ("Audio" for "Audio tech") or holds them, or the department the role is asked for in, as theirs or as a skill. They come under
   their own heading with why, never a grade, after a line saying nobody has the role itself, and are picked like anyone else.
7. **Each message in "Send to N people" looks at its offer as it stands.** One that has been filled, taken back or answered since says
   so in place of the message, with the way to the next.
8. **A WhatsApp that can't go is said not to have gone.** With WhatsApp on in the app and not set up on the server, a queued message is
   marked not sent once its offer's wait for Undo is over, with why, so the row falls back to ringing the person. It isn't sent later.

## Consequences

- The office can give the warehouse its own sign-in without opening crew bookings or rates.
- Refusals that list who can do a thing now name warehouse staff where they can.
- A director has to choose Warehouse for each person; until then nothing is different.
- Messages already queued on a server without WhatsApp set up are marked not sent the first time it looks, a minute after it starts.
- "Say once which skills fill a role", the fuller answer to finding 30, is not built: the near-match needs nothing kept and covers the
  case the audit found. If the office wants to name them by hand, the place for it is the role's page under Crew › Roles.
