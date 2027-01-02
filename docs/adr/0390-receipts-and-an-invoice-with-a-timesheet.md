# ADR 0390: Receipts and an invoice go with the timesheet

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "Work on all of these", of the first five gaps in the review of competitors of
  1 January 2027. This is the first.
- **Builds on:** [ADR 0022](0022-timesheets.md) (timesheets from the link), [ADR 0029](0029-documents.md) (files
  sent from the link), [ADR 0062](0062-what-crew-and-freelancers-read-of-other-people.md) (who reads amounts), [ADR 0090](0090-timesheets-off-until-used.md)
  (timesheets are off until the office turns them on).
- **Changes:** ADR 0022's "ready-made freelancer invoices", which the app would have written for them. They send their own.

## Context

A freelancer's timesheet says "Parking €15" and the receipt comes by WhatsApp, or not at all. Their invoice comes by
email to whoever they know. Accounts' stated trouble is getting supplier invoices signed off, and a freelancer's is the
one the app already holds the other half of: the days, the rate and the extras, approved by somebody.

## Decision

1. **Both are kept with the booking's timesheet** and travel as part of it, so whoever isn't sent its amounts isn't sent
   them either. Each is a file in the same storage as documents, a PDF or a photo up to 10 MB.
2. **Receipts go in once the timesheet has been sent**, up to five at a time and twenty in all, until it's paid. They can
   be taken off from the link until the office approves it.
3. **The invoice goes in once the timesheet is approved.** The page says the amount to make it out for, before VAT, and
   the company's name, address and VAT number as Admin has them. There is one; a corrected one takes its place until it's
   paid. One still to come can follow a payment, as accounts need it either way.
4. **They type what it comes to before VAT, and its number if it has one.** The app holds that against what was approved.
   It doesn't read the invoice, and a total that differs is let through and said: it's for a person to settle.
5. **The office sees it where it decides.** Receipts are above the extras being checked. Under Money › Owed each row says
   "Invoice 0042 for €678, as approved", or the difference in amber, or "No invoice yet", and opens it. Mark paid is never
   held back by one that's missing.
6. **The office can add or remove either until it's paid**, for what came by email. Both are in the history.
7. **The accountant's file of freelancers' costs** gets two columns, at its end so that nothing that reads it by place
   breaks: the invoice's number, and what it comes to before VAT.
8. **Erasing a person** keeps both while the timesheet and the name are kept for Revenue, and deletes the files when the
   name goes.

There is no switch of its own. It goes with timesheets, which are off until the office turns them on.

## Design

- **Job:** on the link, get paid for the extras and the days. On Money, pay the right amount.
- **For:** Goal Gradient: the invoice is the one thing left to do once approved, and its card comes first. Time Scarcity:
  receipts are photographed on the phone they're already holding. Loss Aversion: an amount that differs is seen before the
  money goes, and not after.
- **Heuristics:** error prevention (the amount to put on it is given before it's asked for); visibility of status (each row
  says where its invoice is); recovery (a refusal keeps the number and the total typed; the file has to be chosen again,
  as no browser lets a page put it back). Open 2: on the link a receipt is "Receipt 1", not what it was for.
- **Departures:** none.
- **Learnings:** a form on a page with no script says which form it is in its address, not in a hidden field, so that a send
  refused before it's read is still answered in the right place.

## Consequences

- A new table, `timesheet_papers`, in the export without its files, as documents are.
- Invoices from suppliers other than freelancers, and purchase order numbers, stay in the plan for Sage.
