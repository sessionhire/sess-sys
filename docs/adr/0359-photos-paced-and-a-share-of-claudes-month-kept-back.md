# ADR 0359: One person's photos are paced, and part of Claude's month is kept for the office

- **Status:** accepted; a freelancer's Add products page says only that photos can't be read, and the office's reason stays on the office's screens, by [ADR 0385](0385-a-link-page-says-what-the-app-says-and-a-tap-lands-where-it-was-pressed.md)
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing what to fix next from the audit of 1 January 2027 (finding 12).
- **Changes:** ADR 0203 (adding many products from photos), which set no pace for one person and counted a read at "a few cents".
- **Builds on:** ADR 0096 (Claude inside the app, and its monthly limit), ADR 0098 (the operations mailbox), ADR 0097 (the morning
  list), ADR 0206 and ADR 0230 (prices and look-ups), ADR 0219 and ADR 0233 (several things in a photo, several photos of a thing).

## Context

Claude's month is one limit, shared by everything that asks it. Two of its jobs are the office's and run by themselves: reading
the operations mailbox and writing the morning list. The rest is kit: reading a photo of a new product, looking a product up,
checking a price. Anyone who works with stock can ask for those, and so can a freelancer from Add products on their link. With the
first stock take coming, a lot of photos will be read in a few days, and a photo of a shelf can cost far more than the few cents
ADR 0203 planned on.

The office's email should be the last thing to stop, and one person's afternoon should not be everyone's month.

## Decision

1. **Kit stops at four fifths of the month's limit.** Photos, look-ups and price checks are turned down from there, with words that
   say why; the last fifth is for the mailbox, the morning list and an enquiry pasted in by the office. Admin › Claude says where
   kit stops, and the estimates before a look-up or a price check count what is left for kit.
2. **Claude reads one photo at a time for each person.** A form sent twice (a double tap) is read once and both are answered with
   it. Another sent while one is being read is not read: on a link it opens as a form to fill in by hand, and in the app it says to
   send it when the last has answered.
3. **Claude reads 60 for one person in a day.** After that the first page says so, and a product is typed in and filled in by hand,
   which always works. The count is the server's own and starts again at midnight in Ireland, or when the server restarts.
4. **A link sends 120 forms to Add products in ten minutes**, which is a product every ten seconds. Past that the page says to wait
   a few minutes, before anything sent is read in.
5. **Photos waiting to go on a product are counted by size as well as number**: 96 MB across every link and 16 MB for one link,
   the oldest let go first. A product whose photo was let go is added without one, as after a restart, and the office can put one
   on.

## Consequences

- A freelancer adding products at an ordinary pace meets none of this: the phone makes photos small, and 60 in a day is more than a
  day at the shelves.
- On a stock take day one person can run out of reads. They carry on by typing, or someone else photographs. The number is one
  constant (`READS_A_DAY` in `shared/src/new-products.ts`), and the share is another (`KIT_SHARE` in `shared/src/assistant.ts`).
- The month can still be spent in full by the office's own work; the bell that says Claude has stopped is as it was (ADR 0352).
- The counts of reads and sends are kept in the server's memory, not the database, so nothing is stored about who asked (ADR 0096
  keeps it that way).
