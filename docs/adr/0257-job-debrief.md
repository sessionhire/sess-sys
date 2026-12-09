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

## Step 2: what was learnt, where it's needed

Colly's go on 8 December ("Merge then go ahead with step 2").

6. **A venue's page has Learnt here**, a tab of its own beside its map and documents: every job at the venue (its own
   or a phase's) with something said of it, the latest first, each going to its job. What a reader isn't sent (another
   person's debrief, for staff crew) isn't there.
7. **Last time here on a quote.** While a job's quote is being made (none yet, or a draft), the Quote tab shows what
   was said after the latest three other jobs at any of its venues or for its client, saying which they share. A job
   for the same client at another venue leaves out what was said about that venue. No card when there's nothing.
8. Worked out on each device from the jobs and debriefs it already has (`debriefsAtVenue`, `lastTimeHere`); nothing
   new is stored.

## Step 3: the crew chief, on their own link

Colly's go on 8 December ("Merge them all", then on to step 3).

9. **Whoever ran the day answers too.** The contact on the day of any part of a gig or dry hire (the person the call
   sheet says crew ring) finds **How it went** on their own link's page from the job's last day until 30 days after,
   freelancer or staff, with the job's days and the way to it. Its page asks the same three questions, with **It all
   went to plan** for a first answer; once saved, the line says so and opens the answer to change. They change their
   own in place; anyone else's link isn't offered it and a post from one is turned away.
10. **The writer is the link's person.** A link has no sign-in, so the post names them; the server checks the job is
    theirs to answer now before running the same `debrief.save` the app does. The office reads it as theirs, by name,
    on the job, the venue's Learnt here and Last time here.
11. **Still nothing is sent.** The page offers it; no message, email or WhatsApp asks for it. Asking by message would
    sit behind its own switch, off until launch, and isn't built.

## Consequences

- Someone signed in who isn't on the Crew tab, and anyone with sign-in off, writes one with nobody's name on it.
