# ADR 0305: Combining two people, or two jobs, moves everything they had, and says so first

- **Status:** accepted; amended by [ADR 0306](0306-a-job-that-ended-is-asked-about-until-its-billed.md) (what's said of a job's
  billing is kept only where it's said of every one) and [ADR 0308](0308-the-privacy-page-says-what-is-switched-on.md) (lists of
  people inside a setting change with them)
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026, choosing the first eight findings of the audit of 22 December 2026 to build.
  This is findings 5 and 6.
- **Amends:** [ADR 0053](0053-tidying-what-came-in.md) (several jobs made one) and
  [ADR 0055](0055-combining-people-brought-in-twice.md) (people brought in twice): what each moves, and what each says before
  it's pressed. Who and what may be combined stands as it was, with one thing said sooner: two jobs that each have a quote
  are refused before the question, not after it.

## Context

Each of the two moved what its list named, and the lists were written in October. Tasks, counts under way, debriefs, hours on
site, load-out checks and what a job used up came later, and went on neither.

For two people that stopped it. The person going is deleted at the end, and the database won't delete someone a task or a
debrief still names, so the change was turned down with "The server couldn't apply this change, so it was dropped", which
said nothing of why.

For two jobs it was worse, because it worked. Deleting a job takes its debriefs, its load-out check and what it used up along
with it, and leaves its tasks and its email threads with no job. None of that was said.

## Decision

**Everything moves, and a new place can't be forgotten.** `server/src/crew/merge.ts` and `server/src/projects/merge.ts` each
list every column in the database that says a person or a job: moved as it is, moved in a way of its own, or left, with why.
A test reads the columns from the database and fails for one in no list. Another puts a row in every one of them for whoever
is going, combines them, and looks through every table, and through every record devices are left with, for the one that
went.

**What there's one of is made one.** Two load-out checks are one check of both vans, with the pieces and what was short of
each added up. Two debriefs of one job by one person are one, with what each said. Where both people were on one call, their
hours on site for a day are one line, the kept one's, with what it lacks filled in. A statement of damage keeps the job's own
choice about VAT and the last time either was sent. A task the app works out is known by the job or person it's about, so
who has it and when they mean to do it move to the one kept; one dismissed for a job that went is asked again, as the one job
may still need it.

**A day stays where it was, and a call on the days it was for.** The one job is at one venue, so the days of a job that was
at another say so themselves. A call for the whole of a job is for all of its days: on the one job that would be the other
departments' days as well, with an invite for each. So a call for the whole of its job, whose days are all in one phase of
it, goes onto that phase.

**Moving isn't news.** A task that becomes yours because two records of you are one wasn't given to you, so neither the bell
nor the phone says it was.

**The question says what will happen to these two.** For jobs it counts what each brings, in the words its tabs use ("1 day, 1
crew call, 2 items of kit and 1 task"), so a job ticked by mistake shows by what's on it. Then, only where it's so, what the
one job can't keep from each: another client; a booked job joining one that isn't, or the other way about, with what that
asks of its crew; kit held for more days; a delivery or collection of its own; notes too long to keep whole. For people it
says what moves, which details are kept, and whether their notes will be cut. The words are in `shared/src/combining.ts` and
`shared/src/merge-people.ts`, apart from the screens, and tested as sentences.

**It says who hears of it.** With crew invites on, an invite's title is its job's name, so making jobs one emails whoever
holds an invite an updated one. And an invite is to an address, so when two people are one, those at the address no longer
used are cancelled and sent afresh to the one kept, which reads as being let go: the question says so, and who to tell. The
app writes nothing to Google at the press; the calendar's next look puts it right, as after any other change.

**All of the question is on the screen, and so is the answer.** A question (`Confirm`) opens with the whole of it in view. The
browser, left to itself, put the button with the focus in the middle of a phone's screen, and the first lines of a longer
one above it. What was done is said in the place of what went (`Said`), in view and with the focus. For jobs it had never been
seen: the line was drawn in the group of jobs, and the group goes with them.

## Not done

- **No way back in one press.** Each day can be moved to a new job by hand, and the question says so.
- **A job's history stays under its own name.** What was done on the job that went is in Admin › History, not under History
  of this job on the one kept.
- **A call for the whole of its job, over several of its phases, stays for the whole of the one job,** and takes its venue.
  There's no one phase to put it on.
- **Nothing is put right from before.** The live app was looked through, reading only, and holds nothing left loose by the
  ones already done.

## Consequences

- Someone with a task, a debrief or hours on site can be combined like anyone else.
- Making jobs one loses nothing but the job's own row: its name, and what the question says can't be kept.
- A table made later that says a person or a job goes in one of the lists before the tests pass.
