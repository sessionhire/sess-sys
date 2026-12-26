# ADR 0327: A venue's DWG opens as it was sent

- **Status:** proposed
- **Date:** 26 December 2026
- **Asked for by:** Colly, from a list of what more could be done with venues in 3D: "Start on these." This was the first of them.
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md), whose point 2 refused a DWG.

## Context

Venues send a DWG. Each had to be opened in CAD software and saved as a DXF first, which most people in the office don't have.
The format is AutoCAD's own and isn't published, so reading one leans on somebody's work to understand it.

## Decision

1. **A DWG is read on the device that adds it**, like a DXF, by the same shared code. Nothing is sent to another company to convert.
2. **With `@node-projects/acad-ts`**: MIT, plain JavaScript, nothing under it, kept at one version. The better-known readers are built on
   LibreDWG, which is GPL and needs WebAssembly, which the page's policy doesn't allow. A newer MIT one took every drawing with no units
   to be in millimetres without saying so.
3. **What it finds is handed over as the DXF would have said it**, so a drawing comes out the same whichever of the two it arrives as.
4. **From AutoCAD's 1994 format on.** Joined up and shortened for the web, the library draws the arcs of older ones wrong, so those are
   refused with what to do instead. So are damaged and locked ones.
5. **A drawing too detailed to show whole loses its repeats, then its smallest lines**, the same size on every layer, and the page says how
   small. One LED panel from its maker's model can be over a million lines, and used to push whole layers out. The most is now 250,000
   points, so a plan stays under the 10 MB a document can be.

## Checked

192 sample DWGs against their DXFs and a second reader, and three real drawings by eye. Lines, points, length and extents matched but for
a few samples whose DXF looks to be of another version of the drawing.

## Consequences

- The reader is about 1 MB (215 KB as sent), in a file of its own, fetched the first time a DWG is chosen and then kept.
- 3D solids, and walls and doors drawn with AutoCAD Architecture, are counted in a note and not drawn, as with a DXF. A GLB brings those in.
- A very heavy drawing takes about five seconds to read on a computer, and longer on a phone.
- The library has few people behind it. If it stops, a DXF still works, and this can be taken out without touching any plan already kept.
