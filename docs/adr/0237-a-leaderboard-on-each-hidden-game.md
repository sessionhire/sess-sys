# ADR 0237: A leaderboard on each hidden game, shown when a round ends

- **Status:** accepted
- **Date:** 2 December 2026
- **Asked for by:** Colly, 2 December 2026: "Can you also add a leaderboard for the mini games also, but just shown on
  completion on the game."
- **Builds on:** the hidden games ([ADR 0232](0232-hidden-games.md)) and the Crew leaderboard
  ([ADR 0227](0227-a-leaderboard-for-everyone-who-signs-in.md)).
- **Changes:** ADR 0232's point 5, "kept on the device, and nowhere else": one number a game for each account now goes
  to the server.
- **Since changed by:** [ADR 0341](0341-freelancers-on-the-games-boards.md): freelancers playing from their own page are on the board too.

## Context

A game's best score was kept on the phone it was set on, so nobody could see anyone else's, and a person's own best
did not follow them to another phone. A board anywhere else in the app (on Crew's Leaderboard, on Trophies) would say
the games exist and which ones, which is the one thing nothing in the app says.

## Decision

1. **The board is on the card a round ends with, and nowhere else.** Under the score, the rank and the buttons:
   "Leaderboard", the five best scores at that game, each account's best once, with a medal on the first three, and
   your own row after them when you are not among them. Seeing it takes finding the game and playing a round, so it
   gives no hiding place away. It comes after Play again and Leave the game, and the card is laid from the top of the
   screen, so the buttons do not move when the board arrives.
2. **The server keeps one number for each account and game: the best** (`game_scores`), with when it was set. Not
   each round, not how often or when anyone plays.
3. **Sending a round's score is what asks for the board** (`POST /api/games/score`), so there is no way to read a
   board without a game open. What the phone sends is its own best at the game, this round included, so a best set
   earlier, or with no signal, goes up the next time a round ends with some.
4. **Who is on it follows the Crew leaderboard.** Accounts only; not a disabled account or someone archived on Crew;
   not anyone who left the board on You (they see everyone else, are told why they are not on it, and their best is
   kept for when they come back); and no board at all while a director has the leaderboard off in Admin › Company.
   Names are short, as there ("Aoife B.").
5. **A freelancer playing from their own link page sees no board.** They have no account there, so there is nobody
   to put on it and no way for them to leave it. A freelancer who signs in to the app is on it like anyone.
6. **With no signal the game still ends as it did**, with one line in the board's place saying the score is kept on
   the phone and goes up next time.
7. **The score is the phone's word for it.** The games run on the phone, so the server cannot check a round. It
   takes whole numbers up to 100,000, which no round reaches. A board among colleagues, for fun, is not worth more
   than that.
8. **Erased with the account**, and listed in Download everything.

## Consequences

- Scores from before this exist only on the phones they were set on; each goes up the first time that person ends a
  round of that game.
- Trophies' shelf of found games still shows the phone's own best, and which games are found is still kept only on
  the phone.
- The What's changed entry says there is a board and not where any game is.
