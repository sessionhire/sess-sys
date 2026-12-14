# ADR 0296: Check back against the job's kit, not against what was scanned out

- **Status:** accepted
- **Date:** 14 December 2026
- **Asked for by:** Colly, 14 December 2026: "kit that goes missing on a gig that doesn't show up on the list when
  checking back in". Step 1 of six in the missing-kit plan; Colly chose "Go with step 1".
- **Builds on:** movements ([ADR 0017](0017-pick-lists-and-scanning-out-and-in.md)), missing as a fault
  ([ADR 0018](0018-faults-and-quarantine.md)), the Back in task and "Taken as done" (ADR 0140), the pick bar
  (ADR 0272).

## Context

Coming back listed only the rows with something counted out, back or missing. Kit on the job that nobody scanned
out was not there to check, and on live most kit leaves that way: of 198 pieces on seven past confirmed jobs, 39 were
counted out, and four jobs had no count at all. So the list that should catch a loss was shortest exactly when the
load-out was rushed, and the Back in task read "All back" for a job whose kit nobody had looked at.

## Decision

1. **Coming back lists every line on the job's kit**, counted out or not. A row's kit is answered when
   out + back + missing + didn't go covers what the job needs; what is left is its **never scanned out** number
   (`unanswered` on the pick row). Sub-hired lines and kit not on the job's list are as before.
2. **Three answers for kit never scanned out**, on the row: **Count back** (all, or a number), **Didn't go**, and
   **Missing**. The row asks "N on the kit were never scanned out. Are they back?".
3. **How each is stored.** A movement gains `said` (`movements.said`), null for an ordinary scan or count:
   - `went`, on an **out** movement: said at check back to have gone with the job without being counted out. Count
     back records this and an ordinary **in** together; Missing records this and a missing fault for the job
     (ADR 0018), so the loss lands on the job like any other.
   - `stayed`, on a counted **in** movement: it never left. It counts as neither out nor back, and an **out**
     that undoes it takes it away again (Undo).
   Nothing is rewritten: what was scanned at the time and what was said afterwards stay apart, so the history, the
   pick timings, the "Gone out" notice and the trophies read only real scans.
4. **Scanning a label back that was never scanned out** on a row with kit unanswered is taken as gone with the job
   and back, in one go, with one Undo, and says so. Before, it was refused as not out.
5. **The Back in task waits.** With nothing still out and kit never scanned out, it reads "N never scanned out:
   check they're back" in place of "All back". The fourteen days after which a job is taken as done are unchanged
   (step 2 of the plan is where a check back gets finished by a person).
6. **Coming back is offered once the job's days begin**, when the job has kit, not only once something is out
   (amends ADR 0140's part 6). The still-out list's job link opens Coming back in every case.

## Consequences

- A device on an older version reads a `stayed` count as back. The row's back is capped at what went out, so it
  shows nothing wrong, and the answer is kept; it reads right once the device updates.
- Missing said here has no Undo, as the counted Missing beside it has none: it is put right on the fault.
- Old jobs with kit never counted now show as unanswered on their Coming back, and their Back in task says so until
  it is ticked or the job is taken as done.

## Left out

- Who finished the check back, and making it required (step 2).
- Closing the pick going out ("Van's loaded", step 3), following up what is missing (step 4), warehouse losses
  (step 5), the crew chief's load-out check (step 6).
