# ADR 0313: Five more hidden games

- **Status:** accepted
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026: "Is there any other games you could think of? Perhaps a platformer or a 3d
  game?", then, of the five offered: "Build them all! And add in more hidden links to them too".
- **Builds on:** the hidden games ([ADR 0232](0232-hidden-games.md)) and the board each round ends with
  ([ADR 0237](0237-a-leaderboard-on-each-hidden-game.md)).

## Decision

1. **Five more, sixteen in all.** They run on the same canvas, colours, pause, sound, ranks and board as the others, in the
   same part fetched the first time a game is opened, with nothing added to the download for the three dimensions: each
   game works out its own view.

   | Game | What it is |
   | --- | --- |
   | Get to the gig | a platformer, from the loading dock to the stage of a pub, a theatre, an arena and a festival |
   | Night drive | the van home in the dark, from the driver's seat, with the load in the mirror |
   | Forklift | cases onto a rack in a warehouse seen from above |
   | Fly the rig | a truss on two to four chain motors, seen from the floor |
   | Cable run | one cable through every light on a floor, with only so many metres |

2. **Each has two hiding places**, so there is more than one chance of coming across it, and its whole name in search as
   every game has. The rules are ADR 0232's: behind something with a job of its own, which it still does.

   | Game | Where | How |
   | --- | --- | --- |
   | Get to the gig | the company's mark, top left of every screen | held |
   | Get to the gig | a job's page, the word "Venue" | pressed five times |
   | Get to the gig | a freelancer's own page, the line under their name | pressed five times |
   | Night drive | You, "Dark or light" | held |
   | Night drive | a venue's page, "On the map" | pressed five times |
   | Forklift | a place's page, "Here" | pressed five times |
   | Forklift | an item's page, the word "Where" | held |
   | Fly the rig | Stock › Testing, "Inspections due" | pressed five times |
   | Fly the rig | search | the word "motor" |
   | Cable run | You, the line with the app's version | pressed five times |
   | Cable run | a cable's page, its length (held, it is Cable wrap) | pressed five times |

3. **A venue in Get to the gig is the same place for everyone.** It is made from its number, not by chance, so it can be
   learnt, and two people's scores were set on the same run.
4. **A floor in Cable run can always be done with the cable given.** The way through its lights is found first and the set
   put round it (`cableFloor` in `shared/src/games.ts`, tested there).

## Consequences

- Someone who had found all eleven has five to find: Trophies says 11 of 16.
- Get to the gig was played by a script that looks ahead, through twelve venues in a row, to know every one can be
  finished. The others were played by scripts too, to set their ranks.
