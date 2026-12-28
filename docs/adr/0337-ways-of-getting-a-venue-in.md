# ADR 0337: Ways of getting a venue in, and what it looks like

- **Status:** accepted
- **Date:** 27 December 2026
- **Asked for by:** Colly, on step 7 of the review of the 3D work: "Please support the Apple room scan to its fullest", "is there any way to
  produce geometry using the lidar scanner also?" and "build all that, with a method to best select which is right for which circumstance".
- **Builds on:** [ADR 0329](0329-a-phone-scan-of-a-venue.md) (a scan from another app), [ADR 0325](0325-marks-on-a-venues-3d-plan.md) (marks) and
  [ADR 0330](0330-crew-see-the-venue-in-3d.md) (the crew's page).

## Context

A plan was only as good as the drawing the venue sent, and many send none. Everyone in the office carries a phone with lidar. Three things
can be made with it, and they're good at different things: clean walls, the real shape, and how it looks. Picking wrongly costs a trip back.

## Decision

1. **Scan the rooms** uses Apple's RoomPlan, inside our iPhone app. Room after room is put together as one building at its real size: walls
   with the doors and windows cut out, storeys, gables, curved walls, and furniture, each a layer. It becomes a plan like any other, so
   marks, layouts and the other apps work on it. **Doors it measured are marked** with their width and height, noted as the phone's.
2. **Scan the shape** keeps the surface the lidar saw, sorted into walls, floor, ceiling and everything else. It's for stages, balconies
   and anything a room scan leaves out. It has no colour.
   **The app keeps each part as it's caught** (28 December 2026): the phone holds only the surface near where it stands and lets go
   of the rest as the person walks on, which on a first real venue erased what had been scanned. What's saved, and what stays coloured,
   is the app's own copy. A part further off than the lidar reaches isn't made smaller by the phone's later word on it.
3. **What it looks like is kept on the plan, not as a plan:** 360 photos, each where the camera stood, and Gaussian splats, laid over the
   building by whoever adds them. Nothing is measured from either, and the page says so.
4. **"Which way is best?" is on the form.** Three questions (what's there, what sort of space, what for) give one answer, what it won't do,
   and what to add to it or use instead. If the phone in hand can do it, the button is there.
5. **A scan is kept on the phone** from the moment it's made until it's added or thrown away. Venues are where there's no signal, and
   walking a building twice is the thing to prevent. If the phone can't keep a copy, it says so.
6. **Splats are made elsewhere.** An iPhone can take one but making it is minutes of heavy work that Scaniverse does well and free. We read
   what it and others export: PLY, SPZ and SPLAT. Past 750,000 pieces the faintest are left out, and the form says how many.
7. **Whoever reads the plan reads these**, crew included, from their call sheet. **A client's link never shows them:** a photo of a
   building can show anything.

## Why our own drawing of splats

The libraries for it (Spark, and gaussian-splats-3d in Throw Calc) run WebAssembly and workers from code they write as they go. The app's
page policy refuses that, and the crew's page is stricter still. What a venue needs is small: read, sort by distance, draw. It's about 5 kB,
in the same scene as the plan, and it only comes down when a scan is opened. The cost is that very large ones are thinned.

## Consequences

- Scanning needs an iPhone Pro (or iPad Pro) and a build of the app with it in. Every other phone and browser gets the guide without the
  buttons, and can add what any other app made. Android phones have no lidar for this.
- RoomPlan needs iOS 16, and several rooms at once needs iOS 17. It's linked so the app still opens on older ones, which the checks prove.
- Its reach, about 9 m by 9 m a room and 180 m² together, is what Apple's own replies to developers say. We haven't measured it.
- The camera itself can't be tried in our tests. They stand in for it from the phone's answer onward; the first real scan is still to do.
- The camera's question and the privacy page now say it scans a venue's rooms when asked, and that nothing leaves the phone until it's added.
