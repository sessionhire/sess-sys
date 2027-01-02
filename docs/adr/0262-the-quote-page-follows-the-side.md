# ADR 0262: On a phone the quote's page follows the bar's side: Edit, or the quote as the client gets it

- **Status:** accepted; a quote whose email was left part written opens on Client, by [ADR 0380](0380-a-form-keeps-what-is-typed-until-it-is-saved.md)
- **Date:** 9 December 2026
- **Asked for by:** Colly, 9 December 2026. Shown a mock-up of the Client side as the quote the client gets, with Send
  under it, on the canvas "Quote action bar: build and client modes": "Yes you can build that client mode. Looks good."
- **Builds on:** [ADR 0261](0261-the-quote-bar-edit-and-client.md) (the phone's quote bar and its two sides),
  [ADR 0166](0166-send-the-quote-from-next.md) (the draft's Send is the job's Next),
  [ADR 0042](0042-quotes-prices-and-a-money-view.md) (the quote as the client is sent it).

## Context

ADR 0261 gave the bar at the foot of a phone's Quote tab two sides, Edit and Client, but only the bar changed: the page
above it was the same long draft on either side. On Client the Send was under the thumb while what it would send was
a page of fields, with the Send's own section (the day it went, the PDF, "Done another way") a long scroll below the
lines and the terms. Nothing on the phone showed the quote as the client would read it short of downloading the PDF.

## Decision

1. **The page follows the side.** On a phone, while the draft has lines, the draft's page shows one side at a time, the
   one the bar has out.
   - **Edit:** the figures strip, the lines, the ways to add, the terms, the notes and the totals. The Send section is
     away, and a line at the foot says so, with a way across: "See it as the client gets it".
   - **Client:** who it goes to (the contact, the client, their email) and what for (the job, where, when), the number
     it will take and how long its prices hold, then the lines and totals drawn as a sent quote's are, the deposit and
     how this client pays, and the notes. Under it, the Send section as it was: what Send does, the PDF, Print a draft,
     and "Done another way". While the job's Next is something else, so the bar isn't there, the Send is a button
     here too. Nothing on this side can be typed into, and nothing only the office sees (margin, cost,
     what needs a look) is on it.
2. **What is shown on Client is the draft as saved**, the same thing a Send would send and the PDF would print. A line
   or a term that stops the draft saving is said on both sides, as it was under Send.
3. **Nothing leads into something hidden.** Whatever goes to a line or a term (the Send that says what stops it, "Look
   first" before it goes) brings Edit out first; a Send, from the bar or from another tab's Next, brings Client out, so
   the last look or the email opens where it can be seen. The Client side has "go back to Edit" in its first line, so
   both ways across are on the page as well as on the bar, for when Next is something else and the bar is not there.
4. **Coming across further down than the new side is long starts it from its top.**
5. **Both sides stay drawn**, the one away hidden, so an email being written or a line half typed is kept while the
   other side is looked at.
6. **A quote opens on Edit**, and the side then stays as it's left for the visit. This changes ADR 0261, where a draft
   that opened finished started on Client so Send was under the thumb: with the page following, that opened a quote
   where nothing could be changed, and so did one just built from a job, a past gig or an enquiry. Adding is the common
   job and sending the rare one (Colly, 8 December 2026), so Send is now two presses on a phone's Quote tab: the round
   button, then Send. Next's Send pressed from another tab still opens the quote on Client and sends. A draft with no
   lines is Edit, whatever was last out for the job.
7. **A desk is unchanged**: it has room for the lines and the Send at once. The switch on a desk's strip is a later step.

## Design

- **Job:** on a phone, one thing at a time: build the quote, or check what the client will get and send it.
- **For:** Default Effect: a quote opens on the side most visits are for, Edit. Loss Aversion: a quote can't be taken back once sent, so the last thing seen before Send is the quote as the
  client reads it and who it goes to, not a form. Time Scarcity: building, the page is only what is built with, and the
  Send's long section no longer sits between the lines and the foot.
- **Heuristics:** match with the real world (the Client side reads as the document does); visibility of status (which
  side is out shows in the bar's buttons and in the whole page; who it goes to is said before it goes); error
  prevention (nothing on Client changes the quote by a stray touch); user control (two ways across, on the bar and on
  the page). Open 2: on Client the amounts are the saved draft's, so for the moment a change takes to save they can
  trail the bar's figure; in practice the save lands before the side has turned.
- **Departures:** none new. The mode now shows itself twice over (rule 17): the bar's buttons and the page.
- **Learnings:** a page that follows a two-sided bar wants a way across on the page too, because the bar belongs to
  Next and is sometimes something else. For the design system's note on the two-sided bar (ADR 0261).

## Consequences

- A phone test that sends from the Quote tab, or uses anything in the Send section, brings Client out first.
- The Send section's wording and controls are the same ones, so a desk and a phone still share them.
- A phone's Edit side is shorter by the Send section; its Client side has no fields at all.
