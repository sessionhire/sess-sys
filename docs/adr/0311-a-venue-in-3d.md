# ADR 0311: A venue in 3D

- **Status:** proposed; point 2's refusal of a DWG replaced by [ADR 0327](0327-a-venues-dwg-opens-as-sent.md), and its 7 MB for a GLB by [ADR 0329](0329-a-phone-scan-of-a-venue.md); point 5 replaced by [ADR 0330](0330-crew-see-the-venue-in-3d.md)
- **Date:** 23 December 2026
- **Asked for by:** Colly: a central place for the 3D of stages and venues, shared by Pixel Map Maker, Light and Throw Calc and
  feeding Session Hire and Crewbox, so that "if we got like say a DWG from the venue in", it can be seen in 3D.
- **Builds on:** [ADR 0032](0032-venue-and-client-pages-and-their-documents.md) (documents on a venue),
  [ADR 0045](0045-the-crewbox-show-pack.md) (the show pack) and [ADR 0076](0076-rack-mount-kit-and-the-rack-in-3d.md) (3D fetched on first use).

## Context

Pixel Map Maker and Throw Calc can bring in a venue's drawing, stand its walls up and save it as a **venue file**: JSON with the
geometry inside, the same in both. Nothing kept those files where the next job at that venue would find them. Session Hire
already has a page for each venue, with its documents, sign-in, backups and a pack for the site.

## Decision

1. **A venue's building is a document of its own kind, "3D plan"**, on the venue's page with the rest. Its file is always a
   venue file, and no other document can hold one: the server checks the first bytes against the kind, and the database holds to
   it. People's documents and certificates refuse it as before.
2. **A DXF or a GLB is made into a venue file on the device that adds it**, by the same code Pixel Map Maker uses. A DWG is
   refused with what to do instead. A model that can't be drawn is refused as it's added, not when someone goes to look.
3. **It's seen on the venue's page**, under its line: turned, zoomed, or set to one of three looks, with its size in words. There
   is no editing here. Which layers are walls, how high, and a wrong size are put right in Pixel Map Maker or Throw Calc, and the
   file they save takes the old one's place.
4. **It goes out as a file**: the venue file for those two, an MVR for Light.
5. **It isn't on call sheets.** A freelancer's phone has nothing to open it with. So it has no "Crew can see it".
6. **The show pack takes it when it can.** Everything else in the pack is made from what the device holds; this is fetched. With
   no signal the pack is still made, and says which venue's plan it's without.
7. **The code is a copy** (`web/src/venue`), changed only in Pixel Map Maker and brought over with its `venue:sync`. A test holds
   it to what was copied. Its types are checked there, whose settings are looser than ours, so here they aren't.

## Consequences

- The 3D library is a file of its own, fetched the first time a rack or a venue is seen in 3D, never with the app.
- The page may now fetch `blob:` addresses, which only it can make: a model's own pictures are read that way.
- A model compressed with Draco, KTX2 or Meshopt is refused: reading one needs WebAssembly, which the page's policy doesn't allow.
- 10 MB is the most, as for any document. A model grows by a third as it's put in the file, so about 7 MB of GLB.
- An app left open on a version before this can fail to show the documents of a venue that has a 3D plan, until it takes the
  new version: it has no name for that type of file.
