# ADR 0250: A rest guard on crew offers

- **Status:** accepted; the hours between two days are the time that really passes, so the two nights the clocks change are right, by [ADR 0386](0386-done-once-tried-again-and-asleep-while-nothing-waits.md)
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

A call held its days and a call time, and no finish time, so the hours between one day's finish and the next day's
start couldn't be worked out at first. Days in a row could, so they came first (step 1), and the finish time second.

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

## Step 2: hours between days (7 December 2026, on Colly's "Merge and proceed with last steps")

6. **A call says about when its days end.** "Finish, about" sits under Call time where crew are added to a job and on a
   call's Change form: a time of day, de-rig included, or nothing when it isn't known (`finishTime` on the call,
   `crew_calls.finish_time`). A finish at or before the call time is the next morning (call 14:00, finish 02:00); with
   no call time, one before six is.
7. **It is the office's own note.** Nothing sent to crew says it: not the offer, the invite, WhatsApp, their page or the
   call sheet, and changing it tells nobody. A finish is a guess the crew shouldn't be held to or plan a lift home by.
   The call's line in the app says "finish about 23:00".
8. **The Offer form counts the hours.** Between a finish and the call on the day after, where one of the two is a day
   of the call being offered and both times are known. Under 11 hours is said as the days in a row are: in a few words
   in the list ("9 hours between days") and in full under the person picked: "With this, Cara would have 9 hours
   between a 23:00 finish on Late show, Mon 25 Jan, and the 08:00 call on Early get-in, Tue 26 Jan. The offer can still
   go." (`shortRest`).
9. **A call whose own days are too close says so on its form**, as the times are typed: "Each day ends about 23:00 and
   the next call is 08:00: 9 hours between, under the 11 hours' rest a day should leave." It saves all the same.
10. **A time not known says nothing.** No finish, or no call time the next day, and there is no warning: the guard
    never guesses a day's length.

## Step 3: where else it's seen (same day)

11. **The planner's people view says it on the day**, in amber under the work: "7th day in a row" from the seventh day
    of a run on, and "9 hours after a 23:00 finish" on a morning that comes too soon. Runs are counted past the days in
    view. It is not a clash or a check and isn't in the list to sort out or any count: those are for things that are
    wrong, and this is something to know.
12. **A person's page says it on Coming up** (Your bookings on their own): "Booked 8 days in a row, Mon 7 Dec to Mon 14
    Dec, with no day off." and each short night, the same one several times over said once ("…, 6 nights from Mon 8
    Feb"). Only for days still to come.
13. **Six days and eleven hours stay fixed.** No setting was added: one is only worth it if the office finds them wrong.

## Consequences

- The warning is the app's and stays inside it: nothing about it goes to the crew.
- A person booked through an offer made anyway over a clash is counted like any other booking.
- Days worked for someone else aren't known unless they share their own calendar, and busy days there aren't counted:
  they may not be work.
- Calls made before step 2 have no finish time, so the hours are only checked as the office fills them in.
- Travel isn't counted: a long drive home after a late de-rig shortens the rest further, and the app doesn't know it.
  Left open, as the road time the vans have (ADR 0179) is per vehicle, not per person.
