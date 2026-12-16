# ADR 0303: The app offers the demo copy to anyone without an account

- **Status:** accepted
- **Date:** 16 December 2026
- **Asked for by:** Colly, 16 December 2026: "Yes please" to preparing the iPhone and Android apps for App Store and
  Google Play review, starting with a way in for the stores' reviewers.
- **Builds on:** the demo copy behind a passcode (PR #61), the phone app (ADR 0112), staff sign-in (ADR 0003,
  ADR 0052, ADR 0226) and freelancers' links (ADR 0114).

## Context

Apple and Google both need a working sign-in to review an app. Staff come in with Google only, through the company's
Workspace or an address on their page on Crew, and freelancers through their own links. A reviewer has neither.

Giving a reviewer an account on the live app would show them real jobs, clients and crew, and anything they pressed
could reach the real Google Calendar, the operations mailbox, crew's phones or WhatsApp: calendar writing, crew
invites and quote email are on in live. A role or a switch that held a reviewer back would be one more thing to get
right in code that is otherwise production, and one mistake from a real email.

There is already a copy of the app that can't do any of that: the demo service on Railway, with its own database of
made-up data, a shared passcode, and none of the live app's keys (no Google, mail, push, WhatsApp or Claude).

## Decision

1. **The way in for a reviewer is the demo copy**, at `https://shdemo.letissier.ie`, not an account on the live app.
   It is safe by what it lacks, not by a rule in the live app's code: no key to send with, no real data to show.
2. **The app's sign-in screen offers it**, in the app only, after the Google button and a freelancer's own page, in
   words: "No Session Hire account? Look round the demo". A browser at the live address doesn't show it.
3. **The demo's passcode screen leads back**, in the app only: "Back to Session Hire sign-in".
4. **The app's shell lets the page go there**: `allowNavigation` in `app/capacitor.config.ts` and `WKAppBoundDomains`
   in the iPhone app's `Info.plist` both name the demo's address, as `web/src/native.ts` does.
5. **The reviewer's notes give the passcode**, in App Store Connect's App Review Information and Play Console's App
   access, never in the repository.

## What the office has to do

- Point the demo service on Railway at `sessionhire/sess-sys` (it still follows the repository's old address, so it
  stopped at 1.62.0 on 29 October) and let it deploy.
- Give it a passcode of 12 characters or more for the stores, and fill it with made-up data after Start fresh.
- Keep the demo service free of the live app's variables: only `DATA_DIR`, `DOCUMENTS_DIR` and `DEMO_PASSCODE`.

## Consequences

- Reviewers see every screen with made-up jobs, kit and crew, and nothing they do leaves the demo.
- Anyone with the app and the passcode sees the demo; without the passcode it shows nothing.
- If the demo's address changes, the three places in point 4 change with it, and the apps need new builds.
- The demo sleeps when nobody uses it; the first visit after a quiet spell takes a few seconds to wake it.
