# ADR 0270: Notifications on Android and in browsers

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: "Are there any other keys now for push notifications on android too?",
  "Yes. And in future please develop functionality for iOS and android together", then "And the web app too".

## Context

[ADR 0267](0267-phone-notifications-when-a-stage-is-given.md) sends "Yours now: Quoting on Harbour Lights" to the iPhone
app when a job's stage is given to a member of staff, behind a switch that stays off until launch. The Android app
([ADR 0112](0112-the-phone-app.md)) and the app in a browser had no way to be told. Colly's rule from now on is that a
feature for the apps comes to iPhone, Android and the web app together.

Android apps are sent notifications through Google's Firebase Cloud Messaging, which needs a Firebase project: a
settings file built into the app (`google-services.json`) and a service-account key for the server. Browsers are sent
them through their own push service (Chrome's, Firefox's, Safari's, Windows'), by the standard Web Push protocol: the
server signs with a key of its own (VAPID, RFC 8292) and writes each message so only that browser can read it
(RFC 8291).

## Decision

1. **The same hand-over, the same words, the same switch.** Nothing about what is sent or when changes from ADR 0267:
   once per hand-over after it settles, never to the giver, nothing while Admin › Connections › Phone notifications is
   off. The server now sends each of the person's devices through its own channel: Apple for the iPhone, Firebase for
   Android, the browser's push service for a browser (`server/src/push/service.ts`). A channel with no key is skipped;
   the others still go.
2. **Android** (`server/src/push/fcm.ts`): the server signs in to Google as the Firebase project's service account,
   whose JSON key is kept only in Railway as `FCM_SERVICE_ACCOUNT` (the file's text, or base64), and sends by
   Firebase's HTTP v1 API. Notifications go on the app's own "Jobs given to you" channel with the Session Hire mark in
   the status bar, and a later one for the same job replaces the last. A token Firebase no longer knows is forgotten.
3. **The Android app asks as the iPhone app does**: once, after signing in. Only a build with Firebase's settings in it
   asks, because asking Firebase without them closes the app; the app says which it is (`PhonePushPlugin.java`). The
   settings file comes from the GitHub secret `ANDROID_GOOGLE_SERVICES_JSON_B64`, written in as the app is built (both
   Android workflows), and is never committed: the repository is public.
4. **Browsers** (`server/src/push/webpush.ts`): turned on by the person, under Notifications › Tell me on this device,
   because a browser only asks from a press. Not shown in the apps. On an iPhone, Safari only allows it for the app
   added to the Home Screen, and the screen says so. The server makes its own key the first time someone turns them on
   and keeps it in the database (`push_keys`, left out of the spreadsheet export): nothing for the office to set up. The
   page's service worker shows the notification and opens the job on a tap (`web/public/push-sw.js`). Signing out
   turns it off in that browser.
5. **Only push services.** A browser's push address is one the server will post to, so it must be one of the known
   push services (Google's, Mozilla's, Apple's, Microsoft's) over HTTPS, checked when it is kept and when it is sent to.
   The server can't be pointed anywhere else.
6. **One list of devices.** `push_devices` holds iPhones, Android phones and browsers (`platform` is `ios`, `android`
   or `web`; a browser's keys in `web_keys`). "Send me a test" goes to all of the presser's own.

## Consequences

- Colly makes a Firebase project once, adds the Android app to it, puts its settings file in GitHub as
  `ANDROID_GOOGLE_SERVICES_JSON_B64` and its service-account key in Railway as `FCM_SERVICE_ACCOUNT`. Neither goes in
  chat. Until then Android phones aren't asked and aren't sent anything.
- Browsers work with no setup once this is live, but only send once the office's switch is on.
- iPhone and Android Safari/Chrome tabs that aren't the installed app get nothing unless the person turns it on.
- The admin card says which keys are missing, for Apple and for Firebase.
