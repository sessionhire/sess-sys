# ADR 0251: Load weight of a job's kit

- **Status:** accepted; step 2 is now a day at a time, by [ADR 0369](0369-the-load-is-set-against-the-vans-a-day-at-a-time.md)
- **Date:** 8 December 2026
- **Asked for by:** Colly, who on 8 December picked load weight from the gap analysis of 6 December (gap 8, A2 on the
  work list): the total weight of a job's kit, for the van.
- **Builds on:** kit on jobs ([ADR 0014](0014-kit-on-jobs.md)), a product's weight and a rack's layout
  ([ADR 0074](0074-racks.md)), vehicles on jobs ([ADR 0047](0047-vans-and-drivers.md)).

## Context

Every product can hold what one weighs (`weightKg`), and a rack's page already adds up its case and the kit built into it.
Nothing added a job's kit up, so whoever books the van guesses, and a Luton loaded past its payload is a fine, a
voided insurance claim or a broken axle.

Most products have no weight yet. On 8 December the live stock list held a weight for 82 of 493 products, and 626 of
the 1,299 things on jobs' kit lines were weighed. None of the three vans has a payload. A total that quietly leaves the
rest out would read as the whole load, which is worse than no figure.

## Decision

1. **A Load weight card at the top of the job's Transport tab**, where the van is booked, worked out on each device from
   the kit lines and the stock list (`loadOf`, `shared/src/load.ts`). Nothing is stored and no schema changes.
2. **Each line's product weight times how many.** A rack counts as its layout does on its own page: the case and the
   kit built into it, with each part that has no weight counted as unweighed.
3. **The heaviest day.** A line for one phase only adds to the lines out on its days, so a build's kit and a show's
   kit that never travel together aren't added up. When every line is out together the card names no day; when they
   aren't, it names the day the most is out (by weight, then by things unweighed).
4. **Unweighed is said, never guessed.** With anything unweighed the figure reads "At least 180 kg" and says how many
   things have no weight; the products are listed, most first, each linked to its page, where Change details takes a
   weight. With nothing weighed at all the card says the load can't be worked out yet.
5. **Subhired and dry hire kit is counted.** Colly, 8 December: subhired kit usually comes to our warehouse first and
   goes out with ours, so it stays on our vans' load.
6. **A product's weight is the item's own**, without its case (Colly, 8 December), and the card says so.

## Steps

1. The figure and what isn't weighed (1.302.0, #551).
2. Set against the payload of each van booked on the job (1.303.0).
3. Weighing what's missing quickly, and the weight on the pick list (1.304.0).

## Step 2: against the vans

The vans booked on the load's day (every van booked, when the load names no day), each once, their payloads added, as
a load is split between them (`vanFit`). Three answers: to spare, over (in amber, the one thing on the card that asks
for attention), or a van with no payload, which says so and links to its page. While some kit has no weight, "to
spare" is said as so far and "over" as over before the kit with no weight, since the unweighed kit only adds.
Crew, their bags and the driver aren't counted against the payload.

## Step 3: weighing, and the pick list

Each unweighed product on the card has a box for the weight of one, for those who keep the stock list (`stock`), saved
as the product's weight the same as Change details would; a rack is weighed by its parts, on its page, so it has a link
only. A comma is read as a decimal point. The pick list's Before you start says the load and how far under the payload
it is, or the words for over, from today's bookings; the printed list says the load, and over when it is.

## Left open

- Cases aren't counted: a product's weight is the item alone, and which cases go out is only known once it's picked.
