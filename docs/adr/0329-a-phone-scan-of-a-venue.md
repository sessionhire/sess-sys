# ADR 0329: A phone scan of a venue

- **Status:** proposed
- **Date:** 26 December 2026
- **Asked for by:** Colly, "Yes" to phone scans for venues with no drawings, from the list of what more could be done with venues in 3D.
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md) (a venue in 3D) and [ADR 0327](0327-a-venues-dwg-opens-as-sent.md) (its DWG as sent).

## Context

Many venues have no drawing to send. Free phone apps, Polycam and Scaniverse among them, scan a room by walking round it and save a GLB,
which a 3D plan already took. But a hall's scan is tens of megabytes, and about 7 MB was the most, because a venue file is 10 MB and a
model grows by a third inside one. It also came in at whatever angle the phone was held when the scan began, so a hall 20 m by 12 m was
said to be 23 m by 21 m. And on a phone, where the scan is, the file picker could grey it out.

## Decision

1. **Scanning is left to the scanning apps.** They're good, and free for this. We take what they save: a GLB. Another format says so.
2. **A model too large to keep is made to fit, on the device that adds it**, up to 250 MB. Corners close together become one, only as close
   as it takes, and its pictures are made smaller. The page says how small the details are that went. Nothing is sent anywhere to do it.
3. **It keeps its real size.** Only detail goes, so it can be measured against as well as the scan could.
4. **It's turned square to its own walls** as it comes in. A round room, or one already square, is left as it is. Which wall is the stage's
   isn't known, so that's still turned in Pixel Map Maker or Throw Calc.
5. **What's kept is a plain GLB**, so the other apps open it with no change to them.
6. **On a phone the picker takes any file**, and one that's no use is refused in words.
7. **Our own code does it**, in the code shared with Pixel Map Maker. The usual tools need WebAssembly, which the page's policy doesn't allow.

## Checked

In the built app at phone size, with a made-up 15 MB scan: its size, its angle, its colours on the right walls, and the file kept. A
made-up hall of 144 MB and 6.5 million triangles took five seconds on a computer and came out with details of about 14 cm. **No scan from
a real phone has been tried yet.**

## Consequences

- A big hall loses more than a small room: roughly 5 cm of detail for a room, 15 cm for a hall. Fine for "does it fit", not for a survey.
- A scan is only as true as the phone. Glass, mirrors and ceilings out of its reach come out wrong or missing.
- An old phone may run out of memory on a very large scan. Adding it on a computer does the same job.
- A compressed GLB (Draco, KTX2 or Meshopt) is still refused, with what to do. Nothing says the scanning apps make them.
- Turning or shrinking a model drops its bump and shine pictures. Its colours and main pictures stay.
