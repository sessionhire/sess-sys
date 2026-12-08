# ADR 0251: Load weight of a job's kit

- **Status:** accepted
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
5. **Subhired and dry hire kit is counted.** It's on the job and usually travels with it; whether a supplier delivers
   it is not something the kit line says.

## Steps

1. The figure and what isn't weighed (this record).
2. Set against the payload of each van booked on the job, when it has one.
3. Weighing what's missing quickly, and the weight on the pick list.

## Left open

- A product's weight is taken as given; whether it includes its case or flight case is the stock list's to say.
- Subhired kit a supplier delivers to site would be counted though it isn't in our van.
