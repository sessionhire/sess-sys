# ADR 0384: A 3D plan's page in cards, a freelancer's data in words, and the December screens say what they do

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about the 3D screens and the others built in December).
- **Builds on:** [ADR 0311](0311-a-venue-in-3d.md) (a venue in 3D), [ADR 0325](0325-marks-on-a-venues-3d-plan.md)
  (what's marked on the building), [ADR 0335](0335-rooms-and-a-jobs-layout-in-its-venue.md) (a job laid out in its
  venue), [ADR 0347](0347-what-the-seats-hear.md) (what the seats hear),
  [ADR 0334](0334-a-venues-building-kept-properly.md) (the building's earlier files),
  [ADR 0326](0326-a-quotes-led-screen-in-the-venue.md) and [ADR 0336](0336-a-client-turns-their-screen-in-3d.md)
  (a quote's LED screen in the venue, and what the client turns),
  [ADR 0340](0340-stock-changes-from-a-list.md) (stock changes from a list),
  [ADR 0308](0308-the-privacy-page-says-what-is-switched-on.md) (everything held on a person, as a file),
  [ADR 0324](0324-freelancers-by-name-in-admin-use.md) (Admin › Use names the pages opened from a link),
  [ADR 0330](0330-crew-see-the-venue-in-3d.md) (crew see the venue in 3D) and
  [ADR 0239](0239-three-levels-of-button-and-more.md) (rare actions one press further).

## Context

December added a lot quickly: the venue in 3D with marks, a job's layout, checks and sound; a quote's LED screen stood
in the venue; stock changes from a list; freelancers named in Admin › Use. The audit of 1 January found each of them
working and eight places where the screen did not say what it did.

- **A job's 3D plan was one card.** The building, what it looks like, the job in the room, the checks, what the seats
  see and hear, what's marked on the building and the downloads were all in one card: six screens of scrolling on a
  phone, twelve small headings and about fifty buttons. "On this screen" is drawn for cards, so a page that needed it
  most never had it. Three downloads used a few times a year were full buttons at the foot, and the foot said the
  plan was "kept on the venue's page, where it's changed" while marks were added and changed right there.
- **A picture put on a quote left no sign.** "Put this picture on the quote" closed its sheet, a message passed, and
  the quote's Edit side looked as it had before. What the client would be able to turn in 3D was chosen by what the
  plan was, and shown only on the Client side.
- **Two of the 3D jobs were hard to find.** A job is laid out in its venue from "See in 3D", which promises a look.
  An LED screen is stood in the venue from "See it in the venue", which was grey words like a caption, and was not
  there at all when the job had no venue.
- **The stock changes card said nothing about its sheet.** Its columns were named only once a sheet was refused, and
  the five words it takes in Change only once a row was wrong. The card beside it says its columns and takes a paste.
- **"Download everything we hold on you" gave a file of a program's words.** `dayRateCents`, `respondedVia`, record
  numbers and times in a computer's form, saved to a phone as something most people can't open to read.
- **People near a role weren't listed nearest first.** For "Audio tech No.2", people with plain "Audio" came above
  one with "Audio tech".
- **Admin › Use named the new pages by their addresses.** "Sheet", "Venue › Drawing", "3d", "App". A 3D page's own
  fetch of its drawing or picture was counted as a page, so one look showed as two.
- **Two sets of words for one thing.** A mark ended on "Save rigging point", a layout item on "Put it in". Where 3D
  can't be drawn the message said "Save the file" over a button that says "Download the file". Crew read the
  office's working note, "From the drawing's layer RIGGING POINTS.". "Add how it looks" didn't say it wanted a scan.

## Decision

1. **A 3D plan's page is a card for each thing on it.** The building in 3D; from a job, This job in the room, Checks
   on this layout, and What the seats see and hear; What it looks like; Marked on the building; The file. From a job
   the job's own cards come straight after the building, since that is what the page was opened for. Each has its
   heading, so "On this screen" is drawn by itself.
2. **While one thing is placed on the plan, its card is the one under the building.** The others go out of sight and
   keep what was typed in them, as the layout and the looks already did for each other; a mark being placed now
   puts the job's layout and checks away too.
3. **The file has one button.** "Download" gives two choices: the file as it was put here, and an MVR. Its earlier
   files stay a fold in the same card, shut, since going back to one asks a question that a menu can't hold.
4. **From a job, each card says whose it is.** Marked on the building says they are the building's own, kept on the
   venue, and that every job there has them. The file says the file and the marks are kept on the venue's page and
   the layout on the job.
5. **A picture on a quote is said on the Edit side**, on the screen's line: that it is on the quote, what the client
   can turn on their link, and a press to the Client side to change it or see why it isn't shown. The sheet says
   what the client will be able to turn, under its button, before it is pressed.
6. **From a job the plan's link is "Lay it out in 3D"** for whoever may lay it out, and the card says when nothing
   of the job is laid out yet. "See it in the venue" is an outlined button. With no venue the line says "Choose a
   venue to see the screen in it", with the way to the job.
7. **The stock changes card says what its sheet looks like at rest**: its five columns and the five words for
   Change, with an empty sheet to download, and it takes rows pasted from a spreadsheet as the card beside it does.
8. **Everything held on a person is a page in words.** "See everything we hold on you" opens it: each part under a
   heading, money as euro, days as days, a moment as its day and time. It is drawn from the file itself, so a part
   added to the file is on the page the same day, and it can say nothing the file doesn't. Record numbers are left
   to the file; where the file has the person's own as who did a thing, the page says "You". The file is beside it,
   as "Download it as a file".
9. **People near a role are listed by how much of its name their skill shares**, most first, then as before.
10. **Admin › Use gives the link pages their names**: Call sheet, The venue in 3D, The screen in 3D, The picture of
    the screen, Report a bug or idea, Everything we hold on them. What a 3D page fetches for itself is no longer
    counted as a page opened.
11. **One set of words on the 3D screens.** Every form ends on "Save" and the thing, and "Save and add another".
    The message says "Download the file". Crew don't see a mark's note of which layer it came from. The button is
    "Add a scan of how it looks".

## Consequences

- A long plan page can be jumped around from its strip, and each card can be read as a whole.
- The order of a job's plan page changed: what the place looks like used to come before the job in the room.
- The words on a few buttons changed: "Put it in" is "Save stage deck" (and so on), "Save how it looks" is "Save
  scan", "Download as MVR" and "Download the file" are the two choices of "Download", and a freelancer's "Download
  everything we hold on you" is "See everything we hold on you".
- Fetches of a drawing, a model, a photo or a picture that were counted before this stay in Admin › Use under their
  new names until they age out at 90 days. Nothing kept is changed or removed.
- The page of a person's data is as long as what is held: for someone with years of work it is a long read, under
  headings. It is not windowed or folded, so a person can search it in their browser.

## Left as it is

- **"Add the people who do it"** on the Offer form was already a link to Crew with the skill asked for. Nothing to
  change.
- **The plan's own size and its correction** stay in the building's card, since they are set with its Measure tool.
- **What the client can turn** is still chosen on the Client side only. The sheet and the Edit side now say it; a
  second place to change it would be two answers to keep the same.
