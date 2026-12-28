# ADR 0339: A table to play a hidden game at together, and the first race

- **Status:** accepted
- **Date:** 28 December 2026
- **Asked for by:** Colly, 28 December 2026: "I'd like to add a multiplayer game to add to the hidden games. One that works
  for all users using the desktop/mobile/app version of the game. Where each logs into their own device and can join a
  game." Of five games offered, Colly picked the race.
- **Builds on:** the hidden games ([ADR 0232](0232-hidden-games.md), [ADR 0313](0313-five-more-hidden-games.md)), their
  places on a freelancer's page ([ADR 0316](0316-every-hidden-game-on-a-freelancers-page.md)), and who is in the app now
  ([ADR 0318](0318-who-is-in-the-app-now.md)), whose way of holding things in memory this follows.

## Context

The sixteen games are played alone. Playing together needs three things the app didn't have: a way for people to find each
other, something that decides what happened, and a way to keep a fast game smooth on a phone with a poor signal.

Crew play in a van, at the warehouse table or across a venue, mostly on phones on 4G, some on a desk. iPhones end a web
page's live connection whenever the app is put away. The server is one process.

## Decision

**A table.** One person opens a table and gets a four-letter code (no vowels, so it never spells anything). The others join
by typing the code or opening the link that carries it. Two to six sit at one. Whoever has been there longest and is
connected starts each race. The app sends no invitations: the code is read across a room, or the link goes by whatever
chat people already use.

**The server is the referee, and holds a table in memory only** (`server/src/achievements/tables.ts`). It picks the venue,
says Go, times each runner by its own clock from the moment it hears they're on stage, and opens the doors. Nothing of a
table is written down and the database isn't asked anything once someone is seated. A table goes when its last person
leaves. A new version going live shuts the tables in play, and the devices say so and offer another.

**A connection of its own**, apart from the app's live connection, open only while a table is on screen
(`web/src/games/table.ts`). Each device keeps a key for its seat in the tab. A connection made again with the same key
sits back down in the same seat, which is held for a minute after a connection drops. A device back from the background
makes a new connection at once rather than trusting the old one.

**Fast games don't share physics.** The first game is Get to the gig, raced. Everyone gets the same venue, built from a
number the server picks, and runs their own game exactly as the solo game runs. Each device says where its runner is
eight times a second; the server passes it on; the others are drawn there, a moment behind and let through, with their
names over them. Nobody can bump anybody. A slow signal is a late ghost and never a stutter in your own run.

**A race.** One venue. No lives: a fall costs the run back from the last lamp. The first on stage wins and the rest get
twenty seconds more; with nobody on stage the doors open after two minutes. Those on stage are placed by time, the rest
by the furthest they got. Wins are counted for as long as the table lasts. Each race is a harder venue, up to the eighth.

**Who can sit down.** Staff by the app's own address, which the sign-in guards, named from their account. A freelancer by
their own page's address, which is their credential everywhere else, named from their page. Both are shown as the boards
show people: a first name and an initial. Colly was asked whether freelancers play at the same table as staff; it is
built that way, as recommended, and taking the freelancers' way in out again is a few lines.

**It stays hidden.** The way in is on Get to the gig's own cards, so it's found by whoever found that game. A shared link
opens the table directly and gives no hiding place away. Nothing in the Blueprint or What's changed says where it is.

## Consequences

- People at a table see each other's first name and initial, staff and freelancers alike. Nobody is at one without
  choosing to sit down.
- Wins aren't kept once a table closes. A board of race wins would be a table in the database and a place in each
  person's own data; it wasn't asked for.
- It holds for one server, as ADR 0318 does. With more than one, a table would have to be kept somewhere they share.
- A freelancer is known to a table by the page they came from. The first game started from their own page leaves that
  page's address on the device (the address its history already holds, read by this app alone), so a table's link opened
  later, in another tab, knows whose phone it is. On a phone that has never started a game from their page they can't be
  named, and are told to do that once. Someone signed in to their page with a code (ADR 0312) is known without it.
- A runner's place on a moving platform can be a little off on someone else's screen: each device runs its own clock.
- The time on the result is the server's, so it includes that device's delay in saying "on stage": a few hundredths of a
  second on a good signal.
- The browser tests end a race after nine seconds (`RACE_LIMIT_TEST_MS`), which nothing but the tests sets.

## Rejected

- **Devices talking straight to each other.** Mobile networks often block it, the fix is a relay server to rent, and
  each player's network address is shown to the others.
- **A hosted multiplayer service, or a games server library.** A bill and another company holding names, or a
  dependency to keep up, for what is a few hundred lines on the server the app already runs.
- **Asking the server on a timer.** Slower to play and more work for the server than one open connection.
- **One shared, simulated world** with runners who can collide. It is the only kind of game here that a slow signal
  spoils, and a race doesn't need it.
- **Tying tables to the leaderboard's switch.** That switch is about a standing list of names; a table shows a name only
  to the people sat at it.
