# ADR 0318: Who is in the app now

- **Status:** accepted; freelancers are named since [ADR 0324](0324-freelancers-by-name-in-admin-use.md)
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026: "is there any way to create a more real-time view of what users are using
  the app and where they are?" Where they are is "the screen location rather than physical location".
- **Builds on:** [ADR 0215](0215-a-record-of-the-screens-people-open.md) (the record of screens, its switch, and who may
  see it) and [ADR 0216](0216-admin-use-who-which-screens-and-where-next.md) (Admin › Use).

## Context

Admin › Use looks back over 7 days or more. The record under it can't say who is in the app this minute: it notes a
screen as it's opened, so someone reading a pick list for ten minutes looks the same as someone who left.

## Decision

**Each device says which screen it has open on the live connection it already holds**, the one that tells it there's
something new: the screen's shape (`#jobs/:id/crew`, never which job), phone or desk, whether it's being looked at, and
how long ago it was opened. It says so as the screen changes, as the tab is hidden or shown, and again when the
connection comes back.

**The server holds it in memory and nowhere else** (`server/src/use/here.ts`). It goes when the connection closes, which
the connection's own beat finds within a minute where a phone just drops off. Nothing is written down and the database
isn't asked anything. After a restart each device says it again as it reconnects.

**Admin › Use starts with it: In the app now.** It reads `/api/use/now` every 5 seconds, only while it's on screen.

- **Open now:** each person with the screen they're on, phone or desk, and when they opened it. Someone whose app is
  only behind another tab is last, and says "in the background".
- **Earlier in the last hour:** staff who aren't in it now, with the last screen each opened, from the record. Pages
  opened from a link are counted with no name, as everywhere in Use.

**The same limits as the record.** Directors only (`company`), and the record's switch covers it: off, devices say
nothing and nobody is shown. It is never used to measure anyone's work, so there is no total of time in the app and no
list of when people came and went.

## Consequences

- Staff should be told that directors can see this, along with the record. The card and the changelog say so.
- A screen left open on an unattended desk still shows. "Opened 3 h ago" is the clue; the app doesn't watch for touches.
- It holds for one server, which is what runs today. With more than one, each would know only its own devices.
- Devices show once they have this version. One with no signal shows as gone.
- With sign-in off (a demo copy), each device is "Not signed in".

## Rejected

- **A row in the database every few seconds from each device.** It would keep the database awake and write down
  when each person was at the app, which is a timesheet nobody asked for.
- **Freelancers by name.** Their pages have nobody to them by decision (ADR 0215).
- **Which job someone is on.** The shape is enough to see how the app is being used.
