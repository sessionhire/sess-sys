# ADR 0309: Claude looks one product up from its own page

- **Status:** accepted
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026: "Can you add the interface to an individual product page where I can ask Claude
  to search for updated details and to fill in any gaps? On a per product basis."
- **Builds on:** [ADR 0230](0230-claude-fills-in-to-finish.md) (the look-up on To finish) and
  [ADR 0219](0219-several-things-in-one-photo.md) (the fill-in that only fills what's empty).
- **Amends:** ADR 0230: the suggestion on a product's page is this one now, not its own "Fill these in".

## Context

Claude could look up only products on Stock › To finish, which are the ones the office added lately. Most of the stock list came
from Current RMS or was typed in, and lacks weights, power and values just the same. And the look-up only ever filled what was
empty, so a figure that was wrong or out of date stayed.

## Decision

1. **"Look it up with Claude" on every product's page**, beside Change details, except a rack, which is built here and has no
   maker. It opens under the actions, so the details can still be changed by hand while Claude looks.
2. **Something can be typed to help**: which version it is, a link, or a question about it, which Claude answers in what it says
   it found. It can be left empty.
3. **What's missing and what differs, side by side.** Beside the weight, most it draws, rack size and value of ADR 0230, Claude
   looks for its category (one of ours where one fits), what crew call it and its manual. Each is a line with what Claude found
   and what the list has now. A price within 5% of ours isn't offered.
4. **Nothing is saved until it's ticked and saved.** A gap comes ticked when Claude is sure. A change to something already there
   never does, nor do other names or the manual, which has "Open it to check".
5. **Whoever runs the stock may save a change** (`model.update`, one change in the history). Anyone else who adds products is
   offered only the gaps (`model.fill`), and has the button only while there are some.
6. **`POST /api/stock/product/look-up`**, three searches at most, turned down unless Claude is set up, on and within the month's
   limit, and counted with To finish's look-ups.

## Considered

- **Saving what fills a gap by itself.** One press fewer, but a figure for the wrong model would then be in a load's weight or a
  power plan without anyone having read it.
- **PAT and examination intervals, set-up notes and LED panel facts.** They are ours to decide or need the kit in hand, so
  Claude doesn't suggest them.

## Consequences

- 0 W is now an answer Claude's look-up can give, here and on To finish: a passive speaker's power used to stay missing.
- The history said every fill-in was "from a photo, on Add products", though it can be typed or looked up. It says what was
  filled in, and no longer where from.
- Whether a rack-mount product is marked as one is still a person's to say, so its rack size is only looked for once it is.
