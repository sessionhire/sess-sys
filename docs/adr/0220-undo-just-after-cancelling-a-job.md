# ADR 0220: Undo just after cancelling a job

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026, answering what was left open by ADR 0205: "Can merge that in - and put in
  the undo".
- **Builds on:** [ADR 0205](0205-cancelling-a-job-says-what-it-does.md) (Cancel this job says what it does before the
  press), [ADR 0162](0162-undo-just-after-offer.md) (nothing goes for half a minute after Offer, with Undo),
  [ADR 0149](0149-the-office-is-told-what-the-app-sent.md) (the panel after a press says what the app sent) and
  [ADR 0164](0164-ask-for-the-same-crew-again.md) (a job taken up again offers its crew calls back).
- **Changes:** ADR 0205's one problem rated serious, "what's sent goes at once and can't be recalled", for Cancel this
  job on a job's own page.

## Context

Cancel this job says, before the press, everything the press does (ADR 0205), and one press then does it. What the
form couldn't change is that the press reached people outside the office at once: Google emailed each person on the
job a cancellation for each of their days within seconds, and WhatsApp told them it was off. A slip (the wrong job open
on a phone, Lost pressed for Cancelled) could then only be put right by taking the job up again and asking everyone
again, after they'd been told it was off.

Offer had the same problem and the same answer (ADR 0162): the design system's rule is that undo beats asking, and a
press that reaches people is made undoable by holding what it sends for long enough to see the slip.

## Decision

1. **Nothing goes to the crew for 30 seconds after the press.** Cancel the job or Mark lost on a job with anyone on its
   calls stops the job at once, as before: its status, its office note, its calls and offers cancelled, its kit and
   vehicles free. What it sends waits until 30 seconds after the server took it (`STOP_WAIT_SECONDS`), and 5 more
   (`OFFER_WAIT_GRACE_SECONDS`), measured by the database's clock: the calendar leaves the job's days and everyone's
   invites to them as they are, so Google sends no cancellation, and the WhatsApps saying it's off stay queued. As the
   wait ends the server wakes the calendar and WhatsApp, as it does for Offer, and at start-up for a wait a restart cut
   across.
2. **What it changed is kept till then.** The job's status and office notes before the press, its open calls, and each
   offer the press ended with its status and the days still asked, in `job_stops`, one row a job.
3. **The panel after the press says when, and offers Undo.** "The cancellations go in 27 seconds.", "The cancellation
   and WhatsApp go in 12 seconds." or, when the app sends nothing by itself, "It can be undone for 8 seconds.", counting
   down from the press, in the same line and with the same Undo as after Offer. The line goes when the wait is over, or
   when the job is going again.
4. **Undo puts it all back, as if never pressed.** The job's status and office notes as they were, its calls open, and
   every offer as it stood, the WhatsApps that waited deleted. The panel says so: "Harbour Lights isn't cancelled after
   all. Aoife Brennan and Tommo Daly were sent nothing, and their offers are as they were." With messages to crew on it
   adds "If you sent anyone a message yourself, tell them it's still on." History says "Took back stopping the job
   Harbour Lights before its crew heard: confirmed again".
5. **After the wait, it's Change details.** The server refuses Undo once what the press sends has gone ("What the press
   sends has already gone to the crew, so it can't be undone. Take the job up again under Change details instead."). A
   second press, or one from another device, finds it done and does nothing.
6. **A job with nobody on it doesn't wait.** Nothing goes to anyone, and Change details takes it up again with nothing
   to put right, so there's no panel and no Undo, as before.

The device says, with Undo, what the job was as the press was made, so it can show the job back at once with no signal;
the server puts back what it kept itself.

## What this sends

Nothing new. A job's cancellations and WhatsApps go up to 35 seconds later than before, and a stop undone sends nothing
at all.

## Considered

- **Holding the press on the phone for half a minute before sending it.** Rejected: closing the app or losing signal
  would leave the job not stopped, with nobody told that it wasn't.
- **Stopping the job only once the wait is over.** Rejected: for half a minute the job would read as going ahead, with
  its kit held, after the office had said it wasn't, and a change made by the server alone has nobody's name in History.
- **A toast with Undo.** Rejected as for Offer (ADR 0162): the panel after the press is already where it's said.
- **The other doors** (Change details › Status, the client's answer, quotes to follow up). They keep going at once, as
  Offer's Undo is only after Offer; they ask ADR 0149's question first instead.

## Consequences

- Stops made before this, and from anywhere but Cancel this job, never wait.
- A job taken up again under Change details during the wait keeps its calls cancelled, as before (ADR 0164); what the
  stop sends then goes as the wait ends.
- Download everything has a table more, `job_stops`.
