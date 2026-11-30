# ADR 0227: A leaderboard for everyone who signs in

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "keep a stats leaderboard for various things like number of gigs worked,
  number of items picked, stock taked and anything else you can think of". Asked who should see it, Colly chose
  "Everyone who signs in", with a way for anyone to leave it from You. The second step of the trophies
  ([ADR 0225](0225-achievements-for-the-everyday-work.md)).

## Context

ADR 0225 counts ten kinds of everyday work for each person and shows only their own. A leaderboard puts those counts
side by side, which is the point and also the risk: in a warehouse a board can turn into a measure of who is slow, and
freelancers who did one gig this month shouldn't feel ranked. The design system's Rewards line puts leaderboards on the
wrong side ([behavioural.md](https://github.com/legofsalmon/design-system)); Colly asked for one, so this is a departure,
sent back as a learning.

## Decision

1. **Crew › Leaderboard** (`#crew/leaderboard`), under Also here, for everyone who signs in whatever their role. One card
   per count with its top five, and **your own row** under them, after a gap, when you are further down. All time adds
   the trophy score (ADR 0225's points) as the first card. Periods: this month, this year, all time, by the Irish
   calendar.
2. **Counts only**, as in ADR 0225: never how fast, never a rate, never a bottom of the list. Someone with nothing
   counted isn't on that card at all; a tie shares its place (1, 1, 3).
3. **Only accounts are on it**, people who can sign in and so can leave. A freelancer without an account has no way to
   leave, so isn't put on. A disabled account, or one whose person is archived, isn't on it.
4. **Names are short**: first name and the family name's initial ("Aoife B."), enough among the crew and no more.
5. **Anyone can leave**, kept with their account (`users.off_board`): the switch "Show me on the leaderboard" on You's
   Trophies card, or "Leave the board" at the foot of the board. Off it, they still see everyone else, and their own
   trophies are unchanged.
6. **A director can turn it off** for everyone (Admin › Company › Leaderboard, the `company` ability), kept in its own
   table `achievements_board`. Off, the page says so and the server gives no rows.
7. **Read when asked**: `GET /api/achievements/board?period=` reads everyone's counts in one pass over the history and the
   bookings; nothing is kept or synced to phones, so the board needs signal.

## Consequences

- With sign-in off (a laptop copy, the tests) nobody is on the board: only accounts are.
- The privacy page gets a line in step 4 saying what the board shows and how to leave it.
- Departure from the design system's Rewards line, logged in its learnings with ADR 0225's.
