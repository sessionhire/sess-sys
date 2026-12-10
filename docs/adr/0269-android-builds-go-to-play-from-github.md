# ADR 0269: Android builds go to Google Play from GitHub

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026 ("Is there any way to automate
  the versions for android so I don't have to manually upload them?"),
  once the company's Google Play developer account and the app's record
  there existed
- **Builds on:** [ADR 0112](0112-the-phone-app.md),
  [ADR 0259](0259-the-iphone-app-goes-to-testflight.md)

## Context

ADR 0259 put the iPhone app on TestFlight from a GitHub run. Play takes an
app bundle signed with the app's upload key; Google re-signs it with the
app signing key it keeps (Play App Signing). The bundle was built and
signed by a run from 1.331.1, and a person uploaded the file in Play
Console.

To upload for us, Play wants a Google service account that has been
invited to the developer account. The usual way to use one from a build
machine is its key, a JSON file, kept in the repository's secrets: a
long-lived credential that works from anywhere until someone revokes it.
This repository is public, and a Google organisation can be set to refuse
such keys altogether.

## Decision

1. **`.github/workflows/play.yml`** builds the bundle, signs it and, on
   main, sends it to Play's **Internal testing** whenever the shell
   (`app/`) changes, and by hand from Actions › Android app for Google
   Play › Run workflow. A change to the web app doesn't need it: the app
   opens the live web app. A pull request's run builds and signs, and
   never sends.
2. **The upload key stays in the secrets** (`ANDROID_UPLOAD_KEY_B64`,
   `ANDROID_UPLOAD_KEY_PASSWORD`), never in the code, and no run offers it
   as a download: what a run offers is downloadable by anyone signed in to
   GitHub. If it is lost or exposed, Play Console can replace an upload
   key; the app signing key is Google's.
3. **No Google key is kept at all.** The run shows Google the identity
   token GitHub gives every run (workload identity federation). Google's
   side accepts it only from this repository's main branch, and only to
   act as one service account, which Play Console lets release this one
   app. `app/android/scripts/play.mjs` does the exchange and the upload
   with nothing but Node; the two names it needs (the provider and the
   service account) open nothing by themselves and sit in the workflow.
4. **Version and build** as on the iPhone: the app's own version (the
   changelog's top entry) and a build number from the run's number, which
   only goes up.
5. **A draft while Play asks for one.** Until an app's first release has
   been through Google's review, Play takes releases only as drafts. The
   run tries a finished release, falls back to a draft, and says which it
   was, with what to press in Play Console.
6. **A refusal from Play doesn't fail the run.** The hosting skips the web
   app's deploy when any run on main's commit fails (seen on 10 December,
   when a TestFlight failure held 1.331.1 back). The run says plainly that
   nothing was sent and still offers the signed file.

## Consequences

- The Google side is set up once by a person with the company's Google
  account: a Cloud project with the Play Developer API on, the service
  account, the provider tied to this repository's main, and the service
  account invited in Play Console with leave to release to testing tracks.
  Play can take up to a day or so to honour a new invitation.
- A run from any other branch, or from a fork, cannot send anything: Google
  turns its token away.
- Because a refusal doesn't fail the run, a build that didn't reach Play
  shows only in the run's summary. Worth a look after a change to `app/`.
- Testers outside the company, and the Play listing itself, still need the
  store listing, the demo account and Google's review: ADR 0112's next
  part.
