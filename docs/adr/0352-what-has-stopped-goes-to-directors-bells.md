# ADR 0352: What has stopped working goes to the directors' bell

- **Status:** accepted; a run of failed sends to phones, a calendar stopped while still connected ([ADR 0363](0363-how-sending-to-phones-is-going-and-a-stopped-calendar-in-the-bell.md)) and Claude not reachable ([ADR 0364](0364-mail-waits-for-claude-and-reading-carries-on.md)) added
- **Date:** 31 December 2026
- **Asked for by:** Colly, 30 December 2026: "work through all the audit findings", of the audit of 22 December 2026 (findings 33
  to 35, "steady builds").
- **Builds on:** ADR 0058 (notifications), ADR 0093 (Admin › Status).

## Context

Admin › Status says how everything the app relies on stands, and what to do about each. Nobody opens it until something else has
already gone wrong. A calendar or mailbox Google no longer lets the app into, a nightly backup that has stopped, and Claude at its
month's limit each showed only there.

The bell (ADR 0058) is where the app tells a person what changed that is theirs. It is read from the history of changes, and none of
these is a change anyone made.

## Decision

1. **The server looks every five minutes at four things it already knows**, asking nothing outside itself: the nightly backup has
   stopped (it was working, and the last good one is over a day old); Google no longer accepts the app's access to the calendar;
   the same for the operations mailbox; Claude has used its month's limit.
2. **Something never set up is not news.** A copy with no backups configured, or no mailbox connected, says so under Admin › Status
   as before and tells nobody.
3. **Each is kept with when it was first seen**, and goes when it is put right. One that comes back is new again.
4. **Directors see them in the bell**, each as one line in Status's own words with what to do under it, opening Admin › Status. They
   count as new until the bell is opened, like anything else in it. With roles off, everyone signed in is a director, so everyone
   sees them.
5. **Nobody is emailed and no phone is buzzed.** The uptime check and the error reports already raise the alarm for an outage; this
   is for what quietly stops.

Two things from the same group of findings, about the checks rather than the app:

6. **A browser test that fails in the checks is tried once more.** Railway skips a version whose checks failed and a green re-run
   doesn't bring it back, so one stalled runner cost a deploy. A test that passes second time is still listed as flaky in the run.
7. **Tests don't assume the day they started on.** The to-do list's test and the staff leave test each compared against a day
   worked out earlier; one failed across midnight, the other every 31 December.

## Consequences

- A director learns of a lost connection or a stopped backup the next time they open the app.
- The bell asks the server only when a sync brings something it could be about, and when the app opens, so a director with the app
  open all day may see one later than five minutes.
- Deploying by itself when a re-run of failed checks passes is not built: it needs a Railway token in the repository's secrets.
- The move to Node 26 and Apple's iOS 27 tools (finding 34) is not in this change. The README now describes the app as it is.
