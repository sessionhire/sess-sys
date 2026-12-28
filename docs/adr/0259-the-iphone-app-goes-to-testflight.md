# ADR 0259: The iPhone app goes to TestFlight from GitHub

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, 8 December 2026, once the company's Apple
  developer account and an App Store Connect API key ("Session Hire GitHub
  builds", App Manager) were in the repository's secrets
- **Builds on:** [ADR 0112](0112-the-phone-app.md)

## Context

ADR 0112's shell built only for the simulator, unsigned. To put it on a
phone it has to be signed by the company's Apple account and uploaded to
App Store Connect, from which TestFlight installs it. iPhone builds need a
Mac; GitHub's Mac runners are one, and the API key lets a run do what a
person would otherwise press in the developer website.

The usual ways to sign on a CI machine keep a certificate's private key
somewhere: in a second repository (fastlane match), or in more secrets.
Apple's cloud signing keeps it at Apple, but wants an Admin key.

## Decision

1. **`.github/workflows/testflight.yml`** signs and uploads on a GitHub
   Mac whenever the shell (`app/`) changes on main, and by hand from
   Actions › iPhone app to TestFlight › Run workflow. A change to the web
   app doesn't need it: the app opens the live web app.
2. **A certificate for each run, revoked at its end.** The run makes a
   private key on the runner, asks the API for an Apple Distribution
   certificate and an App Store profile for it
   (`app/ios/scripts/asc.mjs`), signs, uploads, then deletes the profile
   and revokes the certificate, whether the run worked or not. No private
   key is kept anywhere, the only secrets are the API key's three, and the
   team's limit on certificates is never reached. An uploaded build stays
   installable after its certificate is revoked.
3. **The app ID is registered by the run** (`com.sessionhire.app`) the
   first time. **The app's record in App Store Connect is made by a
   person**, once, as Apple's API can't: the run stops and says what to
   press if it's missing.
4. **Version and build.** TestFlight shows the app's own version (the
   changelog's top entry) and a build number from the run's number, which
   only goes up.
5. **No questions at upload.** The app says it uses no encryption beyond
   the phone's own (`ITSAppUsesNonExemptEncryption` is false: it talks
   to the server over HTTPS only), so TestFlight doesn't stop each build
   to ask. It asks for a 64-bit phone, as all are.

6. **Xcode 27, on GitHub's `xcode-27` runner** (added 28 December 2026).
   From April 2027 Apple takes only uploads built with the iOS 27 SDK or
   later (its notice ITMS-90725). `scripts/pick-xcode.sh` picks the newest
   finished Xcode 27 there, never a beta or release candidate, for this
   workflow and for the pull request checks in `app.yml`. Those also open
   the app, less its barcode scanner, on a simulated iPhone with iOS 27, which closes an app that
   isn't put together its way, and check that nothing in it needs a library
   that older iPhones haven't got.

## Consequences

- Internal testers (people on the company's App Store Connect team) get
  each build in TestFlight once Apple has processed it, with no review.
  Testers outside the team, and the App Store, need Apple's review and
  the store listing, the demo account and screenshots: ADR 0112's next
  part.
- Google Play's testing track follows the same way once the company's
  Google account exists.
