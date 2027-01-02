# ADR 0380: A form keeps what is typed until it is saved

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 24, typing lost when a form is left).
- **Builds on:** [ADR 0304](0304-two-people-in-one-form-dont-undo-each-other.md) (a form knows which boxes were typed
  in, and what the record said as the typing began), [ADR 0207](0207-an-led-screen-built-on-a-quote.md) (the LED screen
  builder keeps its answers, and says "Opened as you left it"), [ADR 0350](0350-a-sign-in-ended-on-purpose-clears-the-device.md)
  (what a device lets go of when a sign-in ends) and
  [ADR 0379](0379-back-closes-what-is-open-before-it-leaves-the-page.md) (Back closes a sheet, which this makes safe).

## Context

A job's details, a person's, a product's, a new job, a new person and a quote's email lived only in the open form.
Back, a stray press on the bar at the foot of a phone, or the phone loading the page again while it sat in a pocket
closed the form, and the words went with it. Nothing was asked and nothing was said. The quote's draft already kept its
typing through all three, and the LED screen builder kept its answers for as long as the quote stayed open, so the app
had the rule in two places and not in the forms people fill most.

## Decision

1. **What is typed in a form and not saved is kept on the device it was typed on**, as it is typed
   (`web/src/typed.ts`, with the rules in `shared/src/kept-typing.ts`). Seven forms keep it: a job's Details, a
   person's details, a product's details, New job, New person, a quote's email to the client, and the LED screen
   builder, which now keeps its answers past the quote being left.
2. **The form opens again as it was left, and says so.** Coming back to the page finds the form open with the words in
   it and a line at its top, "Opened as you left it. Start again", in the words the LED screen builder already used.
   Start again puts the boxes back to what is saved. A form opened this way does not take the focus, so a phone's
   keyboard does not come up over a page just arrived at.
3. **A quote whose email was left part written opens on its Client side**, where that email is
   ([ADR 0262](0262-the-quote-page-follows-the-side.md) opens a quote on Edit otherwise).
4. **It is let go when the form is saved, cancelled or started again**, and all of it when the person signs out or
   their sign-in is ended for them (ADR 0350).
5. **It is kept for a day, for the person who typed it.** Somebody else signing in on the same device does not open a
   form on another person's words, and a form does not open on last week's slip. A device keeps the latest thirty
   forms.
6. **Only the boxes typed in are kept for a record's form**, each with what the record said as the typing began (ADR
   0304). So a box somebody else changed meanwhile is still said before it is written over, and a box that now says what
   the record says follows the record again.
7. **A new form that was only looked at is not kept.** New job keeps once it has a name, a client, a venue or a note.

## Consequences

- The quote email's own warning before a reload now shows only while a Send is on its way. With the words kept there
  is nothing to lose by leaving at any other time.
- What is kept is what the person typed and what their own device's copy already held, for a day at most. It goes when
  that copy goes.
- A phone with its storage off or full keeps the typing only while the page stays loaded, as before.
- A second tab of the app reads what the first kept, so a form opened there afterwards has it.

## Left out

- **The short forms**: a place, a note, a to-do, an offer, a new product. Each is a line or two, and a form joins by
  giving itself a name.
- **Keeping it on the server**, so a form begun on a phone could be finished at a desk. The quote's draft does this
  because a quote is long work; a form's half-typed boxes are not worth a record of their own.
- **Saying how long ago it was left.** The time is kept and a day is the limit, so the line stays short.
