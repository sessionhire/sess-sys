# Setting up the Brother relay

The relay is a spare computer by the Brother PT-P900W that carries labels from
the Session Hire app to the printer ([ADR 0278](adr/0278-a-relay-for-the-brother-printer.md)).
It connects out to the app over the internet, the way the Zebra does, so
nothing on the warehouse network is opened to the internet, and phones don't
need to be on the printer's Wi-Fi.

Any of these will do, left on all the time:

- a **Raspberry Pi** (any with a network connection; Raspberry Pi OS),
- an **old Mac** (macOS 10.15 Catalina or newer),
- a **Windows PC** (Windows 10 or newer).

## 1. Give the printer an address that stays

The printer has no screen: with Brother's Printer Setting Tool on a computer
(over the USB cable), or its WPS button and the router's, join it to the warehouse
Wi-Fi. Then, in the router, reserve its address so it never changes (often
called a DHCP reservation or a fixed address). Write the address down, such as
`192.168.1.50`.

## 2. Put Node.js on the relay computer

The relay is one small program that runs on Node.js 18 or newer, with nothing
else to install.

- **Raspberry Pi:** in a terminal, `sudo apt update && sudo apt install -y nodejs`,
  then `node --version` should say v18 or higher. An older Pi OS (Bullseye or
  before) has an older Node.js: install 18 or newer from
  [NodeSource](https://github.com/nodesource/distributions) instead.
- **Mac:** download the LTS installer from [nodejs.org](https://nodejs.org) and
  run it. On Catalina or Big Sur, if the newest won't install, take Node.js 18
  from the [previous releases](https://nodejs.org/en/about/previous-releases).
- **Windows:** download the LTS installer from [nodejs.org](https://nodejs.org)
  and run it.

## 3. Download the relay program

In the app, **Admin › Connections › Brother relay**: turn on *Use a relay for
the Brother* and press **Download the relay program**. It saves
`session-hire-relay.mjs`, which has the app's address and the relay's key in
it. Keep it to yourself; making a new one stops the old one working.

Copy it to the relay computer (a USB stick, AirDrop or email to yourself), for
example into the Downloads folder.

## 4. Check it can reach the printer

Open a terminal on the relay computer (on Windows, PowerShell), go to where the
file is, and ask the printer how it is:

```
cd Downloads
node session-hire-relay.mjs check 192.168.1.50
```

It should say something like *PT-P900W at 192.168.1.50, with 9 mm heat-shrink
tube (2:1) in it. The relay can reach it.* If it can't, check the address and
that the printer and the computer are on the same network.

## 5. Install it to run all the time

This copies the program somewhere it stays, and starts it now and whenever the
computer starts:

- **Raspberry Pi:** `sudo node session-hire-relay.mjs install 192.168.1.50`.
  To see what it's doing: `journalctl -u session-hire-relay -f`.
- **Mac:** `sudo node session-hire-relay.mjs install 192.168.1.50`. Then keep the
  Mac awake: `sudo pmset -a sleep 0 disablesleep 1`, and keep it on power. What
  it does is written to `/Library/Logs/session-hire-relay.log`.
- **Windows:** open PowerShell as administrator (right-click it, *Run as
  administrator*), go to the file, and run
  `node session-hire-relay.mjs install 192.168.1.50`. Set the PC never to sleep
  under *Settings › System › Power*. What it does is written to
  `C:\ProgramData\Session Hire relay\relay.log`.

Within a few seconds, the Brother relay card in the app shows **Connected**,
with the computer's name and the printer's address. Press **Check the printer**:
it asks the printer how it is through the relay, and says what's in it.

## Changing things later

- **A new printer address:** run the install line again with the new address.
- **A newer relay program:** when the app's card says the relay computer runs an older
  program, it still prints. To bring it up to date, make a new program on the
  card and run the install line again with it. From version 1.1, on Windows,
  the installed copy (which holds the relay's key) can be read only by the
  computer's administrators.
- **A new program** (made after the app's address changed, or to shut out an
  old copy): download it, and run the install line again with it.
- **Taking it off:** `node session-hire-relay.mjs uninstall` (with `sudo` on a Pi
  or Mac, as administrator on Windows), and *Forget the relay* in the app.

## What it does, and doesn't

Every 25 seconds, or at once while printing, the relay asks the app whether
there's anything for the printer. The app answers with one step at a time:
open the printer, send these bytes, read its answer, close. The relay only ever
connects to the app it was made by and to the one printer address it was
given, and it never decides anything itself: what is said to the printer and
what its answers mean are worked out by the app.
