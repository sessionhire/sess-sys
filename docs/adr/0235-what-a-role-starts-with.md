# ADR 0235: What a role starts with, set once on Crew › Roles

- **Status:** accepted
- **Date:** 1 December 2026
- **Asked for by:** Colly, 1 December 2026: "For the roles work that was completed recently, can we have a section in the
  crew tab where we can set specifics for each role when quoted such as default day rate." Colly chose, the same day, that
  each role holds its price to the client, the day rate its crew are paid, the grade it needs, its department and its
  certificates.
- **Builds on:** the price list's crew roles ([ADR 0042](0042-quotes-prices-and-a-money-view.md)), departments from the role
  ([ADR 0046](0046-heads-of-department-and-who-reads-rates.md)), certificates a call needs
  ([ADR 0028](0028-certificates-running-late-and-the-list.md)) and the grade a role needs
  ([ADR 0234](0234-grades-on-skills-in-place-of-a-level.md)).

## Context

Add a role on a job asks, every time, for the role's day rate, department, grade and certificates, and the office types the
same answers for the same role on every job. The only thing a role held was its price for a day to the client, on Money ›
Price list, a page the people who staff jobs seldom open. So the same role went out at different rates and with different
needs depending on who added it.

## Decision

1. **A role holds what a call and a quote for it start with**, beside its price to the client and in the same record
   (`rolePrice`): the day rate its crew are asked for at (`payCents`), the lowest grade that suits it (`gradeNeeded`), its
   department, and the certificates its crew need. Each is left out until set. A role can have these and no price, and a
   record goes only when nothing at all is set. A role with only a price is stored and sent as it always was.
2. **They are set on Crew › Roles** (`#crew/roles`, under Also here, for those who set prices). The list has every role
   priced or ever asked for, each with what is set in a line; a role opens its own page, where all five are in one form
   with one Save. A role not listed is set up from a field under the list. The price list's Crew card stays, and points here.
3. **Add a role starts from them.** Once the role is typed, its day rate, grade, department and certificates are filled in,
   and each can be changed there for that call. What the office has already typed or picked on the form is never
   overwritten. With nothing set for a role, the form is as it was.
4. **A quote costs a crew line at the role's day rate** until its call has a rate or someone is booked, so the margin on a
   draft is not blank for want of a booking. The price to the client is as before.
5. **Defaults, never rules.** Nothing already added, offered or quoted changes when a role's defaults do, and the server
   checks none of them against a call: they are what a form starts with.
6. **Who.** Setting them takes the ability to set prices (`role.defaults`, as `price.role`). Those who add roles but do not
   read prices are not sent the record, and their form is as it was.

## Consequences

- One more thing on Crew's list of pages, and a second place to set a role's price; both write the same record.
- A role's defaults are by its name as typed, case and spacing aside, as its price is: "LX op" and "Lighting operator" are
  two roles until the office uses one name. The role field's suggestions make that likely, not certain.
- Clearing a default (an empty rate, Any, no department, no certificates) goes back to what the form did before.
