# ADR 0307: A quote keeps the job it went for, and says when the job has moved

- **Status:** accepted
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026, choosing the first eight findings of the audit of 22 December 2026 to build.
  This is finding 4.
- **Amends:** [ADR 0080](0080-a-quote-that-saves-itself-and-keeps-up-with-the-job.md) (what "The job has changed" lists),
  [ADR 0081](0081-starting-a-quote-and-following-it-up.md) (what To follow up lists),
  [ADR 0084](0084-the-printed-quote.md) (what a version is printed for),
  [ADR 0121](0121-the-client-accepts-a-quote-online.md) (what the client's page shows) and
  [ADR 0173](0173-amending-a-quote-the-client-has.md) (when Amend quote is offered first).

## Context

A version's lines and prices stayed as they went to the client, but its days, its venue and its client were read from the job
each time the quote was drawn. So a quote sent for a two-day job showed five days once the job grew, at the two-day price, on
the client's page and in its PDF, with Accept the quote under it. Nothing told the office. The draft's "The job has changed"
left days out on purpose, as the days on a line are the office's to change, and once a version had gone nothing compared the
two at all.

## Decision

**A version keeps the job it's for.** The job's name, its phases' days, its venue, its client as the quote prints them, and how
a dry hire is handed over are kept with the version (`quotes.for_job`) as it goes: emailed, marked sent, or answered straight
from a draft. The client's page, the PDF, the email and the printed copy are all drawn from that, so they read the same a month
later as on the day. Only where it's emailed is read from the client as they are now, so an address put right after an email
bounced is the one used.

**The app says when the job has moved.** Other days, another venue, another client, or a dry hire that's now delivered instead
of collected, or somewhere else. Something filled in since isn't a move: a venue on a job that had none, or dates that come in at
as many days as were priced. Nor is a name put right, as the venue and the client are known by their records, nor a phase split
in two over the same days.

It's said wherever the office would otherwise act on the wrong quote:

- on the quote, above the version: what moved and from what, that the client's copy stays as it went and at what price, and
  whether they can still accept it;
- on Next, ahead of ringing the client, sending the same version again or confirming the job;
- first on To follow up, in place of waiting for an answer, and on Notifications with the quotes to follow up;
- on Home, as a count, and on To do, as a task to give to someone;
- in the bell, when a client says yes online to a quote whose job has moved.

**Two answers.** **Amend quote** makes the next version. **Leave as is** says the client knows and the price stands
(`quote.stands`): it's kept on the quote with who said it and when, and Undo. It's kept for the job as it was then, by a mark
worked out from what a client is quoted for, so the job moving again asks again, and moving back to what was quoted asks nothing.

**A draft says which of its lines are behind.** A draft keeps the job whose days its lines have. When the job gets others, the
lines that had them are listed under "The job has changed since this quote was built", with the kit and crew added or gone: "PA
and lights: 5 days on the job, 2 on the quote". **Update the quote** gives them the new days, each charged by its own rule. A
line follows the kit line or crew call it was built from, else the days the job works. One whose days were set by hand is the
office's, so it's left alone and counted beside the button. A new version copied from one that went starts with that version's
lines, so it says the same, and a draft with lines behind is asked about before it goes.

**One rule, read everywhere.** `jobMoves` and `linesBehind` (`shared/src/quoted-job.ts`) are the same on the server and on a
device, so the bell, the page and the lists can't say something different of the same quote.

## Considered

- **Changing the prices with the days.** Five days aren't always charged as five times one, and a price the client has is the
  office's word. So it's asked, never done.
- **Closing the client's link when the job moves.** The office often moves a job in the app before anyone has spoken, and a page
  that shuts on a client who was about to say yes loses the work. Their yes is to what the page says, days and all, and the
  office is told at once that the job isn't that any more.
- **A note where the job's days are changed.** Whoever moves a job is often not whoever quoted it, and the lists reach the one
  who did. It would also be one more thing to read in the form used most.

## Not done

- **A version that went before this** reads the job as it is, as it always did. What it went for wasn't kept, and a guess would
  be said as a fact.
- **With no signal**, a version marked sent and a move made after it, both still waiting on one device, are read as one, so it
  says nothing until they've synced.

## Consequences

- What a client was offered can be read back later, whatever became of the job.
- Download everything has the job each version went for in the quotes file, and who left one as it was.
- A job moved from the planner, a calendar or an import is said the same way as one moved on its page, as it's the records that
  are compared and not the press.
