# ADR 0353: A page and a QR code for each vehicle

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, from a request by one of the team: a QR code to print and put inside each vehicle, which opens
  that vehicle's documents, takes photos of new ones and logs a fault.
- **Builds on:** vans and drivers ([ADR 0047](0047-vans-and-drivers.md)), documents kept as files
  ([ADR 0029](0029-documents.md)) and certificates on items ([ADR 0094](0094-certificates-on-items.md)).

## Context

The app knew the day each vehicle's checks run out and nothing of the papers behind them. The insurance certificate was in
the glovebox or someone's email, a receipt for a service was in a pocket, and a brake light that went on Friday was a text
to somebody. The people who know these things first are whoever is driving, and most of them are freelancers, who have no
sign-in.

## Decision

1. **Each vehicle has a page on the web, `/v/<code>`, opened by its code alone.** The QR code is stuck inside the vehicle,
   so holding the keys is what gets you to it. No sign-in, as on a freelancer's own link: a driver at the side of the road
   with a guard at the window can't be asked for a password.
2. **The page does three things**, in the order they can't wait: faults (what's open, and logging one), its documents with
   the day each check runs out, and adding a document. It says nothing else: not who reported a fault, nor the
   vehicle's notes or its jobs.
3. **Only what's ticked Show it in the vehicle is on the page.** The insurance, the CVRT or NCT, the tax, the
   registration and the tachograph start ticked; a receipt, a service record and anything else start unticked, since they
   have prices on them. Filing a new one offers to take the one before it off the page.
4. **What's sent from the page waits.** It shows in Stock › Vehicles as To check, on the to-do list and in the bell of
   whoever looks after the vehicles, and is on no page until someone files it. Filing says what it is and, for a check,
   the day it now runs out, which moves the vehicle's check on.
5. **Photos become one PDF, a page each**, whether from the page or the app, so a receipt of three pages is one thing and
   everything opens the same way. On the phone the photos are made smaller first; the page also works with no script.
6. **With no signal nothing is lost.** The page keeps the photos and the words and says to try again. It can't be opened
   the first time with no signal, which a page on the web can't help.
7. **A fault says whether the vehicle is safe to drive.** It doesn't take the vehicle off the road by itself, as that's
   for whoever looks after it: one not safe is flagged on every job the vehicle is booked on until it's marked as fixed,
   with what was done.
8. **The code is a key, so it's kept like one.** It isn't sent to devices with the vehicle, nor written in the log or the
   export. Whoever prints it asks the server. Make a new code stops the one before it. The page takes only so many sends
   from one address at a time, and only so many waiting on one vehicle.
9. **Everyone signed in sees the faults and the documents shown in the vehicle.** Staff crew aren't sent the rest, for the
   prices; the office, heads and the warehouse are.
10. **A vehicle's card prints from its own page, and only that one.** A quarter of an A4 page, to cut out: the vehicle's
    name, its registration, the code and what it's for. The list first had a button for every vehicle's at once; Colly had
    it taken away on 2 January 2027.

## Consequences

- The printed code holds the app's address as it is when it's printed. If the app moves to another address, the old one
  has to go on working or the codes are printed again.
- Two new tables, `vehicle_documents` and `vehicle_faults`, and a code on each vehicle, given to every one already there.
- The name someone types on the page is kept with what they sent, for the office to ask them about it.
