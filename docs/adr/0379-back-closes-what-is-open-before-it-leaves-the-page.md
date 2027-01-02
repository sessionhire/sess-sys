# ADR 0379: Back closes what is open before it leaves the page

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 24, Back with something open).
- **Builds on:** [ADR 0321](0321-documents-open-in-the-app.md) and
  [ADR 0331](0331-a-3d-plan-is-moved-on-the-whole-screen-on-a-phone.md) (the Android app's back button puts a document
  or a whole-screen plan away), the design system's navigation rule "Back closes things before it navigates", and
  [ADR 0380](0380-a-form-keeps-what-is-typed-until-it-is-saved.md) (what is typed is kept, so closing loses nothing).

## Context

Fourteen things open over a page as a sheet: the search, the LED screen builder, a quote line's product page, a new
product from a quote, a quick quote, deleting a quote, a job's photos, a product's photo, a document, a report's
screenshots, a screen in a room, the desk shortcuts, and a plan or a 3D view on the whole screen. The browser's Back, a
phone's back gesture and the iPhone's swipe from the edge knew nothing of any of them. With the LED screen builder open
and its sizes typed in, Back left the quote for the Jobs list. Only the Android app's own button knew, and only of two
of the fourteen, by name.

The design system has had the rule since its navigation page was written: Back closes the thing that is open, and only
then leaves the page.

## Decision

1. **One place answers Back for everything that opens over the page** (`web/src/back.ts`). It watches for any dialog
   opened as a sheet, so none of the fourteen says anything of its own, and a fifteenth needs nothing.
2. **An open sheet is a step of the browser's history**, at the same address as the page it is over. Back from it lands
   on the page, and the sheet is closed as Escape would close it: it is asked, so a sheet that is busy saving and says
   no to Escape says no to Back as well.
3. **A sheet closed any other way takes its step away again.** Its Close, Escape, a press outside it or a save steps
   back off the sheet's step, so the next Back leaves the page in one press, as it always did.
4. **One sheet over another closes one at a time**, the last opened first. A sheet that opens as another shuts takes
   over its step rather than adding one.
5. **Going somewhere from inside a sheet closes it.** The search's results, "Full page" on a product's sheet and a new
   quick quote all move to another page: the sheet was over the page that was left. Back from there comes to the page
   the sheet was over, in one press, without the sheet.
6. **A step left with no sheet on it is never a press that does nothing.** Coming back onto one (Back after a move out
   of a sheet, Forward after Back closed one) carries on in the direction of travel. A page loaded again with a sheet up
   opens without it, on the page's own step.
7. **The Android app's back button asks the same place** whether anything is open, in place of its list of two.
8. **At a desk as on a phone.** Back is the same key in both, and a sheet at a desk covers the page the same way.

## Consequences

- **Opening a sheet drops the browser's Forward.** A new step of history always does. Somebody who went Back from a job
  to the list, then opened the search, can no longer go Forward to the job. It is the cost of the method, and the same
  as following any link.
- Forward onto a sheet that Back closed does not open it again. The page stays as it is.
- A sheet keeps or loses what is typed in it exactly as its own Close does. The LED screen builder keeps its answers
  (ADR 0380); a quick quote's few boxes are gone, as they are on Escape.
- The place a page was scrolled to (`places.ts`) is carried onto the sheet's step, so closing by Back does not move the
  page.
- Nothing else in the app listens for the browser's Back, so there is one answer and no order to get wrong.

## Left out

- **Asking before a sheet closes with something typed in it.** The audit's fix names it. Keeping the typing (ADR 0380)
  does the same job without a question at every Back, and Loss Aversion is met by the words still being there. The
  short sheets that keep nothing are the ones where retyping is a few seconds.
- **A fold that opens in the page** (New job, a job's Edit) is not a sheet, and Back leaves the page with it open. What
  was typed in it is kept and the fold opens again on return (ADR 0380).
- **A sheet with an address of its own**, so a link could open the page with its sheet up. No sheet here is worth
  sending anybody.
