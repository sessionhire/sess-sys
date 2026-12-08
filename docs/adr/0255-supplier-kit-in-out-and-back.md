# ADR 0255: Their kit in, out with the job, and back to them, the third step of sub-hire

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, as step 3 of the four chosen on 8 December: book supplier kit in at the warehouse, show it
  on the pick list marked as the supplier's, out and back with the job, then "Back to the supplier" noting anything
  short or damaged.
- **Builds on:** orders to suppliers ([ADR 0254](0254-orders-to-suppliers.md)), pick lists and kit out and back
  ([ADR 0017](0017-pick-lists-and-scanning-out-and-in.md)).

## Context

Colly said sub-hired kit usually comes to our warehouse first and goes out with our own kit. Until now the pick list
left subhired kit out altogether (it lists what the job needs from our own), so nothing said whether the supplier's
kit had arrived, whether it all went to the show and came back, or what went back to them short or damaged.

Their kit carries their labels, not ours, and isn't in our stock list, so it can't be scanned or counted as ours is.

## Decision

1. **Counts on the order, product by product.** Each order keeps, for each product on it, how many came in from them,
   went out with the job, came back from it, and went back to them, with how many of those were damaged and a note
   (`subhire_orders.got`, sub-hire migration 3). They travel with the order, so every device that sees the order sees
   where its kit is. Changing the order's lines leaves the counts alone.
2. **One command, all told.** `subhireOrder.count` says, for one stage, how many of each product named, all told, not
   how many more: saying it twice changes nothing, and Undo says the number before. The same rules run on the phone
   and the server (`countAfter`): never more out than came in, more back than went out, or more back to them than
   came in; nothing counted on a cancelled order. It needs `stock`, as scanning kit out and back does.
3. **Book in from the job's Kit tab or the pick list.** The Sub-hire card's **Book in** fills each line with what was
   ordered, so a delivery that's all there is one press; one short is a number changed, and the card says what's
   short. Once confirmed and not in, Book in is the one next thing on the card.
4. **On the pick list, marked as theirs.** Below our own kit, "Hired in from Murt Hire · PO 0001" lists each product
   with the supplier's name on it and how many of those in are out; **Count out 7** sends the rest in one press, and
   coming back, **Count back all 7**. Our own totals stay our own: the pick list's count says what the job needs from
   our kit, as before. Something out with the job opens Coming back, as our own kit does.
5. **Back to the supplier.** Once in, the card offers **Back to the supplier**: each product filled with what came back
   from the job and what never went out, with how many are damaged and a note. It's the one next thing once
   everything that went out is back. The card then says it's all back to them, or what's short, not back from the job,
   or damaged, so the office can take it up with them. The app tells them nothing.
6. **Kit with us holds the order.** An order whose kit has come in can't be taken away, or cancelled while any of it
   hasn't gone back to them, saying how many.

## Consequences

- The fourth step, Stock › Sub-hire, can read what's due in, out, due back and late from the same counts.
- A product combined into another takes its counts with it, added up, the notes kept one after the other.
- Kit lost at the show is what went out less what came back; it isn't reported as one of our faults, as it isn't ours.
