# ADR 0346: The live card on the Lock Screen

- **Status:** accepted; the app’s own link is read as written and as the address it makes, which must be the person’s own page, by [ADR 0388](0388-every-way-in-says-who-it-is-for.md)
- **Date:** 30 December 2026
- **Asked for by:** Colly, 30 December 2026: "Build all this", of the plan to show today's job on the Lock Screen. This is its third step.
- **Builds on:** [ADR 0345](0345-your-call-on-your-phone.md) (when a call is sent, to whom, and the switch),
  [ADR 0259](0259-the-iphone-app-goes-to-testflight.md) (signing the iPhone app) and
  [ADR 0270](0270-notifications-on-android-and-in-browsers.md) (sending to Android).

## Context

A notification is read once and then lost under the next one. On the way to a job the same few things are looked for again: the time, the place,
the way there. iPhones have Live Activities and Android 16 has Live Updates for this: one card, kept on the Lock Screen and put right from the server.

## Decision

1. **The same call, kept there.** On a phone whose app can draw it, the card goes up in place of the notification: same moment, same words, same
   switch. Everywhere else the notification comes as before.
2. **It follows the job.** Call time, job, venue, Directions and what's next, before the call. Once they press I'm here: on site since when, about when
   it finishes, and what's next. It goes an hour after that, or two hours past a call nobody answered. A cancelled job says so, and goes within
   the hour.
3. **One buzz for news, none for the rest.** A moved call or venue buzzes once. Being there, and a change to what's next, are put right quietly.
4. **Swiped away, it isn't put back.** A moved call still reaches them, as an ordinary notification: not being told would cost them the morning.
5. **The words are the server's** (`dayCardFace`, `shared/src/day-card.ts`). The apps only draw them, so a change to the wording needs no new app. A test
   holds the names the server sends to the ones each app reads.
6. **iPhone:** a small extension (`app/ios/App/CallCard`) draws it. The app gives the server the token a card is started by. When one goes up the phone
   wakes the app for a moment, and it says which token changes that card (`POST /api/push/card`). Nobody is signed in then, so a random key that
   came with the card lets it, and lets it do only that; the server keeps the key's hash.
7. **Android:** the server sends the words alone and the app draws the notification (`CallCards.java`), as a Live Update where the phone allows it and
   an ordinary one where not. The phone takes it down itself when it's over.
8. **It goes with the sign-in.** Signing out, turning it off, or the office's switch going off takes down any card that's up (`live_cards`).

## Left out

- I'm here on the Lock Screen itself, and a Home Screen widget. Both were set aside as later in the plan.
- A countdown or a progress bar. The time they need is the call's, and a bar would claim to know how far off they are.
- A picture or the brand's colour on the card: the phone's own type and greys stay readable over any wallpaper.

## Consequences

- Both apps need a new build, and TestFlight's makes a second app ID, `com.sessionhire.app.callcard`, with a profile of its own each run.
- Live Activities need iOS 17.2 to be started from the server. Live Updates need Android 16, and a person can turn either off for the app.
- An iPhone out of signal when a card should go keeps it until the app is next opened, or Apple clears it. By then the card says when it was
  last updated.
- A name in the card can be added but not renamed while an app that reads it is on anyone's phone.
