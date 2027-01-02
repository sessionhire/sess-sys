# ADR 0381: The same thing is drawn and written one way, and a check holds it

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 35, the same thing drawn or worded several ways). [ADR 0377](0377-every-page-opened-from-a-link-follows-larger-text.md)
  and [ADR 0378](0378-an-amount-has-a-comma-in-its-thousands-wherever-it-is-written.md) took its first four counts; this
  takes the rest.
- **Builds on:** [ADR 0239](0239-three-levels-of-button-and-more.md) (three levels of button and a tone for a loss),
  [ADR 0082](0082-one-page-head-and-calmer-pages.md) (one page head, outside any card),
  [ADR 0242](0242-the-finish-moves-text-size-and-shorter-pages.md) (a phone's sizes), the design system's touch density
  (a 44px target, and "a small button keeps its target with an invisible hit area around it") and its sheet (closed by
  Escape, its close button and the veil).

## Context

The audit counted seven things the app drew or wrote more than one way. None misled anyone by itself. Together they are
why some screens felt less finished than others, and nothing automatic held any of them, so each was kept by habit.

- **Things to press smaller than a fingertip.** Words to press inside a sentence ("Start again", "Change", "Remove", a
  count that opens its list) were 20 to 24px tall on a phone. So were a week's blocks at 34px and a quote group's name
  at 32px.
- **Close**, an outlined button in some places and plain words in others, with no rule for which.
- **Taking something away.** Taking a photo off a job or a product, turning a venue's link off and signing a person out
  everywhere were drawn as ordinary buttons. Combining two people asked its question in the ordinary tone where
  combining two products asked in the tone of a loss. Confirming a freelancer always asked in the tone of a loss,
  though most of the time it takes nothing from anybody.
- **Sheets that open over a page** were built one by one. A press outside closed the LED screen builder and not the
  sheet beside it that puts the same screen in the venue.
- **Dates** were written by the phone's own formatter in 28 places, in five shapes. Nine of those read the moment in
  whatever zone the phone was set to, so a phone abroad could put a late evening on the day after.
- **The page's title at a desk** started 100, 106, 140, 144, 150, 157 or 158px from the top, depending on the screen.
  Eleven titles were drawn by their own screen inside its first card, in the body face.
- **A level of button with no rule.** About two dozen buttons carried the class `secondary`, which the stylesheet
  does not draw.

## Decision

1. **A word to press inside a sentence is a fingertip tall to hit on a phone, and the line it is in does not move.**
   Where the pointer is a finger, the word gets an unseen area that makes up the height to 44px, centred on it
   (`web/src/app.css`). A week's block and a quote group's name are 44px tall themselves, and the quick quote's cross
   is 44px where it was 36.
2. **Close is a button with a cross in the bar of a sheet or a viewer, and plain words anywhere else.** A fold's, a
   card's or a form's way out (Close, Cancel, a row's Dismiss) is words, which is ADR 0239's third level. An alert's
   own Dismiss and a form's Done stay buttons: each is the one thing to do there.
3. **A button that takes something away is drawn as a loss before it is pressed, and its question asks in the same
   tone.** Taking a photo off, turning a venue's link off, combining two people and signing someone out everywhere
   now are.
4. **A yes that takes nothing from anybody is not drawn as a loss.** Confirming a freelancer asks in the tone of a loss
   only when it closes somebody else's offer or the rate they asked for.
5. **A sheet closes on a press outside it, by one shared rule** (`web/src/veil.ts`): a press that both starts and ends
   on the veil, so text picked by a drag that runs off the sheet's edge does not close it. Everything that opens over
   a page is one of four kinds, and says which: a sheet (the veil closes it), a popover (a press outside closes it, its
   own way), a viewer (the whole screen, so there is no outside) or a dialog (it asks something, and stays until it is
   answered).
6. **A date is written in one place** (`shared/src/dates.ts`, with `dayLabel` for a day of work), in the day in
   Ireland whatever zone the phone is in, and built by hand so it reads the same on every phone. The shapes are a day
   of work ("Fri 3 Oct"), a date on a record ("3 Oct 2027"), a date in a heading or on paper ("3 October 2027") and a
   moment on a record ("3 Oct 2027, 14:05"). No screen asks the phone to write one.
7. **The page's title is in the page's own head, never in a card, and its line is one height at a desk** whether or
   not a button sits on it. So it starts at one height on an area's own screens, and at one other on the screens under
   them, where the trail is above it.
8. **The name `secondary` comes off the buttons that carried it.** They are ADR 0239's second level, the outline, which
   is what a button is with no name at all.
9. **A test holds these** (`shared/test/held-by-rule.test.ts`). It fails when a date is written by hand, when a button
   is given a level the stylesheet has no rule for, when something that opens over a page is added without saying how
   it closes, or when a layer, a gap, a corner, a colour or a text size is added as a plain number where a role
   belongs. Each of the last is a count of what the stylesheets held on 2 January 2027, which may go down and not up.

## Consequences

- A month in a date on a record is written as a day of work writes it: "30 Sep 2027" where the phone's own formatter
  wrote "30 Sept 2027".
- An application's note says when it will be deleted as "on Sat 3 Oct", the way every other day is said, where it said
  "on Saturday 3 October".
- "today at 09:05" and the like follow the day and the time in Ireland on a phone set to another zone, as every other
  day in the app already did.
- The three Bring in screens keep a title of their own, since the focus goes to it as each step opens, drawn as the
  page's head is. The crew list's step line is under its title: beside it, it had pushed the title to the far edge of
  a desk.
- On a phone the title's line stays the shorter height where it has no button. A phone's height is what is short.

## Left out

- **One shared Sheet part.** The fourteen things that open over a page hold different insides and open in different
  ways. What drifted was how they close, so that is what is shared and checked.
- **The "nothing here yet" lines written by hand.** They read and look as the shared part's do, so moving them changes
  nothing a person sees.
- **Home's chart columns, month blocks and map pins**, which are narrower than a fingertip. They are a chart's marks,
  each with a list beside it that says the same.
- **The picker's toggle**, 42px where 44 is the rule.
- **The trail on an area's first screens.** The title still sits lower on a screen under an area than on the area's
  own: the trail is what is above it, and it says where the screen is.
- **A person's page**, whose title sits beside their photo.
