# ADR 0236: A role's price and pay, by grade

- **Status:** accepted
- **Date:** 2 December 2026
- **Asked for by:** Colly, 2 December 2026: "on the rates for the different roles can you check that each level of a role
  can have a different cost to client and a different pay, I updated one there and it updated for all."
- **Builds on:** what a role starts with ([ADR 0235](0235-what-a-role-starts-with.md)) and grades on skills
  ([ADR 0234](0234-grades-on-skills-in-place-of-a-level.md)).

## Context

A role held one price to the client and one day rate to crew. Its page also had the Grade needed choice (Any, Junior, Mid,
Senior, Lead) straight under the two figures, which read as a switch between grades: Colly picked a grade, changed the
figures and found them changed for every grade. A Lead and a Junior of the same role are not charged or paid the same, so
the model was short as well as the page misleading.

## Decision

1. **Each grade of a role can hold its own price and its own day rate**, in the role's record as `byGrade`
   (`{ 5: { dayCents, payCents } }`, grades 2 Junior to 5 Lead). A grade holds only what differs: a grade with neither is
   left out, and a figure left empty takes the role's own. The role's own price and day rate stay as they were, as "Any
   grade".
2. **The role's page shows them as rows**: Any grade, then Junior, Mid, Senior and Lead, each with the price to the client
   and the day rate to crew side by side. An empty grade shows the role's own figure greyed as what it takes. The Grade
   needed choice sits under the rows, apart from them.
3. **The grade a call needs picks the figures.** Add a role starts its day rate at the rate for the grade picked, and moves
   with the grade until a rate is typed. A quote prices a crew line at the price for the grade its call needs, and costs it
   at that grade's day rate until someone is booked. "Senior or above" is priced and paid as Senior.
4. **Saved with the rest**, by the same change (`role.defaults`, `grades`): each grade named takes what is given, null
   clearing it, so one grade changes without the others. The history says which grade changed.

## Consequences

- Nothing already added to a job or already quoted changes.
- A person booked at their own rate keeps it, whatever their grade.
- The grade is the call's, not the person's: a Lead offered a call that needs Mid is offered it at the Mid rate unless the
  office changes the rate on the call. Pricing by the person's own grade would mean a quote's cost moved with who accepted.
