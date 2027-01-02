# ADR 0252: A job's damage and loss statement for the client

- **Status:** accepted; the word "Statement" is in the darker red that reads on white, by [ADR 0385](0385-a-link-page-says-what-the-app-says-and-a-tap-lands-where-it-was-pressed.md)
- **Date:** 8 December 2026
- **Asked for by:** Colly, who on 8 December said yes to damage statements from the gap analysis of 6 December
  (gap 5, A3 on the work list): a note of what was damaged or lost on a job, to send the client.
- **Builds on:** faults and missing kit ([ADR 0018](0018-faults-missing-kit-and-repairs.md)), a product's value of one,
  the cost to replace it ([ADR 0197](0197-replacement-values-from-current-rms.md)), the quote's PDF
  ([ADR 0139](0139-a-quote-that-looks-like-the-company.md)).

## Context

Kit that comes back from a job damaged, or doesn't come back, is already reported on the pick list against the job,
and each product can hold what one costs to replace. Nothing put the two together for the client, so the office
wrote it up by hand, from the repair list, if at all. Every competitor we looked at sets damage and loss out against
the job; most also charge it.

Invoicing is paused until Colly says how it's done today, so this makes no invoice. On 8 December the live app held no
fault reports at all, so the first real one will start it off.

## Decision

1. **A Damage and loss card on the job's Kit tab**, drawn only once something on the job came back damaged or missing,
   and only for those who see money (directors and the office). It's worked out on each device from the job's faults
   and the products' values (`damageOf`, `shared/src/damage.ts`). Nothing is stored and no schema changes.
2. **What's on it.** Each report against the job, damage first then what's missing, oldest first: the item's number and
   product, or the product and how many for counted kit; where it stands in the client's words (Damaged, Damaged,
   repaired, Damaged beyond repair, Not returned, Lost); what's wrong or where it was last seen; and what one costs to
   replace times how many. A line with no value on the stock list says so and is counted apart rather than as nothing.
3. **Wrong reports come off.** Damage marked not faulty, and missing kit that was found, aren't the client's to hear
   about. An item reported missing twice is one loss, as the repair list counts it.
4. **The statement as a PDF** (`GET /api/jobs/:id/damage.pdf`, money only), drawn on the server as the quote's is: the
   brand's band, the logo, who it's for, the job and its dates, the lines under a shaded head, and the company along
   the foot of every page. The replacement value sits in the quote's grey panel, not the red its total has: in this step
   it's a record of what was lost or damaged, not a bill.

## Steps

1. The card and the statement (1.305.0, #553).
2. On each line, what to charge the client: the replacement value, an amount, or nothing, and VAT as a switch
   (1.306.0, #554); photos of the damage, printed on the statement (1.308.0, #556).
3. Emailing the statement to the client from operations@, behind a switch that stays off until launch (1.311.0).

## Step 2: what to charge

Colly, 8 December: "Yes an amount on each line". Each line charges what it costs to replace, an amount the office
types for the whole line (a repair, say), or nothing (wear and tear, or our own fault), and the statement adds them up.

1. **The office's choice is a money record** (`damageCharge`, table `damage_charges`, keyed by the fault's id), with
   the quotes' records ([ADR 0042](0042-quotes-prices-and-a-money-view.md)): only the roles that see money are sent it, and only they can set
   it (`damage.charge`). No row is the default; setting it back to the usual deletes the row.
2. **Defaults.** Kit lost, or damaged beyond repair, is charged at what it costs to replace. Damage still being seen to
   has nothing decided: it may be wear and tear, or a repair whose cost isn't known yet. Rather than charge it at
   nothing by default, which would send a statement that quietly lets it go, the card says "To decide" and the
   statement "To be confirmed", and neither is in the total.
3. **A value the stock list doesn't have** is charged as nothing until it has one, and said the same way: "No value"
   on the card, "To be confirmed" on the statement.
4. **The statement** gains a Charge column beside the replacement value, and its total is in the brand's red, as the
   quote's is: what the client is asked to pay. It still makes no invoice.
5. **On the card**, each line has a Change in words, opening the three choices in place, with the value it would
   charge beside the first; the figure says what the charges come to and how many lines are still to price.
6. **VAT is a switch on each job's statement** (Colly, 8 December: "Have VAT be toggleable"), kept as a money record
   too (`damageStatement`, table `damage_statements`, keyed by the job; set with `damage.vat`). Off unless turned on,
   because a charge for loss or damage is often compensation, outside VAT, and the accountant says which; the
   statement then says "with no VAT added". On, VAT is added at the standard 23% on what the charges come to, to the
   cent, and the statement shows the charges before VAT, the VAT, and "Total with VAT" in red. One rate for the
   whole statement, not one a line: the lines are one kind of charge, and a choice per line would be a choice nobody
   makes.

## Step 2: photos of the damage

A photo shows the client what came back, where a line of words can be argued with.

1. **They're the job's photos, kept as the show's are** ([ADR 0182](0182-photos-of-jobs.md)): made smaller on the phone
   with a small copy, sent with signal in one request, kept in the storage bucket, read only through the server. The
   one difference is the fault they show (`job_photos.fault_id`, sent as `faultId`), so there's no second way of
   keeping photos.
2. **Never among the show's.** The job's Photos tab, Jobs › Photos and the tags leave them out: a dented grille isn't
   what the next client is shown. They're shown with the fault, on the job's Damage and loss card under its line and on
   the fault on the kit's own page, and open whole as any photo does.
3. **Only of a fault reported on a job**, as the statement is the job's; the server turns down a photo whose fault isn't
   on the job it's sent for. A fault reported outside a job has none for now.
4. **Who:** anyone who puts photos up (the `photos` ability, all staff), so the warehouse can take them as kit comes
   back, though only the office sees the statement.
5. **On the statement**, under the charges, three to a row with what each shows under it, from their small copies so
   the PDF stays small enough to email; at most 24. Photos of a report taken off the statement (not faulty, found)
   are left off with it.
6. "Add a photo" is in words under each line, as a line's Change is.

## Step 3: emailing the statement

The office sends the statement to the client from operations@, as a quote goes ([ADR 0101](0101-sending-a-quote-to-the-client-by-email.md)),
so the client's reply comes back where Claude reads.

1. **Its own switch, off.** Admin › Connections › The operations mailbox has "Send damage statements by email from
   operations@" under the quote's, offered once the mailbox can send, and off until the office turns it on, as every
   way the app reaches anyone outside is ([ADR 0048](0048-messages-to-crew-off-until-said.md)). Until then the card is
   as it was: Download the statement. It's a switch of its own because a statement asks a client for money they
   didn't agree to on a quote; the office may want quotes going before statements do.
2. **Email the statement** is the card's filled button once it's on, with Download beside it in outline. It opens a
   compose box filled in from the job: the client's contacts that have an address, a subject with the job, and a
   message that says what came back and what's asked in all. The office reads it over, changes what it likes, and
   presses Send. It goes from operations@, the statement as a PDF attached, replies to whoever sent it and to
   operations@, and a copy to the sender unless they untick it.
3. **Never half priced.** While a line of damage has no charge decided, or a line is charged at a value the stock list
   doesn't have, Send is turned down and the box says which, since the client would be asked for a total that isn't
   the total. The server checks again as it sends.
4. **One press, one email.** Each compose box has its own key; pressed again after a lost signal, the server answers
   with what that press made, or that it's still going, and never sends twice.
5. **What went is kept.** The card says when it was last emailed, by whom and to whom (on the statement, which every
   office device has), and each email is kept on the server with the PDF that went in it (`damage_emails`, left out of
   the spreadsheet export as the quote's PDFs are). The history says it, to those who see money.
6. **Plain text, not the quote's laid-out email.** The message is the one typed, with the PDF; the quote's layout with
   the logo and summary ([ADR 0187](0187-the-quote-email-laid-out.md)) is for a document the client chooses to accept.

## Left open

- A report still waiting to sync on one device is on its card but not yet on the statement, which the server draws; the
  card says so.
- Whether VAT applies to a given job's charges is the office's call each time, with the accountant; the app only adds
  it when told.
- Pick list reports (on the phone as kit comes back) don't offer a photo yet: the photo is added on the fault after,
  with signal. If the warehouse asks for it at the scan, it goes there.
- A bounce or a reply to the statement's email isn't watched for as a quote's is (ADR 0172): the reply lands in
  operations@ and with whoever sent it. If the office wants it on the card, it goes there.
- Values come from the stock list as they are now, not as they were on the day: a value changed later changes the
  statement.
