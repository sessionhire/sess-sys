# ADR 0239: Three levels of button, a tone for a loss, and More for what is done once

- **Status:** accepted; where Close is a button and where it is words, which removals are drawn as a loss, and a yes that takes nothing not being one, are said by [ADR 0381](0381-the-same-thing-is-drawn-and-written-one-way.md)
- **Date:** 3 December 2026
- **Asked for by:** Colly, 3 December 2026, who read the [full audit](../progress.md) of that day and said to build its
  five steps in order. This is step 3, findings U3 and U4.
- **Builds on:** the Next dock holding a job page's one filled button ([ADR 0104](0104-stages-tasks-and-one-next-button.md)),
  the ghost button of 13 November 2026 (1.186.0), and the question that asks before a loss (act.tsx).
- **Changes:** the ghost button's colour. Colly asked on 13 November for a second choice to be a ghost in the brand's
  red, its words and its edge. It keeps its shape, its edge, its blur and its 44px; its ink and edge are now the
  plain ones. One rule in `web/src/app.css` puts the red back.

## Context

Every press on a screen was one of two things: the filled red, or an edge in the same red. Change on each of a job's
kit lines, Remove, Close, Cancel, Take the payment back and Pick kit all wore the red edge, so nothing said which
mattered, and a screen of them read as a screen of warnings. The red is also this app's "you". An item's page showed
Move, Change details, New label, Print label and Retire as five equals; a job showed "Cancel this job…" a thumb's
width from Change details. Material 3 and Apple's guidelines both grade a screen's buttons (one filled, then outlined
or tonal, then text) and keep a colour of its own for what destroys something, with rare actions behind an overflow.

## Decision

1. **Three levels.**
   - **Filled** (`primary`): the one thing to do next in a region. On a job's page that is still Next's, in the dock
     (ADR 0104), so a form opened there keeps a plain Save.
   - **Outline** (a plain button, and the ghost, `link`): anything else that does something. The ink and the control's
     own edge.
   - **Text** (`quiet`): the way out (Cancel, Close, Not now, Leave as is), a line's own action repeated down a list
     (Change, Remove, Take out), and showing more of a list. No edge, the secondary ink, still 44px to hit.
2. **A loss has its own tone.** What takes a whole record or a connection away (Remove kit, Remove package, Delete
   version…, Discard this count, Disconnect, Stop reading, Erase details…) is an outline in the burnt orange kept for
   bad (`link danger`), never the brand's red. The yes that cannot be undone is still the filled one in that tone. A
   line's own Remove, repeated down a list, stays text: fifty in orange would shout louder than the red did, and the
   question it opens carries the tone.
3. **Putting something away is not a loss.** Archive a person, Retire a vehicle or an item: each has its way back, so
   each is plain. The tone is for what is gone.
4. **Words inside a sentence stay a link**, in the link's colour, whatever level the button's class says.
5. **More.** What is done to a record once in its life, and what loses it, is under one button that says More, one
   press further than the everyday ones: on an item, New label and Retire; on a job, Cancel this job…; on a product,
   Combine with…, and Remove product or Added by mistake. A loss is last in it, in the bad tone. It is the design
   system's menu in its keys and states: Enter, Space or Down open it on the first item, Up on the last; Up and Down
   move and wrap; Home and End; a letter jumps; Escape closes and returns to the button; Tab or a press outside
   closes. It hangs from the button over what is under it, turns to the other edge where it would cross the screen's,
   and never scrolls in itself.
6. **An item's Print label leads and is filled** until one of its forms is open, when that form's button is. It is
   what an item's page is opened for while thousands of items are still to be labelled.

## Consequences

- Red on a screen now means two things only: the one thing to do next, and a link. The bad tone means a loss.
- Three presses are one press further away: New label, Retire and Cancel this job…, and a product's Combine with… and
  Remove. Each is done rarely. None is on the page until More is pressed, so the button says More in words, not three dots
  alone, and the browser tests press it first.
- Cancel is the same everywhere: words, beside whatever it cancels.
- Admin › Company still shows a filled Save on each of its nine cards. Each card is a region, so the rule holds, but
  the page reads as nine. Step 4 of the same audit makes that page a list of sections with one open at a time, which
  settles it; filling a Save only once its form has changed was looked at and left for then.
- The design system draws its ghost in the accent's ink. This app now departs from it there; the change is proposed
  to the system with this ADR's reasoning, for Colly to take or leave.
- Measured on the bench copy: the bad outline is 8.0:1 on a card in the dark and 5.4:1 in the light; a text button
  7.7:1 in the dark.
