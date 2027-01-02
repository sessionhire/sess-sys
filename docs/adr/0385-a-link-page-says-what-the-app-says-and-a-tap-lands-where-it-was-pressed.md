# ADR 0385: A page opened from a link says what the app says, and a tap lands on the link that was pressed

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about the pages a client or a freelancer opens from a link, and the last small ones about
  words).
- **Builds on:** [ADR 0295](0295-what-the-client-sees-on-a-quote.md) (what the client sees on a quote),
  [ADR 0121](0121-the-client-accepts-a-quote-online.md) (the client's link),
  [ADR 0187](0187-the-quote-email-laid-out.md) (the quote email) and
  [ADR 0181](0181-the-company-on-every-quote.md) (the company on every quote),
  [ADR 0377](0377-every-page-opened-from-a-link-follows-larger-text.md) (link pages follow larger text, and the way
  back is a full press), [ADR 0165](0165-your-offers-said-to-you.md) (the line at the top of a freelancer's page),
  [ADR 0359](0359-photos-paced-and-a-share-of-claudes-month-kept-back.md) (photo reading from a link),
  [ADR 0195](0195-codes-that-say-what-something-is.md) (codes on labels),
  [ADR 0240](0240-a-desk-layout.md) (Admin › Company as sections),
  [ADR 0082](0082-one-page-head-and-calmer-pages.md) (one page head) and
  [ADR 0277](0277-heat-shrink-cable-labels-on-a-brother-p-touch.md) (the Brother printer).

## Context

The pages a person opens from a link are drawn by the server, apart from the app, and had drifted from it in small
ways. The audit of 1 January found seven, and four one-offs in the app's own words.

- **The client's link showed one table whatever the office chose.** A quote can show the client its totals, each
  line, or each line with its price (ADR 0295), and decision 4 there is "the same everywhere the client looks". The
  PDF followed all three. The link followed the first only: at "lines" and at "prices" it drew What, How many and
  Amount, with no days and no price each, so the page a client accepts on said less than the PDF beside it. A
  package or an LED screen charged by its kit named that kit in one sentence, with no sums.
- **The quote email's company name could be white on white.** The logo sits on a white tile so a mail program that
  darkens the email still shows it. With no picture the email can carry, the company's name is written there
  instead, and in dark colours that name turned near-white on the white tile.
- **Small red words on white were under the contrast small words need.** The brand red on white is 4.0 to 1. It was
  used for the quote's number, a group's heading and the discount notes on the PDF, the word "Statement" on a
  damage statement, and links in the quote email.
- **A freelancer adding products was shown the office's own message** when photos could not be read: that Claude was
  turned off and where the office turns it on, or the names of the setting and the host it is set on.
- **The box for a label's number gave two examples.** Help with kit showed 0123-004, as labels read. Report
  something broken showed an SH- number of a length no label has.
- **The page for a link that no longer works had no heading**, and its tab said only "Session Hire".
- **New quote skipped a heading level**, from the page's title to a third-level heading. Under Admin › Company on a
  phone the tab and the bar named the section while the page's title stayed "Admin". Three lines said "login" where
  the app says "sign in". One button said "OK".
- **Chrome on a phone was told to plug the Brother into "this phone"**, since a phone's Chrome can reach a printer on
  a cable. Nobody works that way.

Checking the first of these on a phone found one more, which no finding named. ADR 0377 made the way back 44 px
tall. The other small links on these pages (the line at the top of a freelancer's page, the office's phone and
email, the two lines at the foot, phone numbers) had been given an unseen area around each to make up a thumb's
height, as the design system says for a name in a sentence. Where such links sit one over another the unseen areas
overlap, and the later one wins: a tap on the lower half of "1 offer to answer" opened "Next: …", a tap on "See
everything we hold on you" opened "How we look after your details", and on a call sheet read by whoever runs the
day, the lower half of one person's phone number rang the next person.

## Decision

1. **The client's link draws a line as the app does on a phone: its name, its sum in words under it, and its
   amount.** At "prices" the sum has the price each ("10 × €15.00 a day × 2 days"); at "lines" it has how many and
   the days ("10 × 2 days"); VAT is beside it. Two columns at every width, so nothing is cut on a phone and a desk
   reads the same page. The words are the app's own (`chargeWords`, now in `shared/src/quotes.ts` and used by both).
2. **A package or an LED screen charged by its kit lists that kit**, each with its own sum and amount, as the PDF
   does, under a line that says "Its kit, priced below" (at "lines", "Its kit, below"). A part that is in the price
   of the whole says "Included".
3. **The email's white tile is for a picture only.** The company's name in words sits on the email's own ground and
   takes its ink, light or dark.
4. **Small red words are in the app's darker red**, `#c8202e`, which is 5.7 to 1 on white: the quote's number, a
   group's heading, the discount and package notes, "Statement", and links in the email. The brand red stays for
   the band, the rule and the total's fill, where it is a ground or large.
5. **A page for the floor says what to do, and the reason stays with the office.** When photos can't be read, a
   freelancer's Add products page says "Photos can't be read just now. Type what it is and fill it in yourself."
   Their own daily limit is still said, since it is theirs. In the app, the line for a Claude that isn't set up says
   so and points to Admin › Claude, which says what it needs; the names of settings are there and on the status
   page only.
6. **One example of a label's number**, `CODE_EXAMPLE` in `shared/src/stock.ts`, on both link pages, in the app's
   five boxes that show one, and in the two messages that say what a number looks like.
7. **A link that no longer works has a heading and a name in the tab**: "This link doesn't work any more". What to
   do is the line under it.
8. **Links that sit one over another are boxes of their own height.** The line at the top of a freelancer's page,
   the office's phone and email, the two lines at the foot and a phone number in a list are each 44 px tall by
   themselves, with no unseen area. A link alone in a sentence or a table keeps the unseen area. One browser test
   walks every page reached from a freelancer's link and, for every link on it, presses just inside its top and its
   bottom edge and checks that the link under the press is that link.
9. **New quote's headings are second-level**, drawn as the sections they are (`h2.section`). On a phone a section
   under Admin › Company is titled by its own name. The three lines say "sign-in". The button that put a notice
   away says "Dismiss", the app's word for it.
10. **Chrome on a phone says where the Brother prints from**: the Session Hire app on that phone, or Chrome on a
    computer with the printer on its cable. The cable is still there, as a quiet link under it.

## Consequences

- The client's link is taller at "lines" and "prices": each line has a second line under its name. It now says as
  much as the PDF.
- A sent version keeps the choice it was sent with, so a quote already out shows its lines the new way the next
  time its link is opened. Nothing about what is shown or hidden changed.
- The line stuck to the top of a freelancer's page is 44 px a row where it was 34, so with two rows it takes 88 px
  of a phone. The office's phone and email row and a call sheet's numbers are 44 px rows. On paper they are as
  tight as before.
- A page added later whose links overlap fails the walk.
- "Its number, from the label" shows 0123-004 on Report something broken. An SH- number typed there is still read.
- On a phone a Company section's name is said twice, as the page's title and as its card's heading. The card's
  heading is where a move lands and what a switch's state sits beside, so it stays.

## Left as it is

- **Signing in by an emailed code** keeps its pages and its one answer as they are. How it answers was Colly's
  decision of 24 December 2026, and is not changed here.
- **A WebP logo is not redrawn for the email.** The app already makes a logo a PNG on the device as it is put up,
  so one does not reach the email in practice; a logo that did would give way to the name in words, which now reads
  in both colours.
- **An item's Print label stays the filled button on a phone.** The audit asked for it to be quiet there. ADR 0239
  made it the filled one "while thousands of items are still to be labelled", and that is still so; with the label
  printer on the internet it prints from a phone. What the audit saw, a panel about installing software on "this
  computer", was reworded for a phone in ADR 0382.
- **"go back to Edit", "no charge" and "look again"** start with a small letter because each finishes a sentence
  ("To change anything, go back to Edit."). They are links in a line, not labels.
- **On a desk Admin's title stays "Admin"** with a section open, since the list of sections and the open one are
  one page there.

## Learning for the design system

"Names in a sentence" says an inline link's tap area grows to 44 px with a pseudo-element, so the line height does
not change. That holds for one link in a sentence. Links on lines next to each other overlap, and the later link
takes the taps on the lower part of the earlier one. Links that stack need boxes of their own height, and a test
that presses near each edge.
