# ADR 0312: Freelancers sign in to their own page with a code

- **Status:** accepted; wrong codes are counted by the address they came from as well, twenty in a day, and the office is told when everyone’s pause is reached, by [ADR 0388](0388-every-way-in-says-who-it-is-for.md)
- **Date:** 23 December 2026
- **Asked for by:** Colly, 23 December 2026: "freelancers being able to login using their own emails / phone numbers might be a
  good idea to have", signed in for good in the phone apps once they're released, and on the web until then. Of four steps
  offered, Colly picked the first: an emailed code, on the web.
- **Amends:** [ADR 0002](0002-crew-booking-links.md) (the link was the only way in) and
  [ADR 0114](0114-freelancer-links-remember-phones.md) (which turned signing in down).
- **Keeps:** [ADR 0052](0052-google-only-for-staff.md) (staff sign in with Google) and
  [ADR 0048](0048-messages-to-crew-off-until-said.md) (nothing is sent until the office says).

## Context

A freelancer's way in is a private link. It works with nothing to sign up for, but it has to be found again: in a WhatsApp
from weeks ago, on the phone it was sent to. An app that opens signed in has nothing to open on until they paste it.

ADR 0114 turned signing in down because it asked people to sign up. This doesn't: the office already has their email, there is
no password and nothing to fill in, and the link goes on working for anyone who would rather use it.

## Decision

1. **A code to the email the office has.** At `/signin` they type their email. A six-digit code goes to it, from the operations
   mailbox. It lasts 15 minutes and five tries. (Until 24 December 2026 a mobile could be typed too, with the code going to the
   email on their page. Colly had it taken out until codes can go to a mobile: the page asked for something it didn't use.)
2. **It opens their own page and nothing else**: what their link opens, at `/f/me`. It is not a staff sign-in and no part of the
   app takes it. The page never shows the link itself, in its addresses or where it sends them, so someone at a borrowed
   computer leaves nothing behind once signed out.
3. **They stay signed in** for 400 days from the last day it was used, as long as a browser keeps a cookie, on as many devices as
   they like. Only a hash of the secret is kept.
4. **It stops counting at once** when they're archived or become staff, when the address they used comes off their page, when the
   office makes them a new link (how a lost phone has always been shut out), or signs them out from Details on their page, which
   lists each device. Turning the switch off stops everyone's.
5. **The page says the same whoever is typed**, so it tells nobody who works here. An address two people share gets no code.
6. **Guessing is stopped three ways**: five tries a code; ten wrong codes a day for one person; and a hundred a day in all, after
   which codes wait until tomorrow. Six codes a day at most go to one person, a minute apart. Links are never touched by any of it.
   A form posted from another site is refused, so nobody can be signed in as someone else without knowing.
7. **Behind a switch that starts off**: Admin › Company › Freelancers signing in. While it's on, "Lost your link?" leads to
   signing in, and the app's own sign-in screen shows freelance crew the way. (Since 29 December 2026 that screen leads with
   Open my page for someone signed in as crew, and the Google button says it is for staff. A signed-in freelancer had pressed
   it, being the filled button at the top, and was stopped by Google's "Access blocked".)
8. **Sign-ins and codes are secrets**, like staff's: not in Download everything or the backups. After a restore they sign in again.

## Design

- **One job:** get a freelancer to their own page on whatever they're holding.
- **Behaviour designed for:** Effort and Friction (one field, one code, once a device; the phone offers the code from the email),
  Default Effect (off until the office says; signed in stays signed in), and Error Prevention (a mistyped address is said beside
  the field, and what was typed is kept).
- **Departures:** none. The pages are the link's own plain HTML with no script.

## Considered

- **Freelancers in the staff app**, with the Freelancer role. It shows far more of the company's work than their page does, for
  nothing they've asked to do.
- **A password.** One more to forget, and to leak.
- **A code by text first.** Nearly everyone has an email on their page and texts cost money and an account. It can go behind the
  same page.
- **Google first.** It does nothing for those with another address, and needs the code beside it anyway.

## Next, each on Colly's word

The phone apps open on their page and stay signed in; codes by text or WhatsApp; a Google button, and offers as notifications.

## Open

- **Rated 2:** someone with no email on their page can't sign in, and the page can't say so without telling a stranger who works
  here. It says the code only comes to the email the office has; their link works as before. It said to ring the office until
  Colly had that taken off, with the office's number, on 24 December 2026.
- **Rated 1:** the office signs someone out of every device at once, not one of them.
