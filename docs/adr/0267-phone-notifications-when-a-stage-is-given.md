# ADR 0267: Phone notifications when a job's stage is given to someone

- **Status:** accepted; extended to Android and browsers by [ADR 0270](0270-notifications-on-android-and-in-browsers.md)
- **Date:** 9 December 2026
- **Asked for by:** Colly, 9 December 2026: "Can a notification to the user be sent when a job is assigned to them",
  then "one for the native app is useful" and "start iphone push for assignments".

## Context

A job's stage is given to a member of staff from the Board card or the job page's corner
([ADR 0144](0144-who-has-a-stage-on-the-board.md), [ADR 0161](0161-the-job-heads-right-hand-column.md)): every open task of the stage goes to
them, each in its own change. Since 1.324.0 the bell says it to them once per hand-over ("Yours now: Quoting on Harbour
Lights, Tue 4 Mar"), read from the history ([ADR 0058](0058-notifications.md)). But they only see that when they open the
app. The iPhone app ([ADR 0112](0112-the-phone-app.md), on TestFlight since [ADR 0259](0259-the-iphone-app-goes-to-testflight.md))
can be sent a notification by Apple while it is closed.

Everything that reaches people outside the app waits behind a switch that is off until launch
([ADR 0048](0048-messages-to-crew-off-until-said.md)). A phone notification does reach the person, so it waits too.

## Decision

1. **What goes:** the same hand-over the bell says, and only that: a job's stage given to someone by someone else.
   Title "Yours now", body "Quoting on Harbour Lights, Tue 4 Mar 2031". Tapping it opens the job (`#jobs/<id>`).
   Notifications about one job replace each other on the phone rather than pile up (`apns-collapse-id`). Being given
   something is the one change that asks a member of staff to act. Everything else stays in the bell for now.
2. **Once per hand-over, after it settles.** The server waits until nothing has been added to a hand-over for 15
   seconds, so the Board's several changes go as one. A stage given on to someone else, or taken back, in that time
   sends nothing (`moved`): a wrong pick put right never reaches a phone. It is never sent to whoever gave it, and a
   hand-over older than 15 minutes is left to the bell.
3. **Behind Admin › Connections › Phone notifications** (`push.use`, the "push" setting's `phonePush`), off until the
   office turns it on. Each hand-over the server deals with is written down (`push_sent`: sent, off, moved,
   no-phone or failed), so none goes twice. None waits while the switch is off, so turning it on sends nothing that
   came before. **Send me a test** sends to the presser's own phones only, whatever the switch says, so it can be
   tried before launch without reaching anyone else.
4. **Which phone is whose.** Signed in, the app asks the phone once whether it may show notifications. If allowed, it
   tells the server the token Apple gave it (`POST /api/push/device`), kept against the signed-in account
   (`push_devices`). A phone someone else signs in on becomes theirs, and signing out forgets it. A person is sent to
   the phones of every account whose email is theirs on the Crew tab, as notices find them. A token Apple says is gone
   is deleted.
5. **Straight to Apple**, over HTTP/2 to APNs with the company's push key (a .p8 made once in the Apple Developer
   account by an Admin). It lives only in the server's settings: `APNS_KEY_ID`, `APNS_KEY_P8`, with the team
   `URPQ9675K6` (`APNS_TEAM_ID` to change it) and `APNS_HOST` for Apple's sandbox. With no key the server takes no look
   at all. Nothing runs on a timer while nothing changes: the server looks after each change and wakes itself once
   for a hand-over still settling, so the database is left to sleep.
6. **The app:** `@capacitor/push-notifications` in the shell. The AppDelegate hands the phone's token to it, and
   `App.entitlements` says `aps-environment` production. The TestFlight workflow turns Push Notifications on for the
   app ID through the App Store Connect API before it makes the profile. The page reaches the plugin by name, so an
   older copy of the app without it carries on as before. **iPhone only:** Android's needs a Firebase project, which
   the app doesn't have yet.
7. **Kept and erased** like the rest: both tables are backed up and exported, with the tokens left out of the export.
   A person's erasure deletes what was sent to them, and an account's erasure deletes its phones.

## Consequences

- At launch the office turns the switch on. Until Apple's key is in Railway, the card says nothing can be sent.
- Android, and other kinds of news on the phone (an offer answered, a job confirmed), are later decisions: each would be
  another kind of row in `push_sent`, behind the same switch.
