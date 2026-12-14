# ADR 0299: Missing kit is chased

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026, on the flows review's "Missing kit is never chased. Nobody is told and it
  has no value attached. A freelancer's report from their link isn't tied to the job, so it never reaches that job's
  damage statement": "Go with all of those and merge as you go". Step 4 of the missing-kit plan.
- **Builds on:** faults and missing kit ([ADR 0018](0018-faults-and-quarantine.md)), reports from a freelancer's link
  (audit of 5 November 2026, finding 75), the bell's hand-offs (ADR 0048), the to-do list (ADR 0286), the damage and
  loss statement (ADR 0252), [ADR 0296](0296-check-back-against-the-jobs-kit.md) and
  [ADR 0298](0298-a-check-back-is-finished-by-a-person.md).

## Context

A missing report held the kit back from jobs and sat in Repairs' Missing group and on the to-do list as "Find …",
in Whenever, for good. Nobody heard of it unless they looked, nothing said what it would cost, and nothing ever
pressed for a decision. A freelancer's report from their link had no job, so the job's check back and its damage
statement never saw it.

## Decision

1. **A report from a link says which job.** The page asks "Which job was it on", offering the confirmed jobs the person
   is booked on that are on now, ended in the last fortnight or start tomorrow, the likeliest chosen already, with
   "Not on a job" last. The question is left out when they have none. The server takes only a job it offered. The
   report then carries the job, so it shows on that job's pick list, counts in its check back, and is on its damage
   statement.
2. **The bell tells who decides.** Kit reported missing by someone else is news, once, to directors and the office,
   the warehouse's head, and whoever has that job's Back in or De-prep: "Missing: 3 × XLR 10 m from Quay Sessions,
   about €60 to replace. Find it, or write it off.", opening Repairs. Only while the report is open, and the value
   only to a role that is sent money. In the app only, as every bell is.
3. **A week to decide** (`MISSING_DECIDE_DAYS`). The to-do's "Find …" task is due seven days from the report and late
   after, with since when and what it is worth on its row, where before it had no day and sat in Whenever.
4. **What it is worth, where it is decided.** A missing row on Repairs says "about €45 to replace", from the product's
   replacement value times how many, and the Missing group says the total. Kit with no value is not guessed at.
5. **How it ends is unchanged:** found, which frees it for jobs, or written off, which retires the item or lowers the
   count. Charging a client for it stays on the job's damage statement.

## Left out

- A list of its own on Stock: Repairs already groups Missing, and one place is easier to keep empty.
- A second reminder after thirty days: late on the to-do list, in red, every day, is that.
- A yearly total of what was lost, and warehouse losses with no job (step 5).
