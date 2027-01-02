# ADR 0369: The load is set against the vans a day at a time

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 22).
- **Amends:** [ADR 0251](0251-load-weight.md) (step 2: the vans booked on the load's day, or every van booked when the load
  names no day, their payloads added).
- **Builds on:** [ADR 0047](0047-vans-and-drivers.md) (vehicles on jobs) and [ADR 0179](0179-vans-out-on-the-road.md) (a van's
  days away).

## Context

A job's Load weight card set the load against the vans booked on the day the most kit is out. When all the kit is out
together the load names no day, and then every van booked on the job was counted, whatever its days, with the payloads
added. A delivered hire is booked just that way by default: one van for the day it goes out, another for the day it comes
back. 1,800 kg with a 1,000 kg van each way read "carry 2,000 kg between them: 200 kg to spare", when each trip is one van
800 kg over.

The other half: on a job with phases the day the most kit is out is often a show day, with the vans booked for the load in
and the load out. No van is booked on the show day, so the card gave the weight and said nothing about vans at all.

## Decision

1. **A van carries only what rides on a day it is booked.** The load is set against the vans a day at a time, and vans
   booked on different days are never added together. Vans booked on the same day still share the load, as before.
2. **Which kit rides which day is taken from the days**, as nothing else says it. A line of kit goes out with the vans
   booked on the last day on or before its first day, and comes back with those booked on the first day on or after its
   last. Where no van is booked that early or that late, it rides with the nearest one booked during its days. A line with
   no days rides every run.
3. **Each run is said on its own**, in day order, where a job has more than one: "Over by 800 kg on Mon 11 Jan: Sprinter 1
   carries 1,000 kg." Days with the same vans and the same kit are said once. A job with one run that carries the figure
   the card leads with reads as it always did, with no day.
4. **What travels is said when it isn't the card's figure**: "Over by 300 kg on Mon 11 Jan, when 2,300 kg travels: Big Van
   carries 2,000 kg." The card's figure stays the most that is out at once; kit that is never out together can still ride
   together when the vans booked mean it must.
5. **The rule is said under the runs** when there is more than one or a run isn't the card's figure: "Kit goes out with the
   vans booked on or just before its first day, and comes back with those booked on or just after its last."
6. **The pick list reads the run that most wants looking at**: over by the most, then a van with no payload, then the least
   to spare, with its day where the job has more than one run.

## Consequences

- A job with a van each way now reads over where it is over. Some jobs that read "to spare" will read "over" the day this
  goes live, and that is the point.
- The rule can read over when the office means two days of runs to share one load in (vans booked on the 10th and the 11th
  for kit that starts on the 11th: all of it is put on the 11th). It errs toward saying so. Booking both vans for both days
  says what is meant.
- It never reads under: every line of kit is on a run each way whenever any van is booked.
- A van booked on a day nothing rides by this rule has nothing said of it.
- Nothing is stored and no schema changes; the figure is worked out on each device, as before.
