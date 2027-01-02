# ADR 0362: An email goes once, and only what is known of it is said

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 14).
- **Changes:** ADR 0171 (knowing a quote email went), under which a send Gmail didn't answer was said not to have gone.
- **Builds on:** ADR 0101 (sending a quote by email), ADR 0252 (the damage statement), ADR 0114 (codes to a freelancer's
  email), the emails to people who applied.

## Context

A send to Gmail ends one of three ways: Gmail says it took the email, Gmail says it didn't, or no answer comes (the line
drops, Gmail is slow, it answers with a fault of its own). The app treated the third as the second. An email Gmail had
taken and answered late was said not to have gone, its quote stayed a draft, and pressing Send again sent the client a
second copy.

Gmail's send has no key that makes a second try the same as the first, so the app can't ask Gmail to send "only if it
hasn't". What it can do is look.

## Decision

1. **Every email the app sends carries a mark of its own**, made before the send and kept with the press: as the email's
   Message-ID and again in a header of the app's (`X-Session-Hire-Mark`), for a mailbox that gives the email an id of its own.
2. **"Nothing was sent" is said only when Gmail said so**, or when the line to Gmail never opened. The quote keeps its number
   and stays a draft, as before.
3. **With no answer, the app looks in the mailbox's Sent folder for the mark**, at once and twice more over a few seconds.
   Found, the email is recorded as sent exactly as if Gmail had answered. Not found, the press is kept as *can't tell* and the
   person reads that: "Gmail didn't confirm that it took this email, so it may have gone. Press Send again in a minute: the app
   looks in the mailbox's Sent folder first, so it only goes once." The server looks once more a minute later by itself.
4. **The next press for the same quote or statement looks first.** Found: it is recorded, and the press is answered with it,
   whoever pressed. Not found within a minute of the send: "Give it a minute", and nothing goes. Not found after a minute: it
   didn't go, and this press sends. If the look itself can't be made, nothing goes and the person is told the app can't tell
   whether the last one went.
5. **The same for the emails the app sends by itself.** An email to someone who applied is looked for before each new try. A
   sign-in code or a link sent again whose send got no answer keeps its minute, so another isn't sent on top of it.
6. What's needed to record a send (who pressed, to whom, which version, the words) is kept with the press until it's known, and
   forgotten after a week.

## Consequences

- A slow Gmail costs a minute's wait before a second press, in place of a second copy to the client.
- A quote whose email went unanswered is marked Sent without anyone pressing again, once the look finds it.
- The look reads the mailbox's own Sent folder only, by the mark; nothing else in the mailbox is read for it.
- An email deleted from Sent inside that minute would be taken as not gone. Nobody does that.
