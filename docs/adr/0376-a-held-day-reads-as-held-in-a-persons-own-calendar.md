# ADR 0376: A day that is only held reads as held in a person's own calendar

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 30).
- **Amends:** [ADR 0150](0150-hold-means-hold-the-day.md) (HOLD is said wherever a person reads where they stand) and
  [ADR 0012](0012-personal-calendar-feeds.md) (what a person's own calendar feed shows).

## Context

While the client has not said yes to a job, the people picked for it are asked to hold the day: their page, the invite
and the office's sheet all say "Hold the day" in place of Booked (ADR 0150). The feed a person adds to their own
calendar did not. It showed the job by name on those days exactly as it shows a booked one, and once the office had
confirmed the person it was marked as a firm event. The feed is where most people look to see what they are doing, so
the one place that read firmest was the one with the least behind it.

## Decision

1. **The title starts "Hold the day:".** In the feed, a day on a job the client has not agreed is titled "Hold the day:
   Job name", so it reads as held in a month view without opening it.
2. **The first line under it says what that means**, in the shared words used on their page: the client hasn't said
   yes yet, please keep it free, nothing is booked until they do.
3. **It is marked tentative** for as long as it is held, whether or not the office has confirmed the person, so
   calendars that draw tentative events differently do.
4. **It firms up by itself.** When the client says yes the feed is rebuilt: the title loses "Hold the day:", the line
   goes, and a confirmed person's event is marked firm.
5. **Two small things while there.** "Your days" in an event are written as their page writes days ("Mon 22 Mar to Tue
   23 Mar") rather than as bare dates, and the last line no longer says the page is reached from the link the office
   sent, since people also sign in with a code.

## Consequences

- Building the feeds takes one more read: which of the jobs in them the client has yet to agree.
- A calendar app fetches a feed on its own timetable, often hours apart, so a day can read held for a while after it is
  booked. The person's page is right at once, and the feed's last line points to it.

## Left out

- Changing the invites the office's calendar sends. Those already say HOLD (ADR 0150).
