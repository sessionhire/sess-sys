# ADR 0268: A person's own invite names their rate

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026. Looking at the Offer form: "note the rate that will be mailed to the crew".
  Told the invite never names one, and asked whether it should: "yes it should".

## Context

A freelancer offered a call gets a calendar invite of their own for each day ([ADR 0009](0009-crew-invites.md), their own
copy since 1.163.0). Its first line asks them; its second pointed at their page: "Your rate and the details are on your
page, where you can answer too". The rate itself was left out on purpose. The crew offers audit of 12 November 2026
(finding 10, question 5) recommended that, because each person's copies sit on the connected account's own calendar,
where anyone with that calendar open in Google would read it, and the question was left for Colly
([ADR 0150](0150-hold-means-hold-the-day.md)).

A Yes on the invite is a full acceptance. So a freelancer could say yes to a day without having read what it pays, and
the office, setting a grade and rate per person since [ADR 0266](0266-grade-and-rate-per-person-on-an-offer.md),
expected the email to carry what they had just set.

## Decision

1. **The second line of a freelancer's own copy names the offer's rate.** Asked: "The rate offered is €300 a day. The
   details are on your page, where you can answer too: (link)". Once they have said yes, or are booked: "Your rate is
   €300 a day. The call sheet and the details are on your page: (link)". A day to answer by still comes first.
2. **It is the offer's own rate**, the one their page shows: the call's, the grade's, their own or the one typed on the
   Offer form, at its share on a travel or warehouse day ([ADR 0174](0174-travel-and-warehouse-days.md)).
3. **Where there is none to name, the line is as before.** A rate still to agree points at their page for it. A rate they
   asked for that is with the office names none: nothing is agreed. Staff are paid through payroll, and theirs names none.
4. **Only on their own copy.** The day's shared event, and the day's sheet under these lines, stay names only: no rates,
   no phone numbers.
5. **The Offer form says so.** Where an invite goes to a freelancer: "The calendar invite names the rate above, and their
   page shows it too."

## Consequences

- Anyone who can open the connected account's calendar in Google can read each freelancer's rate on their copy of a day.
  That is the cost the audit named, and it is accepted: the people with that calendar are the office.
- It is description, so a change of rate is never emailed by itself (ADR 0009): the copy is rewritten quietly, and the
  person hears of a new rate the ways they did before.
- Invites already out for days still to come are rewritten with the rate the next time the calendar is written. Nobody
  is emailed by that.
- WhatsApp offers named the rate already; nothing changes there.
