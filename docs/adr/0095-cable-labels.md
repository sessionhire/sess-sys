# ADR 0095: Cable labels

- **Status:** accepted
- **Date:** 29 October 2026
- **Asked for by:** Colly, 29 October 2026 ("We'd still need to label cable
  that would mark the cable length etc." … "Please add a cable label section
  to each stock item"; "would barcodes on cable labels be easier to scan?")
- **Builds on:** [ADR 0015](0015-printing-labels.md) (printing labels from
  the browser, one to a page on a label printer),
  [ADR 0016](0016-camera-scanning.md) (scanning in the Stock search)

## Context

An item's label (ADR 0015) carries its own number, for kit tracked one by
one. Everyday cables are counted, not numbered (stock research §3), but
crew still need each cable to say what it is and how long, at a glance and
at each end. The office is buying a Zebra industrial label printer, which
prints self-laminating wrap-round labels, flag labels and bag labels.

A QR code wrapped round a thin cable bends and reads badly. A long, thin
Code 128 barcode run along the cable keeps its bars straight however tight
the wrap. Android phones and Zebra handhelds read Code 128 in the app
(BarcodeDetector); iPhones read only QR codes in it today (jsQR).

## Decision

1. **Every product's page has a Cable labels tab** (ADR 0082's parts), not
   only products called cables: the same labels suit the bag, bin or tub
   anything counted lives in.
2. **The label says what it is in big type**: the product's name to start
   with, or anything typed, up to 40 letters, as big as fits.
3. **Three labels**, each one to a page: **wrap round, 50 × 25 mm**
   (self-laminating, the clear tail over the print), **flag, 100 × 25 mm**
   (round the cable and stuck to itself, saying it at both ends with the
   middle left blank), and **bag or bin, 50 × 25 mm**. Two by default, one
   for each end, up to 500 at once.
4. **The code on it is the product's stock code**, as a **Code 128
   barcode**, a **QR code** (the name where there's no stock code), or
   none. A barcode needs a stock code of plain letters, numbers and marks,
   and says so when there isn't one. Scanned or typed in the Stock search,
   a product's stock code opens the product.
5. The layout and the code chosen are remembered on the device, as an
   item's label layout is.

## Consequences

- No new data: the words aren't kept, since they start from the name and
  are printed, not looked up.
- The Code 128 encoder is ours (shared/src/labels.ts), checked once
  against a real decoder (zxing-cpp) when written and by its widths in the
  tests.
- Reading Code 128 on an iPhone needs a 1D reader added to the camera
  fallback; until then iPhones use QR codes, or a Zebra handheld reads the
  barcodes.

## 11 December 2026: on the label printer, from a phone too

Cable labels printed only through the browser's print dialog, which on a
phone lists AirPrint printers and so never the warehouse Zebra. They are
now also written in ZPL (`zplCableLabels`, shared/src/zpl.ts), the same
four labels, and sent the three ways an item's labels are
([ADR 0178](0178-printing-on-the-zebra-zt411.md),
[ADR 0191](0191-the-label-printer-over-the-internet.md)): over the
internet from any device, through Zebra Browser Print, or as a file.

- The label is sent once with how many to print (`^PQ`), not once each.
- The barcode is drawn bar by bar as filled boxes from the shared Code 128
  encoder, the bars already checked against a real decoder, so nothing
  rests on how the printer reads its own barcode command. A code that
  would need bars under two dots wide on the label is written in words
  only, and the card says a QR code holds it.
- The colour is always a word in a black band: the printer prints black.
- The printer's own scalable type stands in for the app's display type, at
  the same sizes. Checked by drawing each layout at 300 dpi with a ZPL
  viewer; not yet on a real printer.
- On the card, where the label printer is set up its Print is the one
  filled button and the browser's is plain; elsewhere the browser's stays
  filled.
