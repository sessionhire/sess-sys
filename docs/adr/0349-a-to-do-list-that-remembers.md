# ADR 0349: A to-do list that remembers a "no" and asks only for what a job had

- **Status:** accepted
- **Date:** 31 December 2026
- **Asked for by:** Colly, 30 December 2026: "work through all the audit findings", of the audit of 22 December 2026. These are its findings 15 to 19.
- **Builds on:** ADR 0287 (Claude's follow-ups and questions on the shared to-do list), ADR 0292 (dismissing a task), ADR 0109 (a job's
  tasks after its dates) and ADR 0298 (the check back is finished by a person).

## Context

Five things made the to-do list harder to trust than it should be:

- A follow-up Claude wrote and the office dismissed was taken away with the rest the next morning, so nothing remembered the "no", and
  the same thing came back, often in other words.
- A question for a client was wanted the day it was read and given to nobody, so every question was late by the next morning with no
  name on it.
- A job that never had crew went on asking for its crew to be booked after it was over, and a job no kit went out on asked for its de-prep.
- A job whose kit was all checked back still read "8 of 8 out" on its page.
- A phone opening To do for the first time drew an empty list and a line reading "46 new tasks · Show".

## Decision

1. **A dismissed follow-up stays dismissed.** The morning list no longer takes dismissed follow-ups away, so they can be brought back for
   the 30 days the To do screen offers, and go after that. For seven days after one is dismissed, and two days after one is ticked, Claude
   is told what was dealt with and asked to leave it out in any wording; and whatever it writes, a new follow-up about the same job that
   opens the same part of it is held back. The hold ends early when the client writes about that job again: that is news.
2. **A question for a client is wanted two working days on**, weekends and Irish public holidays not counted, and is given from the start
   to whoever has the job's quote, when that is someone who can have a task. With nobody on the quote it is nobody's, as before.
3. **A job is asked only for what it had.** Once a job is under way or over with no roles on it, booking its crew is skipped with the reason
   "No crew were asked for on this job"; before its first day the task stays, since crew may still be wanted. Once a job is over with no kit
   that went out or may have, and no fault open, its de-prep is skipped with "No kit went out to de-prep". A job with kit on its pick
   list that nobody scanned is unchanged: that still wants a person's answer.
4. **The job's page says what came back.** Once nothing is still out the line reads "8 went out, all back" or "8 went out, 1 missing";
   part way, "3 of 8 still out".
5. **An empty To do list has nothing to hold back.** New rows wait behind "new tasks · Show" only so nothing slides in under a thumb. When
   none of the rows are yet shown, what arrives is the list.

## Consequences

- The same follow-up can come back after a week if the facts still show it. That is on purpose: a "no" to chasing a quote this week isn't
  a "no" for ever.
- A question raised late on a Friday is due on the Tuesday. Enquiries are still answered while they are warm, and nothing is red on the
  Monday for work nobody could have done.
- A job with no crew and no kit is through as soon as it is over, instead of a fortnight later.
