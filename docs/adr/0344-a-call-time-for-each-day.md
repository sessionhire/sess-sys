# ADR 0344: A call time for each day

- **Status:** accepted
- **Date:** 30 December 2026
- **Asked for by:** Colly, 30 December 2026: "Build all this", of the plan to show today's job on the Lock Screen. This is its first step: call
  times that can be trusted, on a day by day basis.
- **Builds on:** [ADR 0002](0002-crew-booking-links.md) (crew calls), [ADR 0250](0250-rest-guard-on-crew-offers.md) (hours between days) and
  [ADR 0286](0286-the-shared-to-do-list.md) (the to-do list).

## Context

A role had one call time for all of its days. A build that starts at 07:30 and a show day that starts at 14:00 needed two roles, or a line in
the notes that the invite, the call sheet and the rest check couldn't read. And few roles had one at all, with nothing to say so before the
day. A phone that says "Call 07:30" on its Lock Screen has to be right, so the time has to be right for the day it's for.

## Decision

1. **A role keeps its one call time, and any day that starts at another says its own** (`callTimes` on the call, `crew_calls.call_times`,
   by day). Most roles start at one time every day and are filled in as they were. Only the days that differ are kept, so a change
   to the usual time still reaches every other day.
2. **One place works out a day's time** (`callTimeOn`, `shared/src/call-times.ts`), and everything that says when someone is wanted asks
   it: the offer and its messages, the invite for each day, the calendar feed, their page, the call sheet, the Crewbox pack, the rest check,
   the van's arrival and hours on site.
3. **Several times are said beside their days**: "call 07:30 on Fri 2 Oct, 14:00 on Sat 3 Oct". Someone on one of those days is told
   only that day's.
4. **It moves with the job.** When a phase moves with its crew, the second day's later start stays on the second day. A day the role no
   longer has takes its time with it.
5. **Only those it touches are told.** The WhatsApp for a moved call time goes to people asked or booked for a day whose start changed.
6. **The office is asked for a missing one the day before.** Where someone is booked today or tomorrow on a role with no call time, the to-do
   list has "Set the call time for Harbour Lights", one line a job, wanted today, gone once it's set. It can be given to someone or
   dismissed like any other. It isn't a notice on a main view.

## Left out

- A finish time for each day. It's the office's own rough guide, and one is enough for the rest check.
- A time taken from the job's notes or guessed from the last job at the venue: a wrong call time is worse than none.
