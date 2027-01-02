# ADR 0321: Documents open in the app

- **Status:** accepted; Back, in the browser and on the Android button, puts away whatever is open over the page, by [ADR 0379](0379-back-closes-what-is-open-before-it-leaves-the-page.md)
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026 ("I would like to be able to open them in the app. So I can view them in Lightbox or another viewer like that")
- **Builds on:** [ADR 0029](0029-documents.md) (people's documents) and [ADR 0062](0062-what-crew-and-freelancers-read-of-other-people.md) (who reads them)

## Context

Open on a freelancer's document downloaded it. Checking an insurance certificate against the day its sender typed meant finding
the download, opening it in another app and coming back. Every file sent so far is a PDF, which Android's web view can't show at
all, and an iPhone's shows only the first page of.

## Decision

1. **Open shows the document over the page**, in the photo viewer's frame: whose it is, what it is and when it runs out stay above it.
   From the person's Documents tab and from Answers to check. The same day Colly asked for the rest: files on venues, clients, jobs
   and items (their certificates) open the same way. A venue's 3D plan keeps its own view and Save file, and links still open where
   they point.
2. **The app draws a PDF itself** with Mozilla's PDF.js, so it looks the same in a browser, on an iPhone and on Android. Pages are
   pictures only: nothing in the file runs and its links go nowhere. A page is drawn as it nears the screen and let go after.
3. **Its code comes down the first time a PDF is opened**, not with each deploy (as the map's does). The page's security policy is
   unchanged: no WebAssembly, so the slower plain readers are used for some scans.
4. **Who may open what is unchanged**, and so is the server. The file is still fetched each time, never kept by the app.
5. **Save** does what Open did: a download, or the phone's own share sheet or viewer.

## Consequences

- PDF.js reads files that strangers send, so its updates are to be taken.
- An iPhone's HEIC photo shows on Apple devices only; elsewhere the viewer says so and offers Save. A PDF with a password is the same.
- PDFs the app makes itself (a quote, an order, a damage statement) still open or download as they did.
