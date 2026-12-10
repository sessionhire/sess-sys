# ADR 0266: The grade and day rate each person is offered a role at

- **Status:** accepted
- **Date:** 9 December 2026
- **Asked for by:** Colly, 9 December 2026, on a show day's "4 × Audio tech" with Adam Fleet picked and not yet offered:
  "In this situation can you set which level of the role and the rate for that role here for each person?" Chosen on the
  card: per person, before offering.
- **Builds on:** grades on skills ([ADR 0234](0234-grades-on-skills-in-place-of-a-level.md)), a role's price and pay by
  grade ([ADR 0236](0236-a-roles-price-and-pay-by-grade.md)) and own day rates ([ADR 0167](0167-crew-on-their-own-day-rate.md)).

## Context

A crew call held one grade it needs and one day rate for everyone on it. Offering made each offer at that rate, or at the
person's own rate where it was higher. Four audio techs on one show are not all the same grade and are not all paid the
same, but the office had no way to say so per person: the only way to pay one of them differently was a counter from them.

## Decision

1. **Each person picked on the Offer form gets a Grade and a Day rate**, under what's known of them and above Offer. Nothing
   is sent until Offer, as before.
2. **The grade starts at theirs in the role** (their grade on the skill of the same name), or else the grade the call
   needs. Not set is a choice.
3. **The day rate starts at what they'd be paid anyway**: the role's day rate for that grade on Crew › Roles where the
   grade differs from the call's and the role has one, at the travel or warehouse share on those days (ADR 0174), or else
   the call's rate; their own rate where it's higher (ADR 0167). Changing the grade moves it until a rate is typed. A rate
   typed here stands, even below their own rate: the office agreed it. Empty is a rate to agree.
4. **The offer keeps both**: `offer.send` takes `grade` and `dayRateCents`, left out by a version that doesn't ask, and the
   offer is made at that rate. Only those who read rates set one (ADR 0046), and only for freelancers: staff are paid
   through payroll. The offer's `grade` goes with people's grades, so crew are never sent it, their own included.
5. **The row says it**: an offered person's row on the call shows the grade they're on and the rate when it isn't the
   call's ("at €300").
6. **The line reads the offer back** (10 December 2026, Colly: "note the rate that will be mailed to the crew"): beside
   the two fields, what the person is offered as it stands, "€300 a day" and what that comes to over the call's days. It
   is there for staff too, as "No rate", so a line with no rate box doesn't read as one that's missing; an empty box
   reads "Rate to agree". The calendar invite never names a rate (it points at their page, which does), and where an
   invite goes the form says so. On a desk from 1200px the line is one row: who, grade, day rate, the figure, Take off.

Changing a grade or rate on an offer already made is not part of this; a counter still does that.

## Consequences

- An offer's rate can be below the call's, where the office set it so. The quote's margin reads offers' rates already.
- The "Not offered yet" line names those picked by their whole names, as the Offer button does: the name someone goes by
  read as a second person there.
