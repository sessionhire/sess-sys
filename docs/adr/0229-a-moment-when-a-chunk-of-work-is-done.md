# ADR 0229: A moment when a chunk of work is done

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "add some joy and delight into accomplishing some of the mundane and repetitive
  tasks". The third step of the trophies, after the trophies ([ADR 0225](0225-achievements-for-the-everyday-work.md))
  and the leaderboard ([ADR 0227](0227-a-leaderboard-for-everyone-who-signs-in.md)); Colly said go on 30 November.
- **Builds on:** the gig sparks of 23 November 2026 (1.214.0, `sparks()` in `shared/src/celebrate.ts`).

## Context

Trophies mark totals over weeks. The work itself comes in chunks that end: a pick list all out, the kit all back, a
bay counted, the last product finished. Nothing marked the end of one beyond a line of text.

## Decision

1. **Sparks at the end of a chunk**, the same ones a settled gig has, from the words that say it's done:
   - the whole pick list out ("All 14 out: ready to load."): the big burst;
   - a department's part out, or everything back from a job: a small one;
   - a stock count finished (a place or a case): a small one over its count's page;
   - Stock › To finish emptied by the last Finished: the big one.
2. **Only as it happens, on that screen.** A list already done when it's opened has none; a list that stops being done and
   is done again has another. A change synced in from someone else's phone that completes it counts: the team's moment.
3. **Nothing with less motion**, as with every celebration: the words already say it's done. A canvas that takes no
   presses, gone once the last spark fades, never takes the focus or says anything to a screen reader.
4. **Milestones are the trophies**: the counts' tiers (ADR 0225) already mark the totals, so this step adds no others.

## Consequences

- Finishing the last pick can also unlock a trophy: the sparks and the unlock's confetti then show together, which reads as
  one bigger moment.
- Part of the design system departure logged with ADR 0225's: celebration of routine work.
