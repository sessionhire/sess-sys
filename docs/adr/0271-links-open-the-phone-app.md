# ADR 0271: Links open the phone app

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026, after the review of what the web app, the iPhone app and the Android app
  each do: "Can you work on those two as well please?" (reading makers' barcodes in a browser, and links opening the
  app). In November Colly chose one app for staff and freelancers, with a freelancer's link opening in it and being
  remembered there ([ADR 0112](0112-the-phone-app.md)).

## Context

A link to the app (a job in a message, a freelancer's own link from the office) opened the phone's browser even on a
phone with the app installed. Staff were then signed out there, or in a second copy of the app with its own waiting
changes; a freelancer with the app had no way into it at all, since its only door is the staff sign-in.

A phone hands a web link to an app only when the address agrees: Apple and Google each fetch a file from a fixed place
at the address, naming the app that may have its links. Apple also wants the app's ID to be allowed "associated
domains"; Google checks the certificate the app is signed with, which for an app from Play is Google's own.

## Decision

1. **Which links.** The app itself (the address alone; the screen is the part after the #) and a freelancer's own page
   (`/f/…`). A client's quote, Apply, the privacy page, the lost-link page, calendar feeds and the API stay with the
   browser or whatever asked: clients and applicants don't have the app.
2. **The server answers for the address** (`server/src/app-links.ts`): `/.well-known/apple-app-site-association` names
   the iPhone app, and `/.well-known/assetlinks.json` names the Android app with the marks of its signing certificates,
   read from `ANDROID_APP_FINGERPRINTS` in Railway (SHA-256, commas between). The marks are public, not secrets. With
   none set, Android is told of no app and nothing changes there.
3. **The apps ask for the links**: the iPhone app by its associated-domains entitlement, which the TestFlight run turns
   on for the app ID once (`asc.mjs`); the Android app by a checked filter in its manifest. Both name
   `server.letissier.ie`, as `capacitor.config.ts` does: if the address changes, all three change together.
4. **The app's own page does the opening** (`web/src/native.ts`): told of the link, it goes to the screen named after
   the #, or opens the freelancer's page, which is the page the server draws for a browser, unchanged. Going back
   returns to the app. While a server-drawn page is showing there is nothing to tell, so the shell loads the app's own
   page again first (`SceneDelegate.swift`, `MainActivity.java`) and the link is opened from there, fresh.
5. **Remembered on the phone.** The freelancer's page last opened by its link is kept in the app's own storage on that
   phone, and the sign-in screen offers it as "Open my page", under the staff sign-in. Only in the app; a browser's
   sign-in screen is unchanged. The link is already the freelancer's key ([ADR 0002](0002-crew-booking-links.md)), and
   the second check ([ADR 0114](0114-freelancer-links-remember-phones.md)), when it is on, still applies inside the app.

## Consequences

- iPhones need the next TestFlight build; iOS reads the address's file when the app is installed or updated.
- Android needs the app's signing mark from Play Console (the App signing page) put in Railway as
  `ANDROID_APP_FINGERPRINTS`. Until then links open in the browser as before; on Android 11 and older the phone may
  ask which to use.
- A link typed into a browser, or followed inside a browser, stays in the browser: phones only hand over links tapped
  elsewhere.
- A phone that opened someone's freelancer link keeps offering it on the sign-in screen until another is opened or the
  app is removed.
- Not tried on a phone yet.
