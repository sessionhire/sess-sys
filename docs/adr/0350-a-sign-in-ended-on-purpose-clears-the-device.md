# ADR 0350: A sign-in ended on purpose clears the device

- **Status:** accepted; unsaved typing kept on the device goes with it, by [ADR 0380](0380-a-form-keeps-what-is-typed-until-it-is-saved.md); what each waiting change had seen, and the list of what was turned down, are kept too, by [ADR 0387](0387-a-phone-says-what-is-really-wrong-and-keeps-what-it-was-told.md)
- **Date:** 31 December 2026
- **Asked for by:** Colly, 30 December 2026: "work through all the audit findings", of the audit of 22 December 2026 (its group
  "people's details").
- **Builds on:** ADR 0052 (how long a sign-in lasts), ADR 0226 (staff on Crew signing in) and the breach plan in
  [data-protection.md](../data-protection.md).

## Context

Signing out on a device clears that device's copy of the company's data. A sign-in can also be ended from somewhere else: a director
signs a person out everywhere, or the person is archived or is no longer staff. The device should end up the same way in both cases.

A sign-in also ends by itself when a device goes unused for over a year. That is not a reason to clear anything: the person may have
changes waiting on it.

## Decision

1. **The server remembers which sign-ins were ended on purpose**, by the same one-way mark it keeps of a sign-in's cookie, for as long as
   a cookie can last. A sign-in whose account was switched off, or is no longer staff on Crew, counts as ended too.
2. **A device that asks who it is with an ended sign-in is told so.** One that only ran out, or was never signed in, is not.
3. **Told so, the device forgets everything the server sent it**, along with the things kept beside the copy (recently opened, a stock
   count under way, kept venue plans), as it does on signing out.
4. **What the person did on that device that hasn't gone up is kept**, and goes once they sign in again. Nothing typed is lost by a
   director's press, which is the rule everywhere else in the app.
5. The tab doing the writing clears the copy. Another open tab shows the sign-in page and holds nothing once it is closed.

## Consequences

- A device that never reaches the server again keeps what it had. The breach plan says so, and asks for that to be written down.
- A person signed out everywhere reads the whole copy again on each device when they sign back in, as a new device does.
- The same pull request names every use of the camera in the iPhone app's request and on the privacy page, and keeps two lists about
  the calendar connection for people who can change settings.
