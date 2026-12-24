# ADR 0323: Corrections to a venue from the other apps

- **Status:** proposed
- **Date:** 24 December 2026
- **Asked for by:** Colly, offered saving venue corrections back from the other apps: "Can do all the other ones too."
- **Builds on:** [ADR 0314](0314-venues-for-the-other-apps.md) (the feed of venues' 3D plans), whose point 3, that it only reads, this
  replaces.

## Context

A plan is mostly put right while it's being used: a drawing in the wrong units, or walls that came in as lines, are noticed in Pixel Map
Maker or Throw Calc with a rig standing in it. Getting that back here meant saving a file there and replacing the plan on the venue's
page, so mostly it wouldn't be done, and the next person would put it right again.

## Decision

1. **A link may be let save corrections**, chosen when it's made. It's off unless it's ticked, and every link made before this still only
   reads.
2. **Only a plan's settings**: its size, which way up it is, its middle, and what each layer is drawn as and how tall. The server puts them
   into the file it has. The drawing, the plan's name and anything else sent are ignored, so a link can't put a file here.
3. **Never over someone else's.** The app says which copy it opened. If the plan has changed since, nothing is saved and it says to open it
   again.
4. **The history says it**, with the link's name, as nobody signed in. Whose hands the link is in isn't known.
5. **Only Pixel Map Maker and Throw Calc save.** Light and Crewbox place a venue round a rig, and don't change it.

## Consequences

- Someone with such a link can make every plan the wrong size. They can't lose a drawing, and turning the link off stops them. The settings
  a correction replaced aren't kept.
- A plan already in a show pack, or open in another app, stays as it was until it's opened again.
