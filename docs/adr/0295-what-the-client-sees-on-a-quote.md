# ADR 0295: What the client sees on a quote

- **Status:** accepted; the client's link shows a line's sum in words under its name at "lines" and at "prices", and a package's kit in rows of its own, so decision 4 holds there too, by [ADR 0385](0385-a-link-page-says-what-the-app-says-and-a-tap-lands-where-it-was-pressed.md)
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026, on the Client side of a draft: "can we have toggles to set what gets
  shown to the client on their quote email before we send the quote? Particularly the unit cost, and if we just want
  to show the group total with no individual line items. Set the defaults to unit costs off, and line items off."
- **Builds on:** the Client side of a draft ([ADR 0262](0262-the-quote-page-follows-the-side.md), ADR 0263), the PDF
  and printed page ([ADR 0139](0139-a-quote-that-looks-like-the-company.md)), the client's link (ADR 0121), group
  subtotals (Colly, 18 November 2026).

## Context

Every quote showed the client every line, its quantity, days, price each, VAT and amount. Some clients should only see
what each department comes to, and some the lines without the day rate behind them.

## Decision

1. **One choice a version, three ways**, stored as `clientShows` on the quote (`client_shows` in the database):
   `totals` (each group's total alone), `lines` (the lines without their price each), `prices` (everything, as
   before). Drawn as two switches under "What the client sees" on the draft's Client side: **Line items**, and
   **Price each**, which is greyed while the line items are off. Switches take effect at once (the design system's
   switch), through their own command, `quote.shows`, so the draft's save and its merge (ADR 0113) are untouched.
2. **Defaults off and off.** A job's first quote starts as `totals`. A new version starts as the version before.
   Drafts open when this shipped were set to `totals`; a version already sent has none and reads as `prices`, as it
   went, so a PDF downloaded again of an old quote is unchanged.
3. **Only a draft can change it.** A version sent stays as it went; the server refuses the change.
4. **The same everywhere the client looks:** the Client side, the PDF the email carries and the one downloaded,
   the printed page, and the client's link. The email's own summary panel had no lines, so it is unchanged. The office's
   view of a sent version keeps every line, with a line saying what the client was shown.
5. **Group totals only:** a row a group, its name and what it comes to after any discount on its own lines (the
   group's subtotal, as before). Words-only lines and the lines in a package go with their group. The quote's own
   discount, the VAT at each rate and the total stay under it as before, so the sum still reads.
6. **Lines without their price each:** the Price column goes; how many, days, VAT, any line's discount and the
   amount stay. On a phone the line under the name says "10 × 2 days" in place of "10 × €15.00 a day × 2 days".
7. The closing line under the lines says what the numbers are for each way.

## Left out

- A per-client default (some clients always group-only): the version before carries it on, which covers most of it.
- Choosing per group.
