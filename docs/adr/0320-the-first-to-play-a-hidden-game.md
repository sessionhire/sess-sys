# ADR 0320: The first to play a hidden game, noted in Admin

- **Status:** accepted
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026: "In the admin section can you keep a note of the first member of staff or
  freelancer to play one of the games too. Not counting office staff or directors or system admins."
- **Builds on:** the hidden games ([ADR 0232](0232-hidden-games.md)), their places on a freelancer's page
  ([ADR 0316](0316-every-hidden-game-on-a-freelancers-page.md)) and Admin › Use
  ([ADR 0216](0216-admin-use-who-which-screens-and-where-next.md)).
- **Changes:** ADR 0316's guest, who told the server nothing, now says that a round was started.

## Decision

1. **One note, for all the games together**: who, which game, when, and the role they had. It is not a first for each game.
2. **Freelancers, staff crew and heads of department count.** The office, directors and system admins do not, and nor does
   anyone while roles are off, when everybody acts as a director.
3. **Playing is starting a round**, not finding a game or opening it.
4. **From a freelancer's own page, they are who the page is.** The page leaves its address in the tab for the game to tell
   (`POST /f/<token>/played`). If someone is signed in to the app on that device, it is them who is playing, so the office
   looking at a freelancer's page is never taken for the freelancer.
5. **Only the first is written.** Every later play is let go, so this is no record of who plays or how much.
6. **On Admin › Use, for directors**, below the rest. It names the game and never where it is.
7. **An erased person was still first**: the note stays and reads "Erased person". It is in the download of what is held on
   them, and follows them when two people are combined.

## Consequences

- It starts empty. Plays before this version, from a freelancer's page, left no name anywhere to go back to.
- A round played with no signal is told when the next one starts with some, so someone else could be noted first meanwhile.
