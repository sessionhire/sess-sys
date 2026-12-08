# ADR 0260: Crew are asked again when their days move

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, 8 December 2026, who moved a show at Vicar
  Street a day with themselves already on it: the app moved the crew and
  sent the calendar invite for the new day, but the role still said
  Filled and the person Hold the day. "Moving by a few hours is probably
  okay, but by a day or more needs to be reconfirmed." Colly chose
  "Everyone on it, for every day" over asking only about the days that
  were new.
- **Builds on:** [ADR 0152](0152-a-yes-counts-for-its-own-day.md) (a Yes
  counts for its own day), [ADR 0157](0157-own-invites-for-jobs-brought-in.md)
  (asked again after a No, a person's own copy goes out afresh) and
  [ADR 0159](0159-a-crew-call-keeps-to-its-phase.md) (a call keeps to its
  phase, and moves with it).
- **Changes:** how a call's change of days treats people who had answered
  (`changeCall`): until now anyone booked, or who'd said yes, kept their
  answer on whatever days the call moved to, unless they were marked away
  or on another job those days.

## Context

A yes is an answer about particular days. Moving a phase with its crew,
or changing a call's days, carried that answer to days nobody had been
asked about, so the call read as filled and their invite and page said
booked, or Hold the day, for a day they may not be free.

A move of a few hours is a change of call time: phases and calls are
kept in whole days. That already keeps everyone as they are and tells
them the new time (ADR 0154), which is what Colly wants.

## Decision

1. **A day new to someone who'd answered asks them again.** When a
   call's days change, anyone who'd said yes, was booked or picked to
   hold the day, or asked for a rate, and who is now given a day they
   never answered for, goes back to asked for every day they now have
   (`askedAgainFor`): no answer, no rate asked for, nothing noted. The
   call needs crew again on those days. Their rate stays the one they
   agreed. Days that only go (a phase cut short) keep everyone as they
   are, as before.
2. **Both ways a call's days change**: moving a phase with its crew, and
   a call's own Change form.
3. **Their own invite asks afresh.** The day a call moved is kept on the
   offer (`offers.asked_again_at`, cleared by their next answer). A
   person's own copy of a day they'd said Yes to in Google before the
   move comes off quietly and a new one goes, as after a No (ADR 0157),
   so their old Yes doesn't stand on it and Google asks them again. A day
   new to them gets its invitation as it always did; a day gone, its
   cancellation.
4. **The office is told before and after.** The question before Move
   them names who will be asked again; the panel after says "Phase moved,
   crew asked again" and that their links ask each of them for a yes or
   no. The office's message for them asks "Can you do the new days?".
   The history says the phase moved "with its crew, asked again for the
   new days".
5. **Nothing else is sent.** No WhatsApp follows (messages are off until
   launch); what Google sends is the invites for the new days, as before.

## Consequences

- A booked person on a moved job has to say yes again, on their page or
  invite, before the office can confirm them.
- Someone marked away, or booked elsewhere, on a new day still stops the
  move by name, as before: asking them for that day would need the same
  override as a new offer.
- People told the call was filled before the move stay closed; the office
  can ask them again from the call.
- Jobs moved before this change keep their crew as they were: Release and
  Offer asks them again.
