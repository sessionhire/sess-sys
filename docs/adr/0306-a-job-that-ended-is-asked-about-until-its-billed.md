# ADR 0306: A job that ended is asked about until somebody says it was billed

- **Status:** accepted
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026, choosing the first eight findings of the audit of 22 December 2026 to build.
  This is finding 3.
- **Amends:** [ADR 0042](0042-quotes-prices-and-a-money-view.md) (what's owed, and what a margin counts),
  [ADR 0081](0081-starting-a-quote-and-following-it-up.md) (what To follow up lists),
  [ADR 0097](0097-claudes-to-do-list.md) (what Claude is shown each morning) and
  [ADR 0305](0305-combining-moves-everything-and-says-what.md) (what's said of a job's billing when jobs are made one).

## Context

The app asked for an invoice only where the client's yes was written down. A job that went ahead on a quote nobody recorded an
answer to, on a draft that never went, or with no quote at all, ended without a word: Home listed it under Just finished and
said nothing about money, and Money didn't list it at all. Those are the jobs most easily never charged for, as nothing else
is waiting on them either.

From 1 January 2027 the app is the only system for the jobs quoted in it. Until then it runs beside the system it takes over
from, which is where those jobs are billed (Colly, 23 December 2026), so a list that asked about them would ask for what is
already done.

## Decision

**It went ahead, it's over, and nothing says it was billed.** A confirmed job whose last day has passed is due, whatever became
of its quote: accepted, sent with no answer recorded, never sent, or none. Its row says which, as that's what's left to do. An
errand or a meeting is due only if somebody quoted it. A job called off isn't, and nor is one whose quote was turned down,
which Money already asks for as a job to mark lost.

**Only jobs quoted from 1 January 2027.** That's by the day the version that stands went to the client, or was started where
none has gone. A job with no quote goes by the day it was put in the app, which is kept from now on (`projects.made_on`). One
from before that was kept, or brought in from a calendar, has no such day and isn't asked about. So the list starts empty, and
each job on it is one to look at.

**Three ways off the list.** Its quote is marked invoiced, as before. Or it's answered in one press: **Billed elsewhere**, or
**Nothing to charge** (`billing.said`, kept with who said it and when). Either is taken back in one press too, in the list or,
for as long as the job is there, on its Quote tab.

**An answered row keeps its place.** The list is answered from the top down. If a row went with its answer, the next job would
come up under the same thumb, and the next press would be about a job nobody had read. So it stays until the screen is left,
with what was said and Undo where its buttons were, and the count in the heading falls at once. A second press within 400 ms of
the first isn't taken, as it would land on Undo.

**What's said changes what Money counts.** With nothing to charge, the quote is set aside, as a cancelled job's is: not quoted,
owed or in a margin. Billed elsewhere, it still counts in the months and the margins, but not in what's owed, as the app would
never hear that it was paid. The same goes for a quote accepted before 1 January 2027. A line under Accepted, unpaid says how
many are left out, and why.

**One rule, read everywhere.** `billingOf` (`shared/src/billing.ts`) says where a job's billing stands. Money's list, Home's
count of it, Just finished, the job's Invoice row, its Next once every task is ticked, and Claude's list each morning all read
it, so none of them can say something different of the same job. It takes the place of To invoice and its own first month. The
count is beside the money on Home and Money too, as a director's Home folds the housekeeping away.

**Only for whoever is sent money.** A device that isn't sent quotes would find every job had none, so the rule isn't asked
there: a head of department, or crew, is never told a job wasn't billed.

**Two jobs made one** keep what was said only where the same was said of both. Otherwise the one job is asked about, as nobody
has answered for all of it.

## Not done

- **Nobody is sent a reminder.** It's a count and a list, with no bell and no email, and it's in no colour of alarm: a job that
  ended last night isn't late.
- **The app still doesn't make the invoice.** The accounts package does, and the office marks it here.
- **A deposit or a part invoice isn't followed.** A quote has the one invoice it had.
- **Several can't be answered at once.** Each is one press, and each is worth reading.

## Consequences

- A job quoted in the app from 1 January is billed, or somebody has said why not, and who.
- To invoice, and the row that said a job's invoice wasn't needed as it ended before November 2026, are gone: this covers both.
- What Claude is shown each morning says why each is on the list, and leaves out what the office has answered.
