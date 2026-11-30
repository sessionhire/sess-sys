# ADR 0233: Several photos of a product

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "Can products have more than 1 photo? This space across the top can house the
  various photos. If there's too many for the width you can scroll them horizontally. Then we can select the "cover" photo
  if there are multiple".
- **Builds on:** a product's photo ([ADR 0083](0083-product-photos-and-the-rack-sheet.md)), adding products from photos
  ([ADR 0203](0203-adding-many-products-from-photos.md), [ADR 0219](0219-several-things-in-one-photo.md)).

## Context

A product had one photo, kept on its row in `models` and shown wherever the product is: the stock lists, kit lines, its
panel in a rack, its page. One photo rarely shows a piece of kit well enough to know it: the front, the back panel with
its connectors, the label with its model number, what it looks like in its case. Add products already takes up to three
photos of one item to read it, and then kept only the first.

## Decision

1. **The cover stays where it was.** `models.photo_*` is the cover, so every place that shows a product's photo is
   unchanged, and each product's photo today is its cover with nothing moved.
2. **The others go in `model_photos`**: one row each (the product, the file's key, type and size, when it went up), kept in
   the storage as the cover is and on the same list of files to delete. The model the devices see carries them as
   `morePhotos: { id, at }[]`, oldest first; each has its own address, `/api/models/:id/photos/:photoId?v=at`.
3. **Twelve at most**, cover included (`PRODUCT_PHOTOS_MOST`).
4. **Adding**: `POST /api/models/:id/photos` puts one up: the cover when there's none, else after the others. The page
   sends several picked at once one after another. The old `POST /api/models/:id/photo` still replaces the cover, for an
   app that hasn't reloaded.
5. **Making another the cover**: `POST /api/models/:id/photos/:photoId/cover` swaps the two. The old cover goes back among
   the others with its own time, so it sits where it was added. Each moved photo gets a new address, so a browser never
   shows one where the other was.
6. **Taking one off**: one of the others, `DELETE /api/models/:id/photos/:photoId`; the cover, `DELETE /api/models/:id/photo`,
   after which the oldest of the others becomes the cover, or the icon comes back.
7. **Who**: whoever changes stock adds, makes the cover and takes off. Someone who only adds products (ADR 0203) adds to a
   product with no photo, or to one still waiting to be looked over (as one they've just added is), and the product then
   waits to be looked over; making the cover and taking off stay with stock.
8. **On the page**: a row across the top of Details, each photo the same height at its own shape, the cover first with a
   "Cover" mark (a star and the word), then an "Add photos" tile. Wider than the card, the row scrolls sideways and snaps to
   a photo, with the fade on the edge that has more; its up and down is hidden, so a thumb moving down the page moves the
   page (no captive scroll). A photo opens whole over the page with the ones either side (and the arrow keys), Make it the
   cover, and Take photo off after a question.
9. **Add products** puts every photo of an item on the new product, the first as its cover, in the app and on a
   freelancer's link. A product found among several in one photo still gets its own cropped part, one photo.

## Consequences

- The history says "Added a photo to", "Made another photo the cover of" and "Took a photo off" the product, never the
  picture. Download everything lists `model_photos`; the pictures stay in the storage, as the cover's do.
- A freelancer's link holds an item's photos in memory for the hour as before, now counted in photos (200 at most).
- Combining two products typed in twice should carry the others' photos over to the one kept, up to twelve.
