# ADR 0277: Heat-shrink cable labels on a Brother P-touch, from the apps

- **Status:** accepted
- **Date:** 10 December 2026
- **Asked for by:** Colly, 10 December 2026: recommended a Brother PT-E560 "because it can print on heat shrink tubing.
  Can you interface with that?", then "Yes please" to building it into the apps.
- **Builds on:** [ADR 0095](0095-cable-labels.md) (cable labels), [ADR 0106](0106-logo-length-and-colour-on-labels.md)
  (the length's colour), [ADR 0112](0112-the-phone-app.md) (the apps) and [ADR 0191](0191-the-label-printer-over-the-internet.md)
  (the Zebra, which stays for kit and case labels).

## Context

The Zebra ZT411 prints flags and self-laminating wraps for cables, but not on heat-shrink tube, which shrinks onto the
cable and can't peel off. Brother's PT-E560BTVP prints on its HSe tube (2:1 in 5.8 to 23.6 mm, 3:1 in 5.2 to 21 mm) and
on TZe tape up to 24 mm, at 180 dpi on a 128-pin head. It connects by Bluetooth Classic (the Serial Port Profile on
Android, an accessory made for the iPhone on iOS) and USB-C. It has no Wi-Fi and speaks no Zebra language.

A web page can't reach a Bluetooth Classic printer (Web Bluetooth is Low Energy only; Web Serial over Bluetooth is in
desktop Chrome only). Brother's Print SDK for iOS and Android supports the E560BT, but it is downloaded behind Brother's
licence, which is the company's to accept, and this repository is public, so its files can't be kept here.

## Decision

1. **The app builds the printer's bytes itself** (`shared/src/ptouch.ts`), in Brother's raster format as its *Raster
   Command Reference* for the PT-E550W, PT-P750W and PT-P710BT (1.02) gives it: the E560BT's predecessors, with the same
   head, tapes and tubes and the same tables of pins per tube. Initialise, ask its status, then per label the print
   information, auto cut after each, a 2 mm feed, PackBits lines and a print, the last with a feed. No Brother SDK.
2. **The apps only carry the bytes**, through a small `Ptouch` plugin of our own: on Android an RFCOMM socket to a paired
   printer whose name starts `PT-` (asking for Bluetooth on Android 12 and later, no location); on the iPhone an
   ExternalAccessory session on `com.brother.ptcbp`, its streams on a thread of their own. Both have the same five calls:
   printers, find (pair one), open, write, read and close. What is said and what the answers mean is in one place, in
   TypeScript, so both apps behave the same and the logic is tested without a printer.
3. **It asks first.** Before sending, the app reads the printer's 32-byte status and stops, in plain words, for no
   cassette, cover open, cutter jam, low battery, too hot or a cassette it doesn't know. When the printer says which tube
   is in it and it isn't the one picked, the label is remade for that tube and the person is asked to check and print
   again. A printer that gives no status is sent the labels anyway. After sending, it waits for each label's "printed".
4. **A Heat-shrink labels card on a product's Cable labels tab**, under the Zebra's: the tube or tape loaded (8.8 mm 2:1
   by default, the device remembers the last), how many, and a preview of the label as dots on a strip as wide as the tube.
   The label carries the length in big type, its colour as a word in a black band (the printer prints black only), the
   stock code, and its Code 128 barcode along the cable at 0.28 mm a module, where the tube stays flat however round the
   cable is. In a browser the card shows the preview and says it prints from the app on a phone paired with the printer.
5. **Print is an outline button**, as the Zebra's Print above it is the tab's one filled button.

## Step 2 (11 December 2026, on Colly's go)

6. **Several cables in one run**, on Stock › Labels (`web/src/stock/PtouchRun.tsx`), for whoever sets label numbers aside:
   find each product (cables first in what's found), say how many labels it takes (two, one for each end), see each
   label, and print them all as one job, each cut off as it's done, in the order added. Up to 100 labels a run.
7. **A flag on tape**: on TZe tape (not tube) a label can be a flag, `ptouchFlag` in `shared/src/ptouch.ts`: the label,
   30 mm left blank to go round the cable, and the label again turned end over end, so folded back on itself both faces
   read the right way up. On both cards; remembered on the device with the tape.
8. The two cards share their parts (`web/src/stock/ptouch-parts.tsx`): the tape and flag, the label a product takes,
   the preview, and the printer with Print, or in a browser that can't reach it the line that says where it prints from.

## Step 3 (11 December 2026, on Colly's go): the PT-P900W, and printing from a desk

On 11 December Colly said the printer will likely be the **PT-P900W**, not the E560BT. The P900W has Wi-Fi and USB and
no Bluetooth of its own, prints at 360 dpi on a 560-pin head, and takes TZe tape to 36 mm and HSe tube to 23.6 mm (2:1)
and 31 mm (3:1). Brother publishes its *Raster Command Reference* for the P900 series (English, version 1.02,
download.brother.com/welcome/docp100407/cv_ptp900_eng_raster_102.pdf), the same commands as the E550W's.

9. **Two printers, chosen on the card** ("Brother printer", the P900W first). `shared/src/ptouch.ts` keeps a model for
   each: dots a millimetre, head pins (a line is pins / 8 bytes: 70 on the P900W), the nulls before a job (200, 100),
   and its own tape table from its reference's 2.3.5, so a tape's id names its printer (`p900w:hs2-8.8`). Labels are
   drawn at the printer's own dots, the barcode at 0.28 mm a module (four dots at 360 dpi), 0.42 mm on prints 14 mm or
   more across. In its print information the P900W takes tape as 00h (its status says 01h). Its status names the model
   (byte 4, "o" for the P900W), so a job for the wrong printer stops, says which it is, and remakes the labels for it.
10. **The phone app reaches the P900W over Wi-Fi**, a plain socket to its raw port 9100 (`net:host:port` in the same
    plugin: Android's `Socket`, the iPhone's stream pair, with `NSLocalNetworkUsageDescription` for the permission it
    asks once). The person types the printer's address once on each phone (it is on the network settings the printer
    prints); give the printer a fixed address on the router. The reference says a network connection takes the bytes
    as they are; if the P900W gives no status back that way, the job goes after 2.5 seconds without the check, as for
    any printer that doesn't answer. Finding it on the Wi-Fi by itself (Bonjour) can follow.
11. **Chrome on a computer reaches either printer over its USB cable**, by WebUSB (`web/src/stock/ptouch-usb.ts`,
    Brother's vendor number 04F9h, the printer-class interface's two bulk endpoints), behind the same calls as the
    app's plugin. **Choose the printer** shows Chrome's own list once; Chrome remembers it for the site. A computer
    whose own driver holds the printer won't let Chrome have it: a Mac and a Chromebook do; Windows with a printer
    driver on it doesn't, and the card says to print from a phone there.
12. The Bluetooth desk path first built for step 3 (Web Serial to the E560BT) is dropped: USB covers both printers at
    a desk, and the P900W has no Bluetooth. Safari and Firefox have neither, so there the card says where it prints from.

## Unproven until the printer arrives

- That the E560BT takes the E550W's bytes as they are (`ptouch-print` on Linux lists it as supported over USB).
- Which way up the picture prints: `pinOf` in `shared/src/ptouch.ts` is the one line to turn round. On the P900W the
  same turn also moves the print area to the other margin, should the reference's drawing (which puts the line's
  first byte at the tape's "right margin" side) be read the wrong way.
- Whether the P900W answers a status request over the Wi-Fi socket, or only over USB.
- The width byte a tube reports in its status, read here as its size to the nearest millimetre.
- Whether the iPhone's streams need anything more than polling on their own run loop.
- The barcode's size on a shrunk tube: a phone reading 0.28 mm bars on 6.8 mm of print.

## Consequences

- No Brother licence, no SDK files, no third-party plugin: two small plugins and a tested encoder.
- **App Store:** an app that talks to an accessory made for the iPhone needs a Product Plan ID from Apple, which Brother
  asks for on the developer's behalf through its MFi approval form; the ID goes in the review notes. TestFlight for the
  team needs none.
- Desk printing in Chrome goes over WebUSB with the same bytes (step 3); the browser test drives it against a pretend
  P900W that answers as the reference says.
- With the P900W alone the iPhone app needs no Product Plan ID: Wi-Fi is not an accessory made for the iPhone. The
  ExternalAccessory protocol stayed in Info.plist while the E560BT was still a choice; it came out on 12 December 2026 (below).

## 12 December 2026: Wi-Fi only from a phone, and one address for every phone

The printer bought is the PT-P900W, so the apps let go of Bluetooth (the labelling review, step 3):

- **No Bluetooth in the apps.** The ExternalAccessory protocol is out of the iPhone app's Info.plist, so App Review has
  no accessory to ask a Product Plan ID for, and the Android app no longer asks for the Bluetooth permission. The
  PT-E560BT stays a choice in Chrome on a computer, on its USB cable; in the app there is no printer to pick.
- **Android ties the link to the Wi-Fi.** A warehouse Wi-Fi with no internet is not where Android sends an app's
  traffic by itself: it goes by mobile data and never reaches the printer. The plugin finds the Wi-Fi among the phone's
  networks and binds the socket to it; on no Wi-Fi at all it says so, and the page tells the person to join it.
- **The iPhone's local network question.** The first link fails while the iPhone is asking whether the app may find
  devices on the local network, and for good after a No. The plugin tries again for a few seconds and then names it,
  and the page says where to turn it on rather than blaming the printer.
- **One address for every phone.** The printer's address is a setting of the company's (`cables.printer`, for anyone who
  may print labels), typed once where it is first needed. An address typed on a phone before this is still used there
  until one is kept for all.

## 12 December 2026: by Brother's reference where the first build guessed

From the labelling review (step 4), each against the P900 series raster reference:

- **Tape goes to a P900W as 00h in the print information,** whatever the status called the cassette (01h laminated,
  03h non-laminated, 14h Flexible ID). The first build sent the status's own byte back with "check the kind" set,
  which the reference's table does not list for tape. The kind is now left unchecked for tape on a P900: the width
  still guards the dots, and a printer that reads the byte otherwise cannot refuse a good cassette over it. Tubes are
  the same byte in both places and stay checked.
- **More cassettes are known.** Non-laminated, fabric and Flexible ID cassettes are TZe tape under another name and
  print as tape. Brother's ready-cut flag labels (FLe, 13h) are named and turned away, since they need their own
  layout.
- **"End of media" is read.** A cassette that runs out part way is said in those words, with how many labels the
  printer had reported done, so the rest can be printed without counting. The same count is given when the printer
  stops for any other reason part way.
