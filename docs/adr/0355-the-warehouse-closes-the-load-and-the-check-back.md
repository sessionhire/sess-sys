# ADR 0355: The warehouse closes the load and the check back, on any job

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027: "begin one doing the fixes from the audit", of the audit of 1 January 2027 (finding 5).
- **Changes:** [ADR 0351](0351-the-warehouse-is-a-role-again.md), decision 3, which held the Warehouse role to the tasks given to it.
- **Builds on:** ADR 0073 (staff crew and their own steps), ADR 0298 (finishing a check back is a press), ADR 0300 (saying the van's
  loaded), ADR 0034 (roles).

## Context

ADR 0351 made Warehouse a role so the person who picks, scans and checks kit back has their own sign-in, and held it to its own tasks
as staff crew are. A job's tasks are down to nobody until someone gives them out, and few jobs have theirs given out.

So the three presses that end the warehouse's own work were refused for the very person doing it: "Van's loaded" at the end of going
out, "Finish check back" at the end of coming back, and "It's all back" on kit long overdue. Each is a tick on a task of the job
(Picked and loaded, Back in). The buttons were drawn, pressed with gloves on at the end of a load, and answered with "Staff crew can
change only a task that is theirs", which names a role the person doesn't have and sends them to the office for something the office
never needed to be asked.

Nobody on the live system has the Warehouse role yet, so nobody has met this. The first person given it would have, on their first
job.

## Decision

1. **The Warehouse role ticks and unticks Picked and loaded and Back in on any job**, whoever those tasks are down to, or nobody.
   These are the two tasks a pick list closes, and the count behind each is the warehouse's own.
2. **The tick alone.** Who a task is down to and the day it's due stay with whoever has it and those above, and a press that carries
   either is refused as before.
3. **Every other task stays as ADR 0351 left it**: the warehouse changes one given to it, and no other. Prep done after a job
   (deprep) is one of these.
4. **Staff crew are as they were** (ADR 0073), and are now offered a closing press only when it will work for them. Where it won't,
   the pick list says whose it is ("Whoever has this job's tasks says the van's loaded.") in place of a button that refuses.
5. **The refusal names the right role.** Someone with the Warehouse role who is refused reads what the warehouse can do, not what
   staff crew can.
6. **The server and the device say the same**, from one rule (`mayTickStep` in `shared/src/steps.ts`).

## Consequences

- A director can give someone the Warehouse role and that person can finish a load and a check back without a task being given out
  first.
- The name and day on a load and a check back are the name of whoever pressed, as before.
- The job page's own tick on a task (its Tasks strip and the Next dock) still follows ADR 0073 for the warehouse: the closing presses
  live on the pick list and on Still out, beside the count they close.
- If the office would sooner keep each load to a named person, giving the task out still works, and the warehouse can press for a
  colleague's load as well as its own.
