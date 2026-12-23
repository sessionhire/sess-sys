# ADR 0315: The phone apps open on a freelancer's own page

- **Status:** accepted
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026: freelancers signing in, "on the phone apps in a logged in state permanently when
  it gets released". This is the second of the four steps in [ADR 0312](0312-freelancers-sign-in-with-a-code.md); Colly said to
  go on to it the same day.
- **Builds on:** [ADR 0112](0112-the-phone-app.md) (one app for staff and freelancers),
  [ADR 0271](0271-links-open-the-phone-app.md) (links open the app) and [ADR 0002](0002-crew-booking-links.md) (their page is
  plain HTML that needs no script).

## Context

The apps are a shell round the web app at its own address, so signing in with a code already worked in them. But each time the
app was opened it showed the staff sign-in, with "Open my page" under it. And a freelancer's page, which the server draws, had
been made for a browser: inside the app a document went nowhere on Android, Android's back did nothing or went back to the
code, and a page left open for days was days old.

## Decision

1. **The app opens on their page.** When the server says this phone is signed in as freelance crew, and nobody is signed in as
   staff, the app goes straight to `/f/me`, leaving nothing behind it to go back to. A link tapped to open the app still goes where
   it says. A browser is unchanged: its sign-in screen offers the page, as anyone may be using it.
2. **Signed in for good**, by the same sign-in as the web: 400 days from the last day it was used, ended by signing out, the
   office, a new link, archiving or the switch. Android writes cookies down only now and then, so the app writes them as it leaves
   the screen.
3. **With no signal, the app says so** and that they're still signed in, rather than showing them a sign-in they can't use. Their
   page opens once there is some.
4. **One small script for the pages inside the app** (`server/src/crew/in-app.ts`), added to every page under a link as it's sent
   and doing nothing in a browser. It hands files to the phone, answers Android's back, matches the clock and battery to the
   page, asks for their page or a call sheet again on coming back after five minutes (never over something typed), and, with no
   signal, keeps a press from losing the page and what's on it. The pages' policy names it by its hash, and lets a page fetch
   from this server only.
5. **The apps say what they are** to the server, so "Signed in to their page" reads "Session Hire app on iPhone".
6. **A form asked for again by a phone already signed in** goes to their page, so going back can't send a second code.

## Design

- **One job:** opening the app shows a freelancer their own work.
- **Behaviour designed for:** Effort and Friction (signed in once, then nothing between the icon and the page), Status Quo (it opens
  where it did last time), and Loss Aversion (what's typed is kept when there's no signal).
- **Departures:** none.

## Considered

- **Freelancers' pages rebuilt as screens of the app.** Everything they do twice, for the same page.
- **Going to their page without asking the server first.** Quicker by a moment, but someone signed out since would go round in a
  circle between it and the sign-in screen.
- **Keeping a copy of the page to read with no signal.** Worth having, for a call time in a basement, and a step of its own: it
  keeps other crew's names and numbers on the phone after they're signed out unless it's cleared with care.

## Open

- **Not tried on a real phone.** What a web view does with cookies, back and files is from the apps' own code and a browser
  playing the app.
- **Rated 2:** their page can't be read with no signal, as above.
