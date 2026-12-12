# Setting up the label printer to print over the internet

The label printer is a **Zebra ZD421** (the thermal transfer model, ZD421t,
with a 300 dpi print head and a network port). It can connect to the app by
itself, over the internet, using Zebra's **WebLink**
([Decision 0191](adr/0191-the-label-printer-over-the-internet.md)). Once it
has, **Print** on any phone or computer signed in to the app sends labels
straight to it, and beside Print the app shows whether it's ready, out of
labels, out of ribbon or has its head open. Zebra Browser Print on the
warehouse computer and **Download for the label printer** keep working as
before, for when the printer is offline.

This guide was first written for a ZT411, which has a touch screen. The
ZD421 has none: three buttons (**Pause**, **Feed**, **Cancel**) and a row of
lights. Everything a screen would set is set by the buttons, by the setup
file, or on the printer's own web page.

You do this once, when the printer arrives, and again only if the app's
address changes (see the end). It takes about half an hour.

**Before you start:** the setup file holds the printer's password. Send it to
the printer and delete it; don't email it or put it in a chat. If it goes
astray, make a new one: that stops the old password working.

## Check it's the right printer

- **300 dpi.** The ZD421 is sold with a 203 or a 300 dpi print head, and the
  app's labels are drawn for 300: on a 203 they come out the wrong size. The
  label on its underside and the settings label (step 1) say which. Once it's
  connected the app checks too, and says **Prints at 203 dpi** beside Print
  if it's the wrong one.
- **ZD421t**, which takes rolls of ribbon. The ZD421d has no ribbon, and the
  ZD421c takes Zebra's ribbon cartridges only.
- **A network port or Wi-Fi.** The plain ZD421 has USB and Bluetooth Low
  Energy only, and can't reach the app without one of them.

**Labels and ribbon for it** are smaller than a ZT411's: label rolls up to
127 mm across on a 25 mm core (12.7 mm also fits), and ribbon in 74 m or
300 m rolls. White polyester labels with a full resin ribbon, die-cut
57 × 32 mm for most kit (the size the app starts on: room for a long name
and bigger type), 25 × 25 mm for small things such as microphones and
adapters, and 50 × 25 or 100 × 25 mm, which cable labels also use. The size
is picked beside Print, and each phone or computer remembers the one it
used last. Change the roll, pick its size, and calibrate (step 1).

## 1. Unbox, load and calibrate

1. Put the printer where it will live and plug in power. With a network
   port, plug in a cable to the warehouse network (with internet access):
   it joins by itself. With Wi-Fi, join it to the network with Zebra's free
   **Printer Setup Utility** app on a phone, which finds the printer by
   Bluetooth and asks for the network's name and password.
2. Open the lid and load the **labels** and the **ribbon** (the diagrams
   inside the lid show both paths). Close it until both sides click.
3. Calibrate: hold **Pause** and **Cancel** together for two seconds. It
   feeds a few labels and learns where each one starts. Do this again
   whenever you change to a different size of label.
4. Print its settings label: hold **Feed** and **Cancel** together for two
   seconds. It shows the print head's resolution (300 dpi), the printer's
   **IP address**, its firmware and its **Link-OS version**, which needs to
   be 5.2 or later (a new ZD421 has 6 or later).

## 2. Nothing to set by hand

On a printer with a screen this step set the print method and the clock. The
setup file does both for the ZD421: it sets printing **with ribbon** (thermal
transfer), how labels come out (step 6), and sets the printer's **date and time** to when the file was
made, which the printer needs right to trust the app's address. So make the
file and send it on the same day. The ZD421 keeps the time while it's off.

## 3. Turn it on in the app and make the setup file

1. In the app, **Admin › Connections › Label printer**: turn on **Print over
   the internet**.
2. Press **Make the setup file**. It's shown once: leave the page open until
   it's on the printer.

The file sets:

- where the printer connects, which is the app's own address with
  `/api/printer/weblink/` after it (shown on the card);
- the printer's user name and password for that address;
- to try again every 10 seconds if the connection drops, and to keep a log
  of the last 100 things that happened on it, for when it won't connect;
- printing with ribbon, and the printer's date and time (step 2);
- the certificate the printer needs to trust the app's address
  (`WEBLINK1_CA.NRD`), which the app finds by itself; and then
- restarts the printer, which it needs before the new settings take.

## 4. Send the file to the printer

Any one of these. The first is the easiest if Zebra Browser Print is already
set up on the warehouse computer (the printer plugged into it by USB, or on
the same network) with the label printer as its default printer.

- **From the app, through Browser Print:** on that computer, the card shows
  **Send to the printer**. Press it. The printer restarts.
- **Zebra Setup Utilities** (free, Windows): choose the printer, **Open
  Communication with Printer**, **Read File**, pick `label-printer-setup.zpl`,
  **Send to Printer**.
- **Zebra Printer Setup Utility app** on a phone (Android or iPhone), joined
  to the printer by Bluetooth or the network: **Files › Send File**.

Within a minute of restarting, the card in Admin shows the printer
**Ready**, with its serial number. From then on only that printer can
connect with that file: another printer sent the same file is turned away.

## 5. Try it

Stock › Labels, open a run (or make a short one), and on **On the label printer**
press **Print**. Then open the print head: within a few seconds the app shows
**Head open** beside Print. Close it, and it's **Ready** again.

## 6. How labels come out

Admin › Connections › Label printer, **How labels come out**. The app keeps
the choice and tells the printer itself, at once if it's connected and when
it next connects if not, and writes it into the next setup file.

- **In a strip, to tear off** (as it starts): a whole run comes out in one
  go. Best for a roll of labels to put on later.
- **One at a time, peeled:** the dispenser holds each label out with its
  backing off, and the printer prints the next when that one is taken. Best
  for labelling kit as you count it. It needs the dispenser fitted and the
  backing paper fed through it, as the printer's own guide shows; without
  that the printer stops after the first label and waits.
- **Darkness and speed** start as the printer has them. With the ribbon and
  labels you'll use, print a few: if the black is grey or the code won't
  scan, raise the darkness a couple of steps at a time, or slow it down. Use
  the lowest darkness that prints solid black, since too dark blurs small
  codes and wears the print head.

## If it won't connect

The card says **Not connected** or keeps saying **Waiting for it to connect**.

1. **Is the printer online?** Its settings label (hold **Feed** and
   **Cancel**) shows a network address, and its network light is lit. Type
   that address into a browser on the same network: the printer's own web
   page opens.
2. **Its log.** On its web page, or sent from Zebra Setup Utilities:
   `! U1 getvar "weblink.logging.entries"`. The usual answers:
   - *"SSL certificate problem: unable to get local issuer certificate"*: the
     printer doesn't trust the app's certificate, so the certificate in the
     file didn't take. Check it's there: `! U1 getvar "file.dir"` should
     list `E:WEBLINK1_CA.NRD`. If not, Zebra Setup Utilities can store a
     file on the printer as it is (**Files**, send and store, to E:): use
     **Download the certificate** on the Admin card, which saves it under
     that name, then restart the printer. If it's there and the log still
     says this, tell Claude what the log says.
   - *"certificate has expired"* or *"not yet valid"*: the printer's date
     and time are wrong. Make a new setup file and send it today (step 2).
   - *"subject name does not match"*: the address on the printer isn't the
     app's. Make a new setup file and send it.
   - *401* again and again: the password is from an older file. Make a new
     one and send it.
3. **Is it turned on in the app?** Admin › Connections › Label printer,
   **Print over the internet**.

Whatever happens, labels still print the old ways: **Print** through
Browser Print on the warehouse computer, or **Download for the label printer**.

## Chrome's question about your local network

Browser Print is a small program on the warehouse computer that the app
talks to from the browser. Chrome (version 142 and later) asks before it
lets a website do that: **"…wants to look for and connect to any device on
your local network"**. Press **Allow**. If it was blocked by mistake, the app
says the printer can't be reached: click the icon at the left of the address
bar, open **Site settings**, set **Local network access** to **Allow**, and
reload the page. Printing over the internet, from a phone or any computer,
doesn't need it.

## When the internet is down

In the Session Hire app on an iPhone or Android phone, **Print over this
Wi-Fi** sends labels straight from the phone to the printer while both are
on the warehouse Wi-Fi. The app learns the printer's address by itself the
first time it sees the printer connected, and keeps it on that phone. So
that the address stays the same, give the printer a fixed address on the
router. The app asks the printer how it is before sending: if it's out of
labels or ribbon, has its head open or is paused, nothing is sent and the
app says what to do. It can't say how many came out this way, so look at
the last label. On an Android phone the labels go by the Wi-Fi even when
that Wi-Fi has no internet. An iPhone asks once whether Session Hire may
find devices on the local network: press **Allow** (later, it's under
Settings › Privacy & Security › Local Network). On the warehouse computer,
Zebra Browser Print also works with no internet.

## When the app's address changes

The app is at server.letissier.ie for now, and will move to an address on
sessionhire.com. The printer doesn't follow by itself: it keeps going to the
address in its setup file. After the move (with `PUBLIC_URL` in Railway set
to the new address):

1. Admin › Connections › Label printer says *the app's address has changed
   since the setup file was made*.
2. Press **Make a new setup file** and send it to the printer (step 4). It
   carries the new address, a new password for it, and the certificate the
   new address uses, which may come from a different authority.

If the old address still reaches the app for a while, the printer keeps
printing until you do; once it stops, the printer shows **Not connected**
until it has the new file.

## Turning it off

Turn off **Print over the internet**: the printer is disconnected at once and
can't connect again until it's turned back on. **Forget the printer** also
stops its password working, for good: it needs a new setup file after.
