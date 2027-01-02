# ADR 0278: A relay for the Brother printer, on a spare computer by it

- **Status:** accepted; its way in asks for the key first and counts wrong ones, by [ADR 0388](0388-every-way-in-says-who-it-is-for.md)
- **Date:** 11 December 2026
- **Asked for by:** Colly, 11 December 2026: "Can we put another machine on the network that acts as the proxy for the
  printer if needed?", "Yes" to the plan, then "Could you make it for a raspberry pi and for macOS and windows too? I
  think I have a spare old MacBook or windows machine I could use for this".
- **Builds on:** [ADR 0277](0277-heat-shrink-cable-labels-on-a-brother-p-touch.md) (the Brother labels and their bytes)
  and [ADR 0191](0191-the-label-printer-over-the-internet.md) (the Zebra, which connects out to the app the same way).

## Context

Since ADR 0277's step 3 the phone apps print to the PT-P900W at its address on the Wi-Fi, and Chrome on a computer
prints over USB. That needs the phone on the printer's network, an address typed on every phone, and, from a desk,
Chrome and the cable. The P900W can't connect out to the internet the way the Zebra's WebLink does. A computer by the
printer can: it can ask the app for work and carry the bytes to the printer, so any device signed in could print, from
anywhere, with nothing set up on the phone.

## Decision

1. **A relay program, one file, on any spare computer.** `server/src/ptouch/relay-program.mjs` runs on Node.js 18 or
   newer with nothing installed beside it, so the same file runs on a Raspberry Pi (Raspberry Pi OS's own `nodejs`
   package), an old Mac (Node.js 18 runs on macOS 10.15) and Windows 10 or newer. It reaches the printer over TCP on
   port 9100 at the address it's given, the same way the phone apps do.
2. **It connects out and asks.** The relay keeps one HTTPS request open to `POST /api/ptouch/relay/next`; the app holds
   it up to 25 seconds and answers with the relay's next step, or nothing, and the relay asks again at once with how
   that step went. Plain HTTPS rather than a WebSocket, because Node.js only has a WebSocket client of its own from 22,
   and an old Mac or a Pi's own packages have 18. Nothing on the warehouse network is opened to the internet.
3. **The relay does no thinking.** Its steps are the same five calls the apps' Ptouch plugin has: open, write, read,
   close (the printer is fixed by the address it was installed with). What's said to the printer and what its answers
   mean stay in `shared/src/ptouch.ts`, said by the app, so the relay never needs updating when the labels change.
   One conversation with the printer at a time: the app queues the rest so two prints never mix.
4. **Paired like the Zebra.** Admin › Connections › Brother relay has an off switch (off by default) and downloads the
   program with the app's address and a new key written into it. The app keeps only a hash of the key, in the label
   printers table's own row for the relay (`ptouch-relay`, beside the Zebra's `zt411`: the same switch, key hash,
   address it was made for, computer's name and last heard from, so no new table). A new program, Forget, or the switch
   turned off turns the old one away. The way in is open to the internet as the Zebra's is, rate-limited, and lets in
   only the latest key while the relay is on.
5. **Installed to run at start, on each system's own way.** `node session-hire-relay.mjs install <printer address>`
   copies the program somewhere it stays, readable only by whoever runs it, and starts it now and at every start: a
   systemd service on the Pi (and any Linux), a LaunchDaemon on the Mac, a Task Scheduler task at start-up as the
   system on Windows, with no time limit and restarted if it stops. `check <address>` asks the printer how it is from
   the relay computer without the app, to prove the address before anything else. `uninstall` takes it off.
   [docs/brother-relay-setup.md](../brother-relay-setup.md) walks through it for each.
6. **Check the printer** on the card opens the printer through the relay, asks its status and says what it is and
   what's in it, which proves the whole way from the app to the printer.

## Step 2 (11 December 2026, on Colly's go): printing through it

7. **One print flow, three ways.** What `printOnPtouch` did in the web app (ask the status, stop for what's wrong,
   send, wait for each label) moved to `shared/src/ptouch-print.ts` as `ptouchPrint`, over a four-call link. The apps'
   plugin and Chrome's USB are one link; the relay, through `RelayHub.session`, is another, so the server prints
   through the relay with exactly the same checks and words.
8. **`POST /api/ptouch/relay/print`** (stock) takes a tube or tape of the P900W and up to 50 labels, one bit a dot
   (`packDots`), each checked to be as wide as the tube's pins and as long as it may be. The web app sends ten labels a
   request, each run checked and printed in turn, and stops at the first that doesn't print, saying how many did.
   The answer gives the cassette the printer has, so the card remakes the labels for it as it does on the phone.
9. **The relay is a printer on both cards** (a product's Cable labels tab and Stock › Labels' run of cables), named
   "PT-P900W (relay)", whenever it's on and connected: on any device and in any browser, beside the phone's own Wi-Fi
   address or Chrome's USB printers, with the choice remembered. In the app with no Wi-Fi address kept, *Print over
   the Wi-Fi instead* still lets one be typed.

## Unproven

- A real P900W answering status over the network (the reference says the bytes are sent as they are).
- The install lines on a real Pi, Mac and Windows PC: they're written to each system's documentation but run here only
  on Linux in the tests.
- A Mac's Local Network privacy prompt (macOS 15) for a program started by launchd: a LaunchDaemon is expected to be
  exempt.

## Consequences

- A box to keep on and on the network; the card shows when it was last heard from.
- Anyone with the downloaded file can ask for this relay's printing until a new one is made, as with the Zebra's setup
  file. It's shown once and kept nowhere the app can read back.
- The relay can only reach the one printer address it was installed with, so it can't be used to reach anything else
  on the warehouse network.
