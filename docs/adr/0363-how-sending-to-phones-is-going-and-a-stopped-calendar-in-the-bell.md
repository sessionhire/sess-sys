# ADR 0363: How sending to phones is going is said, a call that failed is told again, and a stopped calendar reaches the bell

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 15).
- **Adds to:** ADR 0352 (what has stopped goes to the directors' bell), ADR 0093 (Admin › Status).
- **Builds on:** ADR 0267 and ADR 0270 (notifications to phones and browsers), ADR 0345 (your call on your phone).

## Context

A notification goes through Apple's, Google's or a browser's own service. When one of those turns the app down (a key run
out or taken away, the service itself in trouble) the failure was written on that one notification and nowhere a person
looks. A call two hours ahead that reached no phone was not tried again. And a calendar that stopped while still connected
(deleted or unshared, the Calendar API switched off, Google not answering) said so on Admin › Connections alone.

## Decision

1. **Every answer from a push service is counted as it comes**, by way of sending (iPhones, Android phones, browsers): one
   that works ends the run of failures, one that fails adds to it with what the service said. A phone that has gone (the app
   removed, a browser unsubscribed) is the phone's own: it is forgotten as before and not counted.
2. **Admin › Status has a Phone notifications line** from that count: ready and for which kinds of phone; a warning after a
   failure; a stop after three in a row with none working between, with which key to look at and "Send me a test" to try it.
   A kind of phone never given its key is said, and isn't a fault.
3. **A stop goes to the directors' bell** (ADR 0352), and leaves it once a send works.
4. **A call that reached no phone through the service's own trouble is told again**: after five minutes, then a quarter of an
   hour, then each hour, while the call is still ahead. It stops once one phone has it, or the call has come. Nothing is told
   again to a phone that has gone.
5. **A calendar that has stopped while still connected is in the bell too**, in the words Admin › Connections already gives,
   until a run gets through. Writing switched off on purpose (`CALENDAR_WRITES`) is a choice, not news.

## Consequences

- The count is the server's own note of how things stand now. It isn't in the export or the backups.
- A director hears of a key that has run out from the bell, not from crew who got no call.
- A call told again can reach a phone up to just before its time; late is better than not at all for where and when to be.
