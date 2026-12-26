# ADR 0328: A quote's LED screen, opened in Pixel Map Maker

- **Status:** accepted
- **Date:** 26 December 2026
- **Asked for by:** Colly, 26 December 2026, who chose "Quote's screen in Pixel Map Maker" from what the other apps could
  bring here: "a button that saves a quote's LED screen as a file Pixel Map Maker opens".
- **Builds on:** [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the screen kept on its quote line) and
  [ADR 0212](0212-a-wiring-plan-for-the-crew-who-cable-an-led-screen.md) (which quote a job's screens are read from).

## Context

The quote already knows a screen's panel, how many across and down, its pixels, its processor and its frame rate. Whoever
makes the test pattern or the content typed all of it again into Pixel Map Maker, where a panel or a column out is a wrong map.

## Decision

1. **A file, not a link.** It is Pixel Map Maker's own project file, made on the device from the quote, so it works with no
   signal and in both phone apps (`keepFile`), and nothing about a job is sent to another site.
2. **Two places.** Under a screen's line on a draft, for that line alone; on the Show pack tab beside Print the wiring plan,
   for every screen on the quote the wiring plan is drawn from, side by side in the quote's order.
3. **It carries what the quote knows and guesses nothing.** Panels, pixels, size, weight, most power, processor, colour depth,
   frame rate, backup, and whether they hang or stand. A panel's depth and brightness aren't in the stock list, so they're
   empty. A processor that app has no figures for goes as its plain gigabit one. No price, client or venue is in the file.
4. **A panel with no size or pixels isn't mapped.** The button says so and where to add them. With several screens, the ones
   it can map are saved and the ones left out are named.

## Consequences

- The file follows a format kept in another repository (`Project` and `loadProject` there). That app fills in nothing a
  screen leaves out, so a new field it can't do without has to be added in `shared/src/pixel-map.ts`; a test lists today's.
- It is a copy. A quote changed afterwards needs saving again.
- The screens are placed side by side in pixels, not as they'll stand on the stage: that is set in Pixel Map Maker.
