# ADR 0325: Marks on a venue's 3D plan

- **Status:** proposed; point 7 replaced by [ADR 0330](0330-crew-see-the-venue-in-3d.md): crew see them too; on the plan's page they are a card of their own, which from a job says they are the building's and kept on the venue, and crew don't read the note of which layer one came from, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 26 December 2026
- **Asked for by:** Colly, offered "add rigging points with their load limits, power, doors and the load-in route, once per venue, for every
  later job": "Start on these."
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md) (a venue in 3D), whose point 3, no editing here, still holds for the drawing;
  [ADR 0314](0314-venues-for-the-other-apps.md) (the feed) and [ADR 0323](0323-corrections-to-a-venue-from-the-other-apps.md) (corrections).

## Context

A venue's drawing says where the walls are, not what a quote or a get-in turns on: what a point holds, where the 63 A is, whether the
flight case fits the door. That's in emails, PDFs and people's heads, and is asked for again for every job there.

## Decision

1. **Four kinds of mark:** a rigging point (height, the most it holds, where that figure is from), a power supply (what it gives), a door (its
   opening) and a load-in route (points in order). Each has a name and a note.
2. **Each is a record of its own on the plan, not part of the venue file.** So the drawing can be put right or replaced without losing
   them, two people can mark one plan, the history says each change, and they're read with no signal and no 3D.
3. **They're put on here, on the venue's page,** by a tap on the plan or by typing how far from its middle. The office knows the venue here,
   and this is where every job at it looks. The drawing itself still isn't changed here.
4. **A place is kept in the drawing's own units,** so correcting a plan's size or middle carries its marks with it. Heights, widths and
   loads are real metres and kilos, however the plan is drawn.
5. **A new drawing keeps the marks, and asks for them to be checked.** Each says which drawing it was marked on. Whoever can change them says
   they're right, or moves them.
6. **A load limit is only what someone typed.** Nothing works one out or fills one in. One not known is said to be not known, in the list and in
   the history, and the list says to check with the venue before anything is hung.
7. **Whoever reads the plan reads its marks:** the office, directors and heads. Whoever changes a venue's documents changes them. They aren't
   on call sheets, as the plan isn't.
8. **The venue feed doesn't give them.** ADR 0314 keeps access details out of it, and doors and routes are that. The show pack, the saved venue
   file and the MVR are as they were too.
9. **A drawing's own layers are offered as marks, and never taken as them** (30 December 2026, from a review of ArrayCAD). A layer named
   for rigging points, power or doors, by the whole words of its name, gets a button where the plan is marked: "Add 14 rigging points
   from RIGGING POINTS". Nothing is marked until it's pressed, since a layer's name is a hint and not a survey. A press makes one mark
   on each symbol (lines that touch are one symbol; a run of truss or a border is not one), named in the order a person counts them, and
   one press takes them off again. It gives a place and nothing else: point 6 stands, so a load limit, a height, a supply and an
   opening's size are not known until someone types them. Once one of a layer's symbols has a mark of its kind the layer isn't offered
   again, so a mark removed on purpose doesn't bring the button back. A layer with more than 100 symbols, a hidden one, and one named
   for labels or the lighting rig are left alone. The finding of them is the shared venue code's (`marksOnLayers`); the offer is here.

## Consequences

- Removing a 3D plan removes what's marked on it, and the question before it says so.
- A second plan of the same building starts with nothing marked.
- A tap is a place on the plan's floor. A point over a balcony is best placed from above, or typed.
- Pixel Map Maker, Throw Calc, Light and Crewbox don't show the marks. Giving them the rigging points and power would be a change to what the
  feed gives, to be decided on its own.
