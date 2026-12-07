# ADR 0250: A rest guard on crew offers

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, who on 7 December picked the "rest guard on offers" from the gap analysis of 6 December
  (idea B2): a warning when an offer would give someone too many days in a row, or an early call after a late de-rig.
- **Builds on:** crew offers and their clash check ([ADR 0002](0002-crew-booking-links.md),
  [ADR 0010](0010-planner.md)) and the warning for someone busy in their own calendar
  ([ADR 0044](0044-freelancers-own-calendars-read-only.md)).

## Context

The Offer form says when someone is booked elsewhere or marked unavailable on a call's days, and nothing about the days
either side. A run of shows back to back, each crewed on its own page, can leave one person working ten days straight
without anyone having chosen that, and nobody sees it until they're tired on site.

Irish working-time law (the Organisation of Working Time Act 1997) gives an employee 11 hours' rest in a row in every 24
and a day off in every seven, or two in fourteen. Freelancers set their own hours, so the Act isn't a rule about them,
but the company's duty to keep a site safe covers everyone on it, and a tired rigger is the same hazard whoever pays
them. So the same measures are the right ones to go by.

A call holds its days and a call time, and no finish time, so the hours between one day's finish and the next day's
start can't be worked out yet. Days in a row can.

## Decision

1. **The form counts days in a row.** For each person, the days they're booked for (accepted or confirmed) on every call
   still going, with the days of the call being offered added. A run of more than six days in a row that the new days
   are part of is said (`tooManyDaysInARow`, `shared/src/rest.ts`).
2. **It's said twice, in the form's own places.** Beside the name in the list and among the people suggested, in a few
   words ("8 days in a row"), so it can be weighed before picking; and under the person once picked, in full: "With
   this, Aoife would work 8 days in a row, Mon 7 Dec to Mon 14 Dec, with no day off. The offer can still go."
3. **It warns and never stops.** No box to tick and nothing refused by the server: the office knows the days (a
   half-day prep, a travel day) and the person, and the week is the freelancer's to agree. It's drawn as the
   own-calendar warning is, which is the same kind of thing: something to know, not something wrong.
4. **Booked days only.** An offer not yet answered isn't counted: it may never be taken, and a warning that's often
   wrong is one people stop reading. Someone booked on all of the call's days already is a clash, which the form
   already says, so the rest line stays out of it.
5. **Six is fixed for now.** A setting is only worth adding if the office finds six wrong.

## Steps to come, each on Colly's go

- **Step 2: hours between days.** A call gets a finish time beside its call time; the form then says when an offer
  leaves less than 11 hours between one day's finish and the next day's call, on this job or across two.
- **Step 3: where else it's seen.** The planner's people view and a person's page say a run past six days, so it's seen
  before the Offer form is opened; and the limit in Admin, if six turns out wrong.

## Consequences

- The warning is the app's and stays inside it: nothing about it goes to the crew.
- A person booked through an offer made anyway over a clash is counted like any other booking.
- Days worked for someone else aren't known unless they share their own calendar, and busy days there aren't counted:
  they may not be work.
