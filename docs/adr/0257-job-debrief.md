# ADR 0257: A job's debrief, the first step of venue memory

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, 8 December ("sub-hire next then venue memory"): idea B3 of the gap analysis of 6 December,
  venue memory and a three-question debrief after each job.
- **Builds on:** jobs and venues ([ADR 0007](0007-jobs.md)), roles and what each reads
  ([ADR 0034](0034-roles-and-what-each-can-change.md), [ADR 0062](0062-what-crew-and-freelancers-read-of-other-people.md)), a job's office notes
  ([ADR 0151](0151-notes-for-the-crew-and-office-notes.md)).

## Context

What a crew learns at a show (the lift that takes one case at a time, the wedges that never came off the truck, the
hazer that ran dry) lives in someone's head and is gone by the next job at that venue or for that client. A venue's
own notes hold what the office typed once. Nothing asked anyone afterwards, and nothing kept what they said.

Three steps were offered: the debrief itself (this one); then the venue's page and a new quote for that venue or
client showing "Last time here"; then the crew chief answering on their own link.

## Decision

1. **Three questions, each person their own.** A job's debrief asks what went wrong or nearly did, what went out and
   wasn't used, and what the next crew should know about the venue. Each member of staff who was there writes their
   own, once per job, and changes it after; the server takes the writer from who is signed in, whatever the device
   says, and turns down a change to someone else's. Blank answers say it all went to plan, and **It all went to
   plan** saves that in one press, so the easy answer is still an answer.
2. **When.** One can be written from a gig's or dry hire's first day while it's going ahead (not cancelled or lost;
   errands and meetings aren't shows). The job page asks for it under where the job is from its last day until 30
   days after, and shows those written for good.
3. **Who reads it.** The office, directors and heads of department read every debrief, as they read a job's office
   notes; staff crew read their own, as what went wrong can name people. The history says who said how a job went,
   never what. A new ability, **say how a job went** (`debrief`), is every member of staff's.
4. **Kept on its own.** `debriefs` (job, writer, the three answers, when saved), in a module of its own after jobs and
   people, one per person per job. Erasing someone leaves the job's debrief, reading "Erased person".
5. **Nothing contacts anyone.** No message asks for a debrief. Freelancers will answer on their own link in step 3;
   asking them by message would sit behind a switch that stays off until launch.

## Consequences

- Step 2 reads these: the venue's page gathers what's known about it, and a quote for that venue or client shows
  "Last time here".
- Someone signed in who isn't on the Crew tab, and anyone with sign-in off, writes one with nobody's name on it.
