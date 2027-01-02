# ADR 0386: The server's own work is done once, tried again when it was only held up, and asleep while nothing waits

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about reliability, the server's half).
- **Builds on:** [ADR 0345](0345-your-call-on-your-phone.md) (your call on your phone),
  [ADR 0098](0098-claude-drafts-quotes-from-the-mailbox.md) and
  [ADR 0364](0364-mail-waits-for-claude-and-reading-carries-on.md) (Claude reads the mailbox),
  [ADR 0097](0097-claudes-to-do-list.md) (the morning list), [ADR 0004](0004-backups.md) (backups),
  [ADR 0008](0008-calendar-sync.md) (the database is kept asleep when nobody is working),
  [ADR 0172](0172-watching-a-quote-email-for-a-week.md) (a quote's email watched for a week),
  [ADR 0125](0125-offers-go-on-whatsapp-by-themselves.md) (offers on WhatsApp),
  [ADR 0231](0231-combining-products-typed-in-twice.md) (combining products),
  [ADR 0285](0285-consumables.md) (consumables), [ADR 0302](0302-the-load-out-is-checked-on-the-crew-chiefs-link.md)
  (the load-out check), [ADR 0250](0250-rest-guard-on-crew-offers.md) (the rest guard) and
  [ADR 0280](0280-the-shortage-forecast.md) (the shortage forecast).

## Context

The audit's small findings about reliability were each a place where the server's own work, the work nobody presses
a button for, went wrong at an edge. None lost anything a person had typed. Nine are the server's, and are here;
the ones about what a phone or a second tab says and keeps follow in their own change.

- **A job put back to Quoted told its booked crew "You're off".** Their call's card on their phone was taken down with
  the words for a booking that has gone, which wasn't true: the job was waiting on the client. And when the job was
  confirmed again the same day, their call never came back, as a card once off stayed off.
- **During a deploy two servers run for a few seconds, and both could read one new enquiry.** Each asked Claude, each
  made a job and a draft quote. The morning list could be made twice the same way.
- **A backup cut off by a deploy could be lost for the night.** The server waited 25 seconds for a backup under way
  and kept answering for 5 first, which is the host's 30 seconds exactly, so the server could be killed in the moment
  it was writing down that the backup had stopped. The run then read as still going, and the new server, seeing one
  going, didn't start another. A night that failed four times also used up the retries of the night after.
- **A change that met a busy database was turned down for good**, with the words for a fault in the app, where the
  same change a few seconds later would have been made.
- **A crew call sent twice was refused as "This job already exists."**
- **Three timers asked the database something every minute for ever**: the watcher of quote emails, the sender of
  emails to people who applied, and the WhatsApp sender, which ran an update each minute even with WhatsApp not set
  up. The database is meant to sleep when nobody is working (ADR 0008), and it never did.
- **Combining two products left two things on the one that goes.** "Used up on jobs" and its level to order more at
  stayed on the hidden product, so the kept one stopped being a consumable. A van's load-out check that named the old
  product as short still named it. The list of places a product's id is kept was kept by hand, with no test. And
  Remove product, on a product another had been combined into, always failed with the words for a fault.
- **Kit on a job longer than 400 days read as free from day 401.** One part of a job is a year at most, but a job
  with parts far apart is longer, and the list of a hold's days stopped at 400.
- **The rest check was an hour out on the two nights the clocks change.** It took the finish from the next call by
  the clock: eleven hours by the clock is ten on the night the clocks go forward, and ten is eleven when they go back.

## Decision

1. **A job back to Quoted says "Not confirmed yet", and a call that comes back is told again.** A card is taken down
   for one of three reasons, each with its own words (`dayCardOffWords`): the job is off, the booking has gone, or,
   new, the job is back to Quoted with the booking still standing: "Not confirmed yet · Harbour Lights. The 07:30 call
   is off for now: the client hasn't said yes yet. Ring the office before you set out." A card that is off is looked
   at again on each change until its day is over. If the person is booked again with the call still
   ahead and nobody has arrived, it goes back up after the same settling wait as any change: "Back on: call 07:30 ·
   Harbour Lights", and the live card is shown again.
2. **One server at a time reads a conversation or makes the morning list.** A small table, `assistant_work`, holds
   who has a piece of work and until when (ten minutes). A server takes a conversation before it reads it; the other
   finds it taken and leaves it. The first thing written down once a job is made for an enquiry is that job's id, so
   a server that picks the work up after a stop carries on with that job: it adds the parts and the quote that are
   missing and makes no second job. Claude is asked again for that one conversation, which is the cost of not
   keeping its answer. The table holds ids only and is not in the download of everything.
3. **The backup's wait at a deploy ends before the host's, and a run left marked is made up.** The server waits 18
   seconds for a backup under way and answers for 8 at most first, so the two end four seconds inside the host's 30.
   A run still marked as going two minutes after a newer server started is an older server's, which is gone: it is
   marked as stopped by the restart, and the night's backup is made up two and a half minutes after a start. Each
   night starts its own count of retries.
4. **A change the database only held up is tried again.** Four answers from the database mean "not now" and nothing
   about the change itself (a lock not given in time, a statement that ran out of time, a deadlock, two changes that
   could not both be first). The push answers "busy" for those, as it does for the write lock, and the device sends
   the change again shortly. Three times for one change; the fourth is turned down as before, so one change that is
   held up every time can't keep everything behind it waiting.
5. **A call sent twice says "This call already exists."**
6. **The three timers wake for what is waiting, and not at all when nothing is.** The quote watcher looks when a
   quote is sent and then at the time its next email is due a look (five minutes in the first hour, half an hour in
   the first day, six hours after), with one timer; with no email in its week, nothing is set. The senders of
   applicants' emails and of WhatsApp are woken by each change, as before, and keep a one-minute timer only while a
   message is still queued.
7. **Combining products moves everything, and a test searches for what is left.** The kept product takes "used up on
   jobs" and its level when it has no setting of its own and is counted; the others' settings go, and devices are
   told both. A load-out check's short list names the kept product, with what was short of both added up. Two more
   places found by the new test follow: what the office said isn't an accessory, and the lines Claude drafted, kept to
   tell whether a quote is still as drafted. Another product's "not the same as" names the kept one.
   `PRODUCT_MOVED` and `PRODUCT_LEFT` list every column that says a product, and `combine-places.test.ts` asks the
   database for them all, as it does for people and jobs (ADR 0305), then combines a product that has a row in every
   place and searches every table and every device's copy for the old one: only its own line, which says what it is
   now, and the history may name it.
8. **A product others were combined into can't be removed, and says why**: their codes and records open it. It can
   be marked as added by mistake.
9. **A kit hold's days are listed for three years from today** (`MOST_HOLD_DAYS`, 1,100), in the stock view and the
   shortage forecast. Everything else that lists days keeps the stop at 400, where it guards against a year typed
   wrong.
10. **The rest between two days is the time that really passes**, from the moment of the finish to the moment of the
    call in Ireland (`irishMoment`). On a call's own days, where a night the clocks change is the short one, the line
    says so: "10 hours between on the night the clocks go forward".
11. **"Ended, not billed" says which jobs it lists**: those quoted from 1 January 2027, and those put in since with
    no quote.

## Left

- **Which jobs are followed for billing** stays as Colly decided on 23 December (ADR 0306): by the day the quote
  went. The audit asks for one look that every show this winter quoted before New Year is in the old system too.
- **The line under Margin by job** that said sub-hire wasn't counted was put right with the sum itself in 1.439.5
  (ADR 0370).
- **Claude's answer for a conversation isn't kept** between a stop and the next try. Keeping it would mean holding
  what an email said in another table; asking once more costs a few cent on the rare day a deploy lands mid-read.
- **Neon's weekly maintenance hour** (Sunday 02:00 to 03:00 UTC) is also the backup's hour. The hourly retries cover
  it, and now each night has its own.

## Consequences

- A new schema step in two modules: `assistant_work`, and an index on `day_cards` for the cards that are off.
- With no quote emailed in the last week, no applicant's email and no WhatsApp message waiting, the server asks the
  database nothing between changes, so it can sleep overnight and at weekends.
- A deploy's old server stops within 26 seconds of being told to, where it could take 30.
- A table made later with a column that says a product fails `combine-places.test.ts` until combining moves it.
- The rest check reads one hour shorter or longer than before on two nights a year, and the same on every other.
