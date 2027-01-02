# ADR 0383: At a desk the sidebar fits the screen, paper gets every row, and a button is as wide as its words

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about a desk).
- **Builds on:** [ADR 0240](0240-a-desk-layout.md) (an area's pages in the sidebar, fields at a form's width),
  [ADR 0050](0050-long-lists-drawn-in-a-window.md) (a long list drawn only where it can be seen),
  [ADR 0239](0239-three-levels-of-button-and-more.md) (one filled button for the one next thing),
  [ADR 0084](0084-the-printed-quote.md) (the printed quote) and
  [ADR 0189](0189-coming-back-to-the-view-you-left.md) (the way back up from an area's quieter pages).

## Context

The audit's small findings about a desk were each about room: too little of it where it was needed, or far too much
given to one thing.

- **The sidebar was taller than most laptops.** With Stock open its pages are listed under it, nineteen of them for
  a director. At 1280 by 720 the sidebar was 1,018px tall. Crew started at 902px and Menu under that, both below the
  foot of the screen, and nothing said the sidebar moved.
- **Printing a list from the browser gave blank pages.** A long list draws only the rows near the screen and holds
  the place of the rest with space (ADR 0050). On paper that space printed: Jobs opened in full came out as 10 pages,
  2 with rows and 8 blank; Earnings as 14 with 2 of rows. The catalogue opened in full printed 53 of its 209
  products, cut off at the foot of the column it scrolls in on a desk; not opened in full it printed its first 20
  with nothing to say there were more. A week's heading that follows the scroll on the screen printed over the rows
  where the screen had been scrolled to.
- **A phone number was cut.** In Admin › Company › Office details at 1280px the country took 183px and the number
  112px, which showed nine digits of ten.
- **Text ran the width of the screen.** An entry in What's changed, a hint under a form and the line under a title
  ran 150 to 200 characters to a line at 1,440px.
- **Buttons as bars.** New job was headed "New job" and then "New" straight under it, and its Add a phase was
  1,134px wide. A person's Change details ended in a Save 561px wide with Cancel adrift in the middle of the other
  half; ten more forms did the same. A label run's page had two filled buttons, and its From and How many were 553px
  each for "SH-000121" and "20".

## Decision

1. **The sidebar is the height of the screen, and the open area's list of pages scrolls inside it.** The places
   (Home, Jobs, Stock, Crew, Menu) are always on the screen. The list takes the room left between its own place and
   the next, and fades at the edge where there is more, as a row of views does sideways (`useMoreUpDown`,
   `web/src/more.tsx`). The page that is open is kept in sight: when it changes it is brought clear of the fade, and
   the list is left alone while someone scrolls it. On a screen tall enough nothing scrolls. On one under 480px high
   the whole sidebar scrolls, as it did.
2. **A screen printed from the browser is laid out for paper before its pages are counted** (`usePrinting`,
   `web/src/printing.ts`, from the browser's own `beforeprint`). A sheet the app prints itself (a quote, a call
   sheet, labels) is not touched by any of this.
   - **A long list draws every row on paper**, with no space standing in for any (`web/src/windowed.ts`). A list
     opened in full prints in full.
   - **A list cut short on the screen is cut short on paper, and paper says so**: "Not all of these are printed. On
     the screen, press “Show all 209 products” first to print the rest." The words are round the button's own.
   - **The screen is laid out as a tablet held upright**, which is about paper's width: the list is a list and not
     the desk's table, and the cards are one column. Without this the browser counted pages for the desk's layout and
     then drew another, which left a blank page at the end.
   - **Nothing is stuck to the top on paper.** A heading, a bar or a column that follows the scroll on the screen is
     in its own place in the page. A list that scrolls in a column of its own on a desk, as the catalogue does, is
     not cut off at the foot of that column. A record open beside a list prints alone, as it is on a tablet.
   - **A printed quote keeps a group's subtotal with the group's last line.**
3. **A phone number has the room its digits need, and the country gives way.** The number takes at least 9rem, or
   three fifths of a narrow field; the country takes what is left, up to 11.5rem, and cuts its name short. On a phone
   a phone box in one of Admin's two-column forms takes the whole row.
4. **Running text is held to about 75 characters a line wherever it sits**: a card's paragraphs, the line under a
   title, a hint in a form, an entry in What's changed. A table, a chart and a sheet for paper keep their own widths.
5. **At a desk a form's buttons are as wide as their words.**
   - A form that changes something ends in the shared row of actions: Save, with Cancel beside it as words. Eleven
     forms that had the two loose in the form's two columns now use it: a person's details, payment details and
     passport, a client, a venue, a supplier, a sub-hire order and its two steps, hiring in from Shortages, and a
     vehicle's fault.
   - A card's name is said once. New job's fold says it, so the heading under it is gone.
   - A button that adds a row (Add a phase) sits at the start of its line.
   - **One filled button a page holds where a page offers several ways to do one thing.** On a label run the label
     printer's button is the filled one; On another printer's Print is a plain button. An item's own page, where it is
     the only way, keeps it filled.
   - A box for a short number is short: a run's From and How many are side by side at the start of the line.

## Consequences

- Someone who prints Jobs or the catalogue from a desk gets the tablet's layout on paper, not the desk's table.
- A long list opened in full is built whole for the print, 209 products or 900 jobs, which takes a moment; it goes
  back to the rows near the screen when the print is done or cancelled.
- On paper a Show all button is a sentence, and so is its name to anything that reads the page in print.
- Save on those eleven forms is as narrow as the word at a desk. On a phone the two are still full width, one over
  the other.
- In the sidebar a page far down a long list can be out of sight until the list is scrolled, where before the whole
  sidebar was scrolled to find Crew.

## Left as it is

- **A long quote's header still takes 287px of a 720px laptop while its lines scroll under it.** Giving the lines
  more room means moving "what it comes to" and the ways to add into the column at the right, which reshapes the bar
  settled with Colly over four steps (ADRs 0261 to 0264). It is theirs to see first.
- **The page is 1,200px wide at most**, as Colly decided.
- **A title moves down by a line between an area's own views and its quieter pages** (Catalogue and Packages in
  Stock), because the quieter pages have the way back up over the title and the views have none. That is the rule of
  ADR 0189 (Colly, 23 November 2026), not a slip.
