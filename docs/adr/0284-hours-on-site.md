# ADR 0284: Hours on site

- **Status:** accepted
- **Date:** 12 December 2026
- **Asked for by:** Colly, gap A11 of the gap analysis of 6 December 2026 ("Then hours on site and consumables";
  "Continue on with the others straight away after").
- **Builds on:** crew offers and bookings ([ADR 0028](0028-certificates-a-call-needs-and-running-late.md) for the day's link), finish times and the
  rest guard ([ADR 0250](0250-rest-guard-on-crew-offers.md)), the debrief ([ADR 0257](0257-job-debrief.md)).

## Context

A booking says the days someone is on a job and the call time, and since ADR 0250 about when the day ends. What
really happened was not kept: when each person got to site and when they left. The office found out about a sixteen
hour day, or a late start, from a phone call or never. Competitors (Rentman, Flex, CrewBrain) clock crew in and out.

## Decision

1. **A day on site** (`site_times`, one row per booking and day, id `<offer>.<day>`): when they got there and when
   they left, each a clock time or not said yet, who said it and when. A leaving time at or before the arrival is the
   next morning. One command, `siteTime.set`, says both; saying them again changes them.
2. **Who says it.** The person on the day, of their own booking: staff in the app, a freelancer from their own link
   (`POST /f/<token>/hours/<offer>`, which checks the booking is theirs). The office, directors and heads (who change
   crew) fill in or put right anyone's. Only a confirmed booking, on one of its days, on the day or after it.
3. **Who reads it.** Whoever reads every job's crew reads all of it; anyone else their own (`readsSiteTimeOf`).
4. **On the job.** An "Hours on site" card: on the Crew tab for whoever runs jobs, and high on the job's page for
   anyone else booked on it. A day at a time, latest first (two days open, the rest under Earlier days). Each person's
   times and hours; a day over 12 hours is amber ("Long day"), a start after the call time is amber ("20 min late"), a
   finish after the planned one is said quietly ("1 h over"). The person's own row on the day has one filled button:
   "I'm here", then "Finished", the time being now (Default Effect: nothing to type).
5. **On a freelancer's link.** "On site today" lists their bookings today, each with the same two presses. A wrong
   time is put right by the office: the link page has no script and stays a press, not a form.
6. **Nothing contacts anyone**, and nothing is asked: hours are offered on the page where the person already is. Pay is
   not worked out from them (day rates stand; overtime is a question still open with Colly from the gap analysis).

## Consequences

- History says each change in words; the export carries the table; erasure clears who said it.
- Overtime, a timesheet's hours from these, and a warning when someone's hours run past the rest guard are left for
  when Colly says how overtime is paid.
