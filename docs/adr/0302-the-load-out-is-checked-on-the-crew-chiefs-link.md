# ADR 0302: The load-out is checked on the crew chief's link

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026: "Go with 5 and 6, merge as I go" of the missing-kit plan (step 6: "the
  load-out check on the crew chief's link").
- **Builds on:** freelancers' private links (ADR 0114), faults and missing kit (ADR 0018), pick lists (ADR 0017),
  the debrief on the crew chief's link (ADR 0257), [ADR 0296](0296-check-back-against-the-jobs-kit.md) (check
  back against the job's kit list), [ADR 0299](0299-missing-kit-is-chased.md) (missing kit is chased) and
  [ADR 0300](0300-the-vans-loaded-when-a-person-says-so.md) (the van's loaded when a person says so).

## Context

The one moment kit left at a venue can still be walked back for is the load-out, and the person standing there had
no list. A crew chief's link offered only "Tell the warehouse", one item at a time, by a number or a name they had to
know. So what was left behind was found out at the check back, a day or more later and miles away, with no way to
tell a loss at the venue from one on the road or in the warehouse. On live on 14 December, 3 of the 9 confirmed jobs
with kit name a contact on the day, and 6 have crew booked.

## Decision

1. **A load-out page on their own link**, `/f/<token>/loadout/<job>`, offered on their page under **Load-out** from
   the job's first day until 3 days after its last. A gig or dry hire going ahead, with something on our list.
2. **Who it's for.** Whoever ran the day: the contact on the day of one of the job's parts. Where the office named
   nobody for the job, anyone booked on it. Never the rest of the crew of a job that has a contact.
3. **The list is what the job has with it**, a product a line, by name:
   - a product counted out on the pick list: what was counted out and isn't back;
   - a product nobody counted: its kit line, as most jobs' kit still goes;
   - once the van was closed as loaded (ADR 0300) with some of it counted, a line never counted didn't go, and is
     left off;
   - kit already reported missing from the job isn't asked for again.
4. **Every line is answered by a person.** Each line has a tick, "on the van", and a number, "Not on the van".
   Nothing is ticked for them. A post with a line neither ticked nor given a number is turned down, with what was
   answered kept and the open lines marked. More missing than the job has is turned down the same way.
5. **What isn't on the van is missing from the job**, reported in the same change as the check (`fault.report`, as
   any missing report, with the note "Not on the van at the load-out of <job>, <name> said"). So it rings the bell,
   sits on the to-do list due in a week, shows its worth on Repairs, shows on the job's Coming back, and can reach
   the job's damage statement (ADR 0299, ADR 0252).
6. **The check is kept**, one a job (`loadOut`: who, when, how many pieces the list held, what was short). Made
   once: a second post, by them or by another of the crew, changes nothing and shows what was said. Anything found
   or lost afterwards is said as any report is.
7. **The warehouse sees it at the check back.** Coming back opens with "Van checked at the load-out by Aoife
   Brennan, Mon 14 Dec at 23:14: all 18 pieces on our list were on it", or what wasn't. A piece then found gone at
   the check back was lost after the van left the venue; one the crew chief named was lost at it.

## What it doesn't do

- **No check in the app.** Staff who run a day check on their link too, which every person has. A load-out screen
  in the app is left until someone asks.
- **No numbered items.** The list is by product, as a crew chief counts a van: 4 × SM58, not four numbers. Which
  item is gone is settled at the check back, where the scanner is.
- **Hired-in kit is on the list** with the rest (a kit line's whole quantity), since it has to come back too.
- **It can't be undone or made again.** A check made too early stands. The office reads who made it and when.
- **Nothing is sent to anyone.** The page is offered, never pushed: no message tells a crew chief to check the van.

## Consequences

- A new table, `load_outs`, in a module of its own, and a new command, `loadOut.check`, which only the link sends
  (no device lays one over its view while it waits).
- The check's missing reports carry the job, so a careless tick costs nothing but a careless number puts a loss on
  a client's statement: the office closes it as found when the piece turns up at the check back.
