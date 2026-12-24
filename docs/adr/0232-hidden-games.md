# ADR 0232: Hidden games

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "Is there any way to build a simple game into the app in a hidden place? A
  place accessible to all users but somewhere hard to find by accident." Colly played eleven as demos, asked for them
  "scattered around in random places, but all in areas visible to all users", and said go on the map below.
- **Builds on:** trophies ([ADR 0225](0225-achievements-for-the-everyday-work.md)), the search palette (ADR 0147), parts
  fetched on first use (`web/src/lazyPart.tsx`).

## Context

The app is used in vans, at load-ins and in the gaps between. Colly wanted something to find: small games about the
work itself, there for everyone, and never in the way of anyone who isn't looking.

## Decision

1. **Eleven small games, all our own**, about the job: Van pack, Patch it, Cable wrap, Load-out rush, Focus, Ring out,
   Higher or lower, Truss span, Follow spot, Back it in and Hold the mix. Each is a round of a minute or two, played
   with one finger or a few keys, drawn on the design system's canvas (dark in both themes).
2. **Each is behind something that already has a job**, on a screen every signed-in person has. The screens carry a
   mark (`data-egg-taps`, `data-egg-hold`) and nothing else; `web/src/games/secrets.ts` listens:

   | Game | Where | How |
   | --- | --- | --- |
   | Focus | the theme button in the top bar | pressed five times |
   | Ring out | the bell in the top bar | held |
   | Patch it | search | the word "patch" |
   | Truss span | search | the word "truss" |
   | Van pack | Stock › Vehicles, the list's heading | pressed five times |
   | Back it in | the same heading | held |
   | Higher or lower | a product's page, its size and weight | pressed five times |
   | Cable wrap | a cable's page, its length | held |
   | Load-out rush | Stock, a department's chip | held |
   | Follow spot | You, your own name | pressed five times |
   | Follow spot | a freelancer's own page (the link in their messages), their name in "Hi Niamh" | pressed five times |
   | Hold the mix | the trophy score (You, Trophies), the star on the leaderboard | pressed five times |

   Five presses are within two and a half seconds; a hold is a second and a half. The press that opens a game doesn't
   also do the control's job: the fifth press is swallowed (so the theme ends as it began), and so is a hold's release.
3. **Any game's whole name in search opens it too.** That is the keyboard's way in, and the way to send someone a
   game: its address (`#play/<game>`) works as a link.
4. **Nothing says they're there.** No notice, no menu entry, no hint on any screen, and the What's changed entry
   doesn't say where. Trophies shows nothing until one is found; then "Hidden games, 3 of 11" with the ones found,
   to play again, and their best scores.
5. **Kept on the device, and nowhere else.** Which are found and the best scores are in the browser's own storage
   (`sh.games.found`, `sh.games.best`). Nothing is sent to the server, nothing is counted towards trophies or the
   leaderboard, and nothing is recorded about who plays or when. (Changed by
   [ADR 0237](0237-a-leaderboard-on-each-hidden-game.md): each account's best at each game is now kept on the
   server, for the board a round ends with.)
6. **Higher or lower weighs the real stock list**, when it has enough products with weights far enough apart to ask
   about; until then, rough examples, and it says so.
7. **Not in anyone's download until found.** The games are a part fetched the first time one is opened and kept on
   the phone from then on, as the map and the 3D rack are. Opened first with no signal, a line says so.
8. **While a game is open it has the screen and the keys**; Back, Escape and the phone's own back leave it, to where
   it was opened from. Put away mid-round, it pauses. Sound can be turned off. With less motion asked for, the
   games still move (they are the motion) but nothing shakes or flashes.

Five more games, and where they are, came on 23 December 2026: [ADR 0313](0313-five-more-hidden-games.md). A freelancer's own page hides all sixteen since
24 December 2026: [ADR 0316](0316-every-hidden-game-on-a-freelancers-page.md).

## Gone over, 23 December 2026

Colly asked for a check of all eleven for faults, and better graphics and play. What that settled:

- **Points and speeds stay as they were**, since the boards hold bests set at them. The exception is the time won back in
  Patch it and Truss span: it runs down after the first rounds, as a quick pair of hands could go on for ever.
- **A round stands for a moment as it ended before its card comes**, and the card's buttons hear nothing for its first
  0.4 seconds: a press meant for the game was starting the next round, or leaving, before the score was read.
- **A pause lets go of everything held** and is counted back in. It comes with the Pause button or P, and by itself when
  the app or the window is left. On a phone the bar has room for one button, so Pause is there during a round and Sound
  before and after it; Sound is on the pause's card too.
- **The sound's choice is kept** on the device (`sh.games.quiet`), for every game.
- **Every game fits a phone on its side**, and keeps clear of the home bar.
- **Every game but Van pack plays from the keyboard.**
- The drawing is still only the design system's colours, shaded from one another; nothing decorative moves with less
  motion asked for.

## Consequences

- A freelancer who signs in to the app has every one of them. Their own page, opened from a link in a message, has
  one (Colly, 30 November: "Add one to the freelancers too?"): the page's script, named in its policy by its hash,
  sends five presses on their name to the app at `#play/spot`, and the app plays a game's address without a
  sign-in. That is the one address it draws signed out: the game reads nothing of the office's (Higher or lower
  falls back to its examples), and every other address still asks for the sign-in. Back returns to their page.
- A departure from the design system's line on points and levels (`behavioural.md`, "Where the line is"), of a piece
  with the one logged for trophies: these score, and name a rank after a round. They are play beside the work, never
  a score on the work, and nothing of them is shared.
- A hidden control is the opposite of the visibility heuristic by intent. The cost is kept off the work: no control's
  first four presses or short press change, and nothing depends on finding one.
- The games' own drawing code is checked by its tests in a browser rather than by the type checker.
