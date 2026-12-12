# ADR 0282: Shortage warnings on the bell

- **Status:** accepted
- **Date:** 12 December 2026
- **Asked for by:** Colly, step 3 of the shortage forecast ("Merge PR 626 and start step 3").
- **Builds on:** the shortage forecast ([ADR 0280](0280-the-shortage-forecast.md)), hire in from it
  ([ADR 0281](0281-hire-in-from-the-shortage-forecast.md)), notifications ([ADR 0058](0058-notifications.md)).

## Context

Stock › Shortages says what to hire in and by when, but only to someone who opens it. A shortage that appears when a
job is confirmed, or an order-by day that passes unnoticed, is the late sub-hire the forecast was meant to stop.

## Decision

1. **Two warnings, for whoever runs the stock** (the `stock` ability: directors, office, heads), worked out by
   `shortageWarnings` in `shared/src/sync/shortages.ts` from the same forecast:
   - **A job goes short**: a confirmed job or a sent quote has a product short on one of its days. One per job and
     product (`short:<product>:<job>`), with the job's own order-by day.
   - **Time to order**: a product's day to order by has come and it is still short. One per product and order-by day
     (`order:<product>:<day>`), naming a draft sub-hire if one waits.
   Enquiries never warn: they are pencilled, not held.
2. **On the device, not the server.** The forecast is worked out on the device (ADR 0280), so the warnings are too
   (`web/src/stock/shortageNews.ts`), once the copy is read to the end, after each pull that changes kit, sub-hires or
   suppliers, and on a new day. The device remembers which warnings it has said (`sh.shortages.seen` in local
   storage), and forgets one once it no longer holds, so one that ends and comes back is said again.
3. **The bell counts products** with a warning not yet seen, added to the notifications' count. Opening the
   Notifications list or Stock › Shortages has seen them.
4. **Pop-ups only for what comes while the app is open**, as notifications do: the first look after opening is what
   came while it was shut, counted on the bell. More than two products at once is one pop-up that counts them. None
   while on the list or the Shortages page, or with pop-ups turned off.
5. **A card on the Notifications list**, "Kit to hire in", beside Kit to check: each product whose day to order by has
   come, and each newly short, the new ones marked New. A product short only later, once seen, is on the Shortages
   page and not here.

Nothing is emailed, texted or pushed: the app contacts no one until launch.

## Consequences

- Each device keeps its own seen list, so a warning seen on a phone still counts on the desk's bell once. The server's
  notifications are read across devices; these can't be without a table for them, which can come if it nags.
- A product kept short on purpose (borrowed, or the job will make do) keeps its order warning on the card until the
  job changes. The Shortages page is where to see why.
