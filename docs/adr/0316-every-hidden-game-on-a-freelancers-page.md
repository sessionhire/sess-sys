# ADR 0316: Every hidden game on a freelancer's page

- **Status:** accepted
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026: "Can you also make hidden links available to the 16 games from the freelancer side
  of things also?"
- **Builds on:** the hidden games ([ADR 0232](0232-hidden-games.md), [ADR 0313](0313-five-more-hidden-games.md)) and a
  freelancer's own page ([ADR 0002](0002-crew-booking-links.md)).
- **Since changed by:** [ADR 0320](0320-the-first-to-play-a-hidden-game.md): a round started from the page tells the server, for the first ever to play.

## Context

A freelancer's page hid two of the sixteen. The other fourteen were behind screens of the app they never see.

## Decision

1. **All sixteen are on their own page**, each behind something every freelancer's page has whatever they're booked on, so
   nobody has to be on a job to find one. The rules are ADR 0232's: five presses in two and a half seconds, or a hold of a second
   and a half, on something with a job of its own, which it still does.

   | Game | Where | How |
   | --- | --- | --- |
   | Follow spot | their name | pressed five times |
   | Get to the gig | "This page is just for you." | pressed five times |
   | Focus | the company's mark | pressed five times |
   | Ring out | Offers waiting on you | pressed five times |
   | Load-out rush | Your bookings | pressed five times |
   | Back it in | Your bookings | held |
   | Patch it | Your calendar feed | pressed five times |
   | Night drive | Days you can't work (Leave, for staff) | pressed five times |
   | Higher or lower | Let us see when you're busy | pressed five times |
   | Fly the rig | Your documents | pressed five times |
   | Cable run | Help with kit | pressed five times |
   | Cable wrap | Help with kit | held |
   | Truss span | Broken or missing kit | pressed five times |
   | Forklift | Kit not on the stock list | pressed five times |
   | Van pack | Kit not on the stock list | held |
   | Hold the mix | Your details | pressed five times |

2. **Marked as the app marks its own**, with an attribute on the thing and one small script on the page, which finds them. The
   script is still the only one for this, let in by its hash.
3. **A part that folds is left as it was**: four presses open and shut it twice, and the fifth is the game's.

## Consequences

- They play without a sign-in, so a freelancer's rounds go on no leaderboard, as before.
- On the demo copy, seen as a freelancer, a game opens rather than the chooser.
