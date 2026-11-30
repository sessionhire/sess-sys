# ADR 0225: Achievements for the everyday work

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "add in a gamification element to add some joy and delight into accomplishing
  some of the mundane and repetitive tasks", with "a stats leaderboard for various things like number of gigs worked,
  number of items picked, stock taked and anything else", and then "a confetti that shows when you reach the
  achievements. Make it all like an achievement system in a video game console". Built in steps, checked with Colly after
  each; this is the first (counts, achievements, the unlock and the trophy list). The leaderboard is the second.
- **Builds on:** [ADR 0072](0072-picking-on-the-phone.md) (picking on the phone; a scan's Undo keeps both in the history), the history of who did what
  (every change kept with the account that made it) and the gig sparks of 23 November 2026 (1.214.0).

## Context

Picking, checking kit back in, counting stock, printing labels and finishing products are done hundreds of times, and
nothing in the app marks that someone has done a lot of them well. The design system holds the line the other way:
"never with points, streaks or confetti: the work is the reward", and "add points, streaks, levels or leaderboards" is on
the wrong side of its line (behavioural.md). Colly asked for exactly that, so this is a departure, sent back as a learning.

## Decision

1. **Ten counts, read, never kept.** Gigs worked (jobs a person was booked on, once the call's last day is over; two calls
   on one job are one gig), items picked and items checked back in (a scan's quantities, leaving out a scan and its Undo),
   items counted (numbered items scanned in a finished count, and what was typed for counted kit), labels printed (labels
   set aside), products finished, safety tests, faults reported, faults closed and job photos. All but gigs come from the
   history by account, applied changes only; gigs from the bookings by the person the account is. Nothing new is recorded
   about anyone. Counts only: never how fast, which in a warehouse is how things get dropped.
2. **Four tiers each**, bronze, silver, gold and platinum, each with its own name and target, worth 10, 25, 50 and 100
   points. Forty achievements in `shared/src/achievements.ts`, where a target or a name changes.
3. **An unlock pops up once.** `achievements_seen` keeps which a person has been shown, by account, so it pops up on one
   device, once. The app asks the server (`GET /api/achievements`) when it opens, when it comes back to the front and a
   moment after any of this person's own counted work has landed, never on a timer. Climbing two tiers at once is one
   moment: the higher one. A first look with several is one pop-up that names two and counts the rest.
4. **The pop-up** drops in at the top, away from the bar and the page's own pop-ups at the foot: the trophy, "Achievement
   unlocked" and its tier, its name, what it took and the points. It never takes the focus, is said once to a screen
   reader (a polite live region, not a status role: the app bar's sync word is the page's one status), stays six seconds unless the pointer or focus is on it, has a close button, and opens the
   trophy list when pressed. **Confetti** goes up behind it from both lower corners, in the brand's reds, the tier's metal
   and the page's ink, about two and a half seconds, on a canvas that takes no presses. With reduced motion there is no
   confetti, no drop and no sheen: the words say it.
5. **The trophies are the app's own drawing**: a six-sided plate in its tier's metal with the count's mark from the shared
   icons on it. The metals are local colours with a dark mark that holds 4.5:1 on each; the tier is always said in a word.
   Not reached yet, the plate is a dashed outline.
6. **You › Trophies** shows the score, how many of the forty and by tier, and the three nearest to being reached with how
   far. **#me/trophies** shows every count with its four tiers and how far to the next.
7. **Only the person's own**, in this step. A change counts only where it changed something, so a product marked
   finished twice, or a count sent again, is once. With no sign-in (a laptop copy, the tests) everything done with nobody
   named counts as "you" on You, and nothing pops up unless that copy asks for it (`sh.trophies.popUps` in its storage).
   Erasing an account deletes what it was shown.

## Consequences

- No new tracking: the privacy notice's "never to measure anyone's work" is about the record of screens (ADR 0215), and
  still holds; the counts are the history people can already read. Step 4 adds a line to the privacy page saying so.
- Work done before this version counts: a first look can unlock several at once, which is why it's one pop-up.
- Freelancers without an account have only gigs, which need a person: their own page shows them in a later step.
- A departure from the design system's Rewards line, logged in its learnings.
