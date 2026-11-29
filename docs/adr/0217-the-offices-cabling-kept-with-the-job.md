# ADR 0217: The office's cabling kept with the job, the way every crew copy opens

- **Status:** accepted
- **Date:** 29 November 2026
- **Asked for by:** Colly, 29 November 2026: "Can keep the offices as the default but make it possible for the
  crew to be able to see the alternatives in case something changes on site."
- **Builds on:** [ADR 0214](0214-a-wiring-plan-cabled-from-any-edge-its-data-and-its-power-apart.md) (a wiring plan
  cabled from any edge, whose twelfth decision this replaces and whose thirteenth and fifteenth it changes) and
  [ADR 0212](0212-a-wiring-plan-for-the-crew-who-cable-an-led-screen.md) (the crew's wiring plan).

## Context

ADR 0214 gave each screen on a wiring plan two choices, how its data lines are cabled and how its power circuits
are, each one of five ways. It kept the choice nowhere: on the office's card it lasted while the card was open, and
on a crew member's page it was in the address alone. So the office could look at a screen cabled from the left, and
decide that is how it goes in, and every crew member's copy still opened on the plan's own way. The decision had to
be passed on by word of mouth, which is what the plan is there to replace.

The office is where the way a screen is cabled is decided: whoever sold the job knows where the processor and the
distro stand and which side the cable comes in from. The crew are who cable it, and a site is not always as it
was sold. So the office's way is what everyone should start from, and the other ways have to stay within reach on
site.

## Decision

1. **The office's way is kept with the job, not with the quote.** A quote that has gone to the client can't be
   changed, and the way a screen is cabled is not something a client reads. So it is a field of the job, beside
   its notes: a list with an entry for each screen that has a way of its own.

2. **Only a way that isn't the plan's own is kept.** Choosing the way the plan suggests keeps nothing for that
   choice, so a screen the office left alone follows the plan if the screen is changed later. An entry says its
   data, its power, or both. A screen with neither has no entry, and a job with no entries holds nothing, as a job
   that never had one.

3. **A way is found again when the quote is sent again.** A new version of a quote gives every line a new id, so
   a way kept by its line alone would be lost each time the quote changed, without a word. Each entry also says
   how its screen was built (its panel, how many across and down, hung or ground stacked), which of the screens
   built that way it was, and how many screens the quote had. It is found:
   - by its line, while the line is on the quote;
   - else by how its screen was built: the same one, in their order, of the screens built that way, so long as none
     of them has gone. Screens built another way can come and go around it, and one built the same can be added
     after it;
   - else, on a job that had one screen and has one still, on that screen however it is built now. There is no
     other to take it for.

   Anything else is left out, and the screen opens on the plan's own. A way is never given to a screen by its place
   among several: one cabled the wrong way by a guess, under the office's name, is worse than one cabled the plan's
   own.

4. **The office's card keeps a choice as it is made.** There is no Save. This is the design system's rule for
   something that can be taken back: it happens at once, and a pop-up says so and offers Undo. The pop-up says
   "Kept for the crew" and what was chosen for which screen, and stays nine seconds, longer while the pointer or
   the keyboard is on it. Undo puts the list back as it was and says "Undone". The next choice takes the pop-up's
   place, so there is one Undo and it is the last change's.

5. **The whole list is sent each time.** Two screens' ways never cross, and the check that an edit isn't saved
   over someone else's newer one covers it: a choice made over a copy that someone else has since changed is
   turned down, in words, and nothing is lost.

6. **The crew's copy opens on the office's way.** The plain link draws the plan as the office has it. Where the
   office has no way for a screen, it is the plan's own, as before.

7. **The other ways are still one choice away, on that copy alone.** A crew member's choice is in the address, as
   ADR 0214 decided, and changes nothing for anyone else. The page says so under the choices: "It opens as the
   office has it: another way is on this copy only, and isn't kept."

8. **Both are marked in the list.** The plan's own way reads "(suggested)" and the office's "(office's choice)".
   Where they are the same way, it reads "(suggested)". The choices are given room for the longest of these at a
   desk, where before the mark was cut short.

9. **The way back says where it leads.** On a crew member's copy, once either choice isn't what the page opened
   on, the link reads "Back to the office's cabling" where the office has a way of its own for that screen, and
   "Back to the suggested cabling" where it hasn't. On the office's card the button reads "Back to the suggested
   cabling", is there while the office has a way of its own for the screen, and clears it. It is a change as any
   other is, with its own pop-up and Undo.

10. **The words say what the office has, while another way is drawn.** Under the facts of the data lines or of the
    power circuits: "The office has them cabled from the bottom." It is on the printed page too, so a plan printed
    another way on site still says what the office asked for. It is left out where the office's way is what is
    drawn, and where the office's way can't be cabled, which the warning already says.

11. **Whoever can change the job keeps a way; anyone else looks.** The card is drawn from the quote, which reaches
    only the roles that see money, and each of those can change jobs. So today everyone who sees the card keeps.
    Someone who could see it and not change the job would look as the crew do, on their own copy, with the way back
    reading as it does for them.

12. **Joined jobs keep it.** Only one of the jobs joined can have a quote, and the cabling goes with it.

13. **The app's pop-ups can carry Undo.** The pop-up had one action, a link to open something. It can now carry
    Undo in its place, and a failure, such as an Undo that couldn't be done, is edged as a failure and stays until
    it is dismissed. Both are the design system's toast, in this app's look.

## Consequences

- The office decides once, and it reaches every crew copy without anyone being told. Nothing is sent to anyone:
  the job's days on the calendar and the messages to crew don't carry it, so keeping a way writes no calendar
  entry and no message.
- A choice on the office's card is no longer a way of trying one out without telling anyone. Looking at another
  way now keeps it. Undo and "Back to the suggested cabling" are the ways back, and the job's history says who
  chose what and when: "an LED screen cabled for the crew with data from the left as it's drawn".
- A crew member whose address already asks for a way keeps seeing that way after the office changes its own. The
  page says what the office now has and offers the way back to it.
- On a job with several screens, a screen made bigger or smaller in a later version of the quote is no longer the
  screen its way was chosen for, and opens on the plan's own. So does the one left of two built the same once the
  other is taken away. Neither says that a way was dropped: the office sees its mark gone from that screen, and
  chooses again. The office's next choice on the job tidies the list.
- A kept way that can no longer be cabled, because the processor on the quote hasn't the ports for that side, is
  drawn the plan's own way with ADR 0214's warning, on the office's card and on every crew copy.
- On a short phone the pop-up floats over the page above the job's Next button, and can sit over the second choice
  until it leaves or is dismissed. The page scrolls under it.
- Not here: a crew member sending their way back to the office, a note of why the office chose a way, or a way
  chosen for every screen of a job at once.
- One more field is kept with a job and sent to every device that holds it. It holds nothing about a person.
