# ADR 0364: Mail waits when Claude isn't there, reading carries on from where it stopped, and the mailbox's own mail isn't read

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (findings 16 and 17).
- **Changes:** ADR 0199 (a thread Claude can't read is set aside), which counted a try whatever the reason.
- **Builds on:** ADR 0098 (Claude reads the operations mailbox), ADR 0198 (from when it's turned on), ADR 0200 (Claude's log),
  ADR 0352 (the directors' bell).

## Context

Three tries at an email that Claude can't read set it aside, so it isn't asked about and paid for every five minutes. The
count didn't ask why a try failed. With Anthropic down for a quarter of an hour, every enquiry that came in that time was
set aside for good, though nothing was wrong with any of them.

The mailbox was listed from one fixed moment, the newest two hundred emails each look. After a long stop, what was older
than those two hundred was never reached. A conversation longer than the twenty emails Claude is shown came back at every
look, because only those twenty were counted as read. And what the app itself sends from operations@ (a quote, a sign-in
code, a link sent again) was read by Claude like anything else.

## Decision

1. **Claude not being there is told apart from Claude not able to read an email.** Not there: Anthropic can't be reached or
   takes too long, says it is busy or in trouble, or turns down the key or the account. Not able to read: Claude answered and
   wouldn't or couldn't, its answer didn't fit, or Anthropic says this one ask can't be taken as sent (too long).
2. **Not there stops the look.** No try is counted, nothing is set aside, and the email is asked about again at the next look.
   Whoever asked Claude something themselves reads "Claude didn't answer. Try again in a minute." as before.
3. **It is said as Claude's own trouble**: on Admin › Status (since when, over how many asks, and why), on the mailbox's line,
   and under Admin › Claude as "Waiting". A few minutes of it is a blip; after a quarter of an hour, or at once when the key or
   the account is turned down, it goes to the directors' bell. It clears at the first answer.
4. **Not able to read is counted against the email as ADR 0199 says.**
5. **Reading carries on from where it stopped.** The starting point moves on as mail is read: a day behind the last look when
   nothing is waiting, or just behind the oldest email still waiting. A look lists everything since then, oldest read first,
   six conversations with Claude a look as before. Mail that came while Claude was switched off is still left alone (ADR 0198).
6. **Every email of a conversation counts as read** once Claude has been shown its latest twenty.
7. **What the mailbox itself sent and nobody has answered isn't sent to Claude.** Nothing of it is kept or logged. An answer to
   it is new mail, and the conversation is read whole then, with the links in the mailbox's own emails left out of what Claude
   is shown: a link is for whoever it was sent to. A colleague writing from their own address is read as before.
8. Mail passed over without asking (this, a newsletter) doesn't count toward the six, so it doesn't keep an enquiry waiting.

## Consequences

- An outage costs a wait, not the enquiries that came during it. After one, the backlog is read six conversations every five
  minutes, oldest first.
- Whether Claude is there is what this server last saw, kept in its memory: after a restart it finds out at its first ask.
- A list is capped at three thousand emails since the starting point. Past that, which would take weeks of stop, what is older
  is left unread and the server's log says so.
