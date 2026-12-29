# ADR 0341: Freelancers are on the hidden games' leaderboards

- **Status:** accepted
- **Date:** 29 December 2026
- **Asked for by:** Colly, 29 December 2026: "When the games are over I only see my score and not others on the
  leaderboard?", and "Yes please" to putting freelancers on the same boards, by name, with a way out.
- **Builds on:** [ADR 0237](0237-a-leaderboard-on-each-hidden-game.md), [ADR 0316](0316-every-hidden-game-on-a-freelancers-page.md),
  [ADR 0320](0320-the-first-to-play-a-hidden-game.md) and [ADR 0339](0339-a-table-to-race-at.md).
- **Changes:** ADR 0237's point 5, by which a freelancer playing from their own page saw no board and was on none.

## Context

Every game is on every freelancer's page, and they are most of who plays. None of their scores left their phone, so the
boards had one name on them.

## Decision

1. **One board a game, staff and freelancers together**, by first name and initial, as the tables already show them.
2. **A freelancer is who their own page is** (`POST /f/<token>/score`), kept in a table of its own
   (`person_game_scores`) as they have no account. If someone is signed in to the app on that device, it is their score.
   Someone with both is on the board once, with their best.
3. **They leave the boards, and come back, where they see one**: under the board. Nothing on their page says the games are
   there, so it is not on their page. Whoever has an account too leaves with both, and coming back from either is coming back.
4. **A game opened by a link someone passed on** asks the page this browser has opened before, or the one it is signed in
   to. A browser that has opened neither can't say who is playing: the card says so, and how to put it right. Nobody types
   a name in, so nobody is on a board as somebody else.
5. **The best already on the phone goes up** with the next round of that game to end, as staff's did.
6. **Combined with someone, erased, downloaded:** the best of the two and off if either had left; deleted; in their file.

## Consequences

- The score is still the phone's word for it, and now from more phones. It is a board for fun.
- Someone signed out who plays from another person's page plays as that person.
