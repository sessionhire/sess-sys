# ADR 0241: What a role without money is told, and three smaller locks

- **Status:** accepted
- **Date:** 3 December 2026
- **Asked for by:** Colly, 3 December 2026, who read the [full audit](../progress.md) of that day and said to build its
  five steps in order. This is the security part of step 5: findings S1, S2, S3, S5 and S6, all rated low.
- **Builds on:** money kept from a role without it ([ADR 0042](0042-quotes-prices-and-a-money-view.md)), what each
  role reads ([ADR 0046](0046-departments-on-calls-and-what-each-role-reads.md), [ADR 0062](0062-what-crew-and-freelancers-read-of-other-people.md)), office
  notes ([ADR 0151](0151-notes-for-the-crew-and-office-notes.md)), freelancers' links made safer
  ([ADR 0114](0114-freelancer-links-remember-phones.md)) and Admin › Status ([ADR 0093](0093-system-status.md)).

## Context

The audit found nothing a stranger could use, and five places where the app told or allowed a little more than its
own rules mean it to.

- Staff crew are sent no quote, price or invoice, yet the history and their notifications said "Marked the quote for
  Harbour Lights invoiced, as INV-204". No amount, but the office's business. On the test copy 12 of a crew
  member's 83 notifications were about quotes.
- A freelancer's link, in the wrong hands and with checking on, could ask for a code by email every minute: 1,440
  emails a day to that freelancer, and five guesses at each.
- Were `PUBLIC_URL` ever lost, the address in a lost-link email would be taken from the request that asked for it,
  which the sender writes.
- A crew phone was sent when each client pays.
- Roles come on when someone on Crew is a staff director. Until then everyone who signs in can do everything, which
  is right while setting up and could not be seen anywhere once the app was in use.

## Decision

1. **Money's changes are not told to a role without money.** One rule in `shared/src/roles.ts` names them: every
   command that needs `money`, and the server's own changes whose name starts `quote.`, `quoting.`, `price.`,
   `package.` or `cost.` (a quote emailed, accepted online, deleted, put back). The history (the whole list, one
   record's, one job's) and the notifications leave them out for staff crew, freelancers and heads, as the feed already
   leaves out the records. "Accepted online, confirm the job" goes only to someone who can open the quote. A test
   fails if a new money command is not covered.
2. **A link's codes are capped by the day, and wrong codes lock it.** Six codes to one link in any 24 hours, where
   a new phone needs one. Fifteen wrong codes in that time, three codes' worth, lock the link until the day has passed:
   not even the right code opens it, and the page offers only the office's number. A lost link is emailed to one
   person four times a day at most. All of it is counted under the link, so a new link from the office starts clean,
   and the phone a freelancer already uses is never affected.
3. **With sign-in on, the server will not start without its own address.** `PUBLIC_URL` must be set and be a web
   address. A lost variable then fails the deploy, which Railway does not switch to, and never reaches an email.
4. **When a client pays is the office's.** Staff crew and freelancers are sent a client's name, address, notes and
   contacts, and not their payment terms; the client's page says nothing where it would have to guess. Heads still
   read them, as they read clients' documents by Colly's choice of 29 October.
5. **Admin › Status says whether roles are on**, how many directors there are, and what to do when there are none.

## What stays as it was, and why

- **Clients' contacts** still reach crew: they ring the client's person on site.
- **Colleagues' phone numbers** still reach staff crew, by [ADR 0062](0062-what-crew-and-freelancers-read-of-other-people.md).
- **Replacement values** still reach everyone who sees stock. A value is not a price we charge, it tells whoever is
  carrying a desk what it is worth, and it is printed for clients. Holding it back is a choice for Colly, asked once.

## Consequences

- A crew phone that already held clients' terms reads its copy again, once, and lets them go.
- An old history entry about a quote is still there for the office and directors, and gone from a crew member's
  list from the next time it loads.
- A developer running sign-in on their own machine sets `PUBLIC_URL=http://localhost:3030`.
