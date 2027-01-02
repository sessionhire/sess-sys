# ADR 0345: Your call on your phone, two hours before

- **Status:** accepted; a job back to Quoted takes the card down as "Not confirmed yet", and a card that is off goes back up when the booking stands again before its call, by [ADR 0386](0386-done-once-tried-again-and-asleep-while-nothing-waits.md)
- **Date:** 30 December 2026
- **Asked for by:** Colly, 30 December 2026: "Build all this", of the plan to show today's job on the Lock Screen. This is its second step: an
  ordinary notification, on every phone and browser. The live card on iPhones and Android phones is the third, and says the same words at the
  same times.
- **Builds on:** [ADR 0344](0344-a-call-time-for-each-day.md) (a call time for each day),
  [ADR 0270](0270-notifications-on-android-and-in-browsers.md) (sending to phones and browsers) and
  [ADR 0312](0312-freelancers-sign-in-with-a-code.md) (freelancers signing in).

## Context

On the morning of a job people look for the same few things: when, where, and what's after. They are in an invite, a message or their page,
each some presses away. Phone notifications (ADR 0267) reached staff only, and only for work given to them.

## Decision

1. **One notification, two hours before the call**: "Call 07:30 · Harbour Lights", then the part and role, the venue, and what they're on next.
   Tapping it opens their call sheet. Once for each day of a booking.
2. **Only what's certain.** The person is confirmed, the client has said yes to the job, and the role has a call time. No call time, nothing
   sent. An offer, a held day or a job on hold sends nothing.
3. **One more if it changes.** A moved call says what it was ("Call 09:00 (was 07:30)"), a new venue says so, and a cancelled job or a place taken off
   them says that. A change is told once it has stood for 45 seconds, so a slip put right, or a job brought back with Undo, buzzes nobody.
   Nothing more is said once they've pressed I'm here, or two hours past the call.
4. **Its own switch, off to begin with**: Admin › Connections › Calls on phones. The switch for work given to staff was already on, and turning
   this on is a separate choice, because it reaches freelancers.
5. **Freelancers turn it on themselves**, on their own page, for the phone they're holding. Only when signed in with a code: a private link can be
   passed on, and what's sent to a phone would go with it. The phone is kept against that sign-in and forgotten when it ends. Staff get it
   wherever they already have notifications on.
6. **Freelancers' phones get only this.** The notifications for work given to staff still look up staff accounts alone.
7. **It never shows** a rate, a phone number, the client or who else is on: a Lock Screen is read by whoever picks the phone up. The job's name
   does show.
8. **The database isn't kept awake.** The server looks when something changes and sets one timer for the next thing due. With no phone to send to,
   nothing is kept.
9. **What was sent is kept** (`day_cards`): one line a person a day, so it's sent once however many servers run, and so a change can say what it was.
   It's in what a person is given when they ask for their data, and goes when they're erased.

## Left out

- A message the evening before: the call sheet does that.
- Telling the office who has it on. It could be read as a check on people.
- iPhone Safari in a tab, which can't show notifications: the page says to use the app.

## Consequences

- iPhones need Apple's key and Android phones Firebase's (ADR 0270). Browsers need nothing. The switch's card says which is missing.
- A role with no call time is silent, so the to-do list's line for a missing one (ADR 0344) matters more.
