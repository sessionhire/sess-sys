# ADR 0218: Expected journeys, beside what visits did

- **Status:** accepted
- **Date:** 29 November 2026
- **Asked for by:** Colly, 29 November 2026, as step 3 of the use analytics: "a source of data we can use for
  investigation where the expected user path through the app is different to what is observed", with "Go" once
  steps 1 and 2 were live.
- **Builds on:** [ADR 0215](0215-a-record-of-the-screens-people-open.md) (the record of screens),
  [ADR 0216](0216-admin-use-who-which-screens-and-where-next.md) (Admin › Use), the map of user flows of
  13 November 2026 ([user-flows-2026-11-13.md](../user-flows-2026-11-13.md)).

## Context

Steps 1 and 2 say which screens are opened and what comes before and after each. That answers "where do people go
from here?" but not "did they do what the screen is for?". Most of what the app expects of a person is not a
screen at all: adding a role, offering it, saving a quote happen on a screen already open. Those are commands, and
the history has kept every one, with the device that sent it, since the first day.

The expected paths were already written down: the flows map of 13 November walks every route through a job.

## Decision

**The expected journeys are a list in the code** (`shared/src/journeys.ts`), each a piece of work done in one
sitting, as ordered steps. A step is a screen opened (its shape, with `*` for "and all below") or a thing done (a
command's name). Nine to begin with, each naming who does it and where it is on the flows map: start a job, put
kit on a job, make a quote and send it, record the client's answer, ask crew for a job, scan a job's kit out or
back, count stock, add a product, ask for time off. A journey's first step is always a screen, so "started" means
someone went to do it.

**Actions are not recorded again.** They are read from the history (`mutations`) and placed among the screens: an
action goes to the visit of the last screen its device opened before it, if that was within the half hour a visit
lasts (`visitsOf`). Only commands that were applied count. An action is timed by the device's own clock unless
that is after it arrived or more than a week before. A scan out and a scan back are told apart
(`move.record:out`, `move.record:in`); nothing else of what a command carried is read.

**A visit is walked along a journey** (`walkJourney`): from the first time its first step happens, each later
step counts once the one before it has. For each journey over the stretch of days Admin › Use is set to:

- how many visits **started** it and how many **reached each step**, the last being finished;
- where the visits that didn't finish **stopped**, and the screen each opened next, or that it left the app;
- screens **opened on the way** that the journey doesn't have;
- the time from start to finish for the visit in the middle of those that finished.

These are counts of visits. Nobody is named in them, and the address that gives them carries no names.

**Admin › Use gets a Journeys section**, after Who used it: each journey with how many started and finished and a
bar for the share; picking one opens it step by step below, in the same list-and-detail way as Screens opened and
Before and after. One neutral series, as the rest of the page.

**Download every path** gives the source itself as a spreadsheet file: every staff visit in the stretch, a row
for each screen opened and each thing done (every applied command, not only the journeys'), in order, with when,
the visit, who, their role, phone or desk and the version. This is the part for investigation: when a journey
reads oddly, the rows say what those visits did. It is the directors', as the record is, and names staff as
Who used it does.

## What it can't say, by design

- **Why.** It shows a stop and what was opened next; the reason is a conversation with the person.
- **Work that spans days or people.** A job from enquiry to invoice is not a visit. The job's own stages and
  tasks say where each job is; a journey here is one sitting.
- **Intent from a shared screen.** Opening a job's Crew tab to read it counts as starting "Ask crew for a job".
  So a first step always loses the most, and the number to watch is a step's share against the same step last
  month, or a stop with an odd "next". Going out and coming back are one journey for this reason: the pick list
  is one screen for both.
- **Freelancers and clients.** Their pages are counted with nobody to them (ADR 0215), so they have no visits.
- **Anything before 29 November 2026**, when screens began to be recorded.

## Consequences

- A route that changes in the app is changed in `JOURNEYS`; `shared/test/journeys.test.ts` holds the shape of the
  list and how a visit is walked. A new journey is a few lines there and needs nothing on the server.
- The journeys are read on asking, from at most 90 days of screens and the history's commands for the same days.
  At this company's size that is thousands of rows; if it grows slow, the first thing to do is an index on
  `mutations (received_at)`.
- The download holds names against screens and actions. It is not kept anywhere by the app; once downloaded it
  is a file like any other export and is the director's to look after ([data-protection.md](../data-protection.md)).

## Alternatives

- **Record each action again in the use record.** Rejected: the history already has them, exactly, and a second
  copy is a second thing to erase and to keep true.
- **Journeys across visits, by job.** Would need which job a screen showed, which the record deliberately does
  not keep (ADR 0215).
- **Journeys drawn in Admin.** Not yet: nine in the code are enough to learn what is worth asking, and each is a
  few lines to add.
