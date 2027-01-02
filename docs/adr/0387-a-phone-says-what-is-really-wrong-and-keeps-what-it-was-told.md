# ADR 0387: A phone says what is really wrong, and keeps what it was told

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (its small findings about reliability, the device's half; the server's half is
  [ADR 0386](0386-done-once-tried-again-and-asleep-while-nothing-waits.md)).
- **Builds on:** [ADR 0001](0001-sync-engine.md) (the sync engine),
  [ADR 0017](0017-pick-lists-and-scanning-out-and-in.md) (scanning out and in),
  [ADR 0304](0304-two-people-in-one-form-dont-undo-each-other.md) and
  [ADR 0366](0366-something-removed-is-not-brought-back-by-an-older-copy.md) (two people on one record),
  [ADR 0350](0350-a-sign-in-ended-on-purpose-clears-the-device.md) (a sign-in ended on purpose),
  [ADR 0113](0113-two-people-on-one-draft.md) (a quote's draft saves itself),
  [ADR 0057](0057-venues-on-the-map.md) and [ADR 0076](0076-rack-mount-kit-and-the-rack-in-3d.md) (parts whose code comes the first
  time they're shown) and [ADR 0112](0112-the-phone-app.md) (the phone apps).

## Context

The audit's small findings about reliability on the device were each a place where a phone, or a second tab, said
something that wasn't so, or let go of something it had been told. Eight are fixed here and one is left.

- **"No signal" was said for three different things.** Nothing answering is the signal. But a server that answered
  with a fault of its own, and a server that said no to everything the phone sent, were "No signal" too, on a phone
  with full Wi-Fi. The second never ended: the phone sent the same changes for ever and nobody was told.
- **A send too big for the server was turned away whole, every time.** Changes go up fifty at a time. Fifty with long
  notes can pass the most the server reads in one go, and the same fifty went again and again with everything made
  after them waiting behind.
- **A scan was timed by the phone's own clock.** A phone whose clock was an hour fast put its scans an hour into the
  future, ahead of everything scanned after them on other phones, and a fault or a count the same.
- **A sign-in ended on purpose forgot two things it shouldn't.** The phone clears its copy and keeps what was waiting
  (ADR 0350). But it dropped what each waiting change had seen, which is what lets the server turn a change down
  rather than save it over a colleague's newer one, and it emptied the list of what had been turned down, with what
  was typed.
- **A second tab said "Up to date".** Only one tab keeps the copy in step. The others showed a line saying the app was
  open elsewhere, under a top bar that vouched for a copy nothing was updating.
- **Signing out in a second tab deleted the first tab's waiting changes without asking.** The question is asked when
  changes are waiting, and the second tab counted its own, which is none.
- **After an update, a page that restarted itself came back on the old version and said it was the new one.** A part
  most phones never open (the map, a rack in 3D, a PDF's pages) is fetched the first time it's shown. After a deploy
  the old version's files for it are gone, so the page reloaded itself. A reload doesn't let a waiting new version
  take over, so the old version came back, the part still failed, and the bar said "Started again on the new
  version".
- **One refused quote filled the "not done" list.** A draft saves itself after every pause in typing, and each save is
  its own change. Turned down for one reason, they were eight entries with the same words, each to dismiss by hand;
  and none showed what had been changed, because a quote is lines and figures more than typed words.
- **A phone's older copy could put back half of a colleague's change.** Saving something in a job's layout, or a mark
  on a venue's plan, sends the whole record. Where a colleague had moved it meanwhile, the server kept their place
  but took the room and the drawing from the older copy; it kept their width but the older copy's panels across. The
  list of what is checked (ADR 0304) excused those in words, as "going with" the place or the size.

## Decision

1. **The top bar says which of three things is wrong.** "No signal" when nothing answered. "Can't reach Session
   Hire", the sign-in page's words, when the server answered with a fault of its own. "Not sending" when it has said
   no to the whole send four times running (`REFUSED_RUNS`), with a **Why?** button beside it that opens the "not
   done" list: what is waiting, that it is kept and still tried, that it is the office's to put right, and what was
   typed under each, to copy. A fault between two refusals neither counts nor starts the count again; any send that
   goes ends it.
2. **A send that is too big goes in halves**, down to one change at a time, for the rest of that round. One change
   too big by itself can never go: it is set aside on the "not done" list, with what was typed, saying to make it
   again in smaller parts, and the changes after it are sent.
3. **A moment a device says something happened is put on the server's clock when the device's clock is wrong.** Every
   send says what time the device thinks it is. Where that is more than two minutes from the server's, the times in
   it that the device gave (a scan, a fault reported or closed, a count begun and finished, a load-out check) are
   moved by the difference, so an hour-fast phone's scan from ten minutes ago is kept as ten minutes ago. None is kept
   later than now. A day a person chose (the day of a test) is theirs and isn't moved, only never later than now.
   `DEVICE_TIMES` lists them, and a test walks every change's rules for a time that isn't on it. The pick list says
   so, in a line, when the phone's clock is more than three minutes out: the scans are still kept at the right time,
   and the date and time can be set to automatic.
4. **A sign-in ended on purpose keeps what each waiting change had seen, and the "not done" list.** Both are the
   person's own.
5. **A tab that isn't keeping the copy says "Not updating here"** in the top bar, in the colour of something
   waiting, in place of "Up to date".
6. **Signing out asks about every change waiting on the device**, read from the device's store when this tab isn't
   the one keeping it.
7. **A page whose file has gone loads the new version as the button does, or waits for it.** With a new version down
   and waiting, the page starts again on it, the same way Load new version has it do. Where the page hasn't heard of
   one yet, it doesn't reload: the part says in its place that it didn't come, the page looks for a new version there
   and then rather than within the hour, and the bar offers it in a few seconds. "Started again on the new version"
   is said only when the version the page came back on is another.
8. **The same change to the same record, turned down for the same reason, is one entry**: "Save the quote for Autumn
   Gala, 8 times", with when it was first and last asked, and one Dismiss. It shows what the last of them held. The
   count in the bar is of entries. A quote's entry has **What you changed** in place of What you typed: each line
   added, changed (with what it was) and taken off, the discount, agreed price, deposit and days the prices hold where
   they differ from the quote that stands, and the notes.
9. **What travels with a box is named, and is kept or turned down with it.** A layout item's place has its room and
   its drawing; its width has its panels across, its height its panels down, and both the quote line it is and what
   its panels weigh; a mark's place, and a saved view's, has its drawing (`with` in `shared/src/checked.ts`). Where
   the server keeps a colleague's value of the box, it keeps theirs of these with it. Where the person changed one of
   these and a colleague changed the box, the save is turned down in the words for the box. A test fails when
   something is said in words to "go with" a box and isn't named under it; and a server test tries to change each
   thing the list says "never changes", and fails if one does.

## Left

- **The phone apps' own "No signal" page.** ADR 0112 says the shell shows it only when the app has never been opened
  with signal. It doesn't: Android shows its own error and an iPhone an empty page. The setting that would show it
  (`server.errorPath`) shows that page for any page load that fails on an iPhone, a cancelled one and a download
  among them, over a working app, and needs an address added to the ones the app may open. Doing it right is a few
  lines of each app's own code, tried on real phones, which isn't work to do unseen.
- **A phone's own list puts a waiting scan at the time the phone read** until the scan has gone up and come back.
- **A clock put right between a scan and its send isn't allowed for**: the scan is moved by a difference that is no
  longer there. It needs the clock to change in the minutes a scan waits.
- **The screens that bring a list in** (stock, people) and an item's log still ask only whether there is signal
  before they reach the server, and say so in those words.
- **A kit line's place under a product or a package** is worked out from the quote the list follows and typed by
  nobody, so it stays unchecked, and the list of checked boxes now says that.

## Consequences

- No new table and no schema step. An older app sends no time of its own with a send on some paths; those are
  taken at their word, and never kept later than now.
- A server test whose phone runs on a stopped clock reads to the server as a phone with a wrong clock. Two such
  tests send without the device's time, as an older app does.
- A phone that used to say "No signal" while the server was starting after a deploy now says "Can't reach Session
  Hire" for those seconds.
- The "not done" count can go down without anything being dismissed, when a second refusal folds into the first.
- A part opened for the first time in the minutes after a deploy shows that it didn't come until the new version is
  loaded, where it used to reload the page once and then show the same.
