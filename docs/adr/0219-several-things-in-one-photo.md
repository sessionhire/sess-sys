# ADR 0219: Several things in one photo, and kit already on the list

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "For the image recognition to add products in, there are multiple scenarios
  where we have gear that is already tracked and a photo would show multiple items. Can we make sure the image
  recognition can support this and add multiple items?" Asked whether kit already on the list should only be confirmed
  or also counted from the photo, Colly chose "Confirm it, count later". Then: "when we take a photo of something that
  is already on the system can we add any info that was missing to the original one, and add the photo", and "Can the
  add picture of label just be changed to add more photos and a loading/working indicator that it's using the
  additional photos to keep searching".
- **Builds on:** [ADR 0203](0203-adding-many-products-from-photos.md) (Stock › Add products, Claude reading a photo,
  anyone adding, stock looking over what others add).

## Context

Add products read every photo as one item. A shelf, a table or an open case holds several kinds of kit, some of it on
the list already and some not; Claude picked one of them and the rest needed photos of their own. Kit already on the
list was only ever "It's this one", which added nothing, even when the product on the list had no photo, no weight or
no value that the photo and Claude's look on the web had just found.

## Decision

1. **Claude lists every kind of item in a photo.** It answers with a list (`items`), the one in front first, at most
   twelve; several of the same product are one entry with how many show (`seen`), and where it is on the first photo
   as parts of its width and height (`box`). What's only part of something else (a cable plugged in, a stand under a
   speaker) is left out. It searches the web for each, kit already on the list included (Colly: "Can you do a web
   search for each item also to get weight, power etc populated"), at most twenty searches a photo, a cent each. Power is
   the most one unit draws, from the maker's maximum figure, never a typical one, as it plans a show's power. A photo of one item is a list of one, and an answer in the old shape is read as
   that, so one item works as before.
2. **Found together, done together.** A photo read as several things becomes a row for each in the line, under the
   photo: its own part of the photo (cut out on the phone from the box), its name, how many were seen and how sure
   Claude is. Each row chooses what's done with it: **Add it as a new product**, **Already on the list: …** (each
   product it might be), or **Leave it out**. One Claude named as on the list starts as that product; one it couldn't
   tell starts left out; the rest start to be added. **Check** opens its form, as for one item, and **Back to the
   photo's list** closes it. One button does them all ("Add 3 new products", or "Done with this photo" when nothing is
   new). One that can't be added as it is (a name taken, two the same, a length in the name) stays, with why, for its
   form.
3. **Kit on the list is confirmed, not counted** (Colly's choice): how many were seen is said in Done just now, and
   counting stays with the stocktake and the labels (ADRs 0175 to 0178), bay by bay.
4. **And filled in where it has nothing.** Choosing a product on the list (on the row, or "It's this one" for one item)
   fills in what it's missing from the form: its category, value, weight, power, rack units and depth where it has
   none, and other names it doesn't have yet (`model.fill`). Nothing it already has is changed; changing a product is
   still stock's. A product without a photo gets the item's photo. Anyone who adds products may do this; filled in by
   someone who doesn't run the stock, the product waits to be looked over, as what they add does. The page says
   beforehand what will be filled in.
5. **Add more photos.** An item being checked takes more photos, not only its label's: **Add more photos** (several at
   once), **Take more photos** with a webcam, up to five for an item. Claude looks again with them all, with the
   system's spinner and "Claude is looking again, with all 4 photos" while it does; what the person changed in the
   form is kept.

## Consequences

- A photo of a shelf costs one read with more words out, rather than one read per item, and a cent for each search: a
  shelf of six kinds of kit is roughly 10 to 20 cents, counted toward Admin › Claude's monthly limit.
- Claude's boxes are approximate: a product's photo cut from a shelf can be loose or clip an edge. The office can put
  a better one up from the product's page.
- A freelancer's link page still reads one item per photo; it gets the same in a later step.

## Later: on a freelancer's link (1.259.0)

The link page `/f/<link>/add` got the same, as step 2 of Colly's ask. A photo read as several things opens a page listing
each, with its name to correct, how many were seen, and the same choice (add it, already on the list: …, leave it out),
with **Check it on its own** opening the usual form for one; one button does them all, and what couldn't be added stays
listed with why. What Claude read is held in the server's memory for the hour by the list's id, as a photo is for one
item. The page has no script to cut each thing's part out of the photo, so products added from a list go on without a
photo, and the office can put one on. **It's this one**, for one item or one of a list, fills in what that product is
missing and gives it the photo when it has none, as in the app; both wait for the office to look over.
