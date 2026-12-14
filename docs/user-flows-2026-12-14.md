# User flows, 14 December 2026: every process by who does it

Every common route through Session Hire at app 1.379.0, drawn as swimlane charts in the Blueprint's Flow charts section and on its own page (built from `docs/flows/data.mjs` by `scripts/build-flows.mjs`). It replaces the map of 13 November 2026 (1.188.0), all of whose gaps were fixed. What is on in live was read from the live database, read-only, on 14 December 2026.

Who: **C** The client, **O** Office and directors, **H** Heads of department, **W** Warehouse, **S** Staff crew, **F** Freelancers, **X** Suppliers we hire from, **A** The app by itself. A step marked *new* came in since the last map.

## 1. The job, start to finish

The spine every gig and dry hire follows. The red Next button on the job offers the one thing to do; each box below is a stage of it.

**1. Enquiry**

- Client: Asks by email or phone
- The app: Claude reads the mailbox, drafts a quote with our own kit (Its questions land on To do) — *On in live, reaching people*
- Office: New › gig, dry hire, errand or meeting

**2. Quote**

- Office: Build the quote and choose what the client sees — *new*
- Office: Send from operations@, staff copied in — *On in live, reaching people* — *new*

**3. Yes**

- Client: Accepts on the link with a PO, or asks for changes there — *On in live, reaching people* — see 5
- Office: Confirm the job, mark it lost, or amend
- The app: Writes the job days to Google Calendar — *On in live, reaching people*

**4. Planning**

- Office: Roles, Offer at a grade and rate — *new*
- Heads: Kit, shortages, sub-hire, vans and load — *new*
- Staff crew: Crew say yes on their link or in the app — *On in live, reaching people*

**5. Going out**

- Warehouse: Pick list: scan out, add kit the quote missed — *new*

**6. On the day**

- Staff crew: I'm here, Finished, help with kit by its label — *new*

**7. Back and after**

- Warehouse: Check back the whole kit, report damage and missing, finish with a name — *new* — see 1
- Office: Damage and loss statement for the client — *new* — see 4
- Staff crew: How it went: three questions, on their To do — *new* — see 6
- Office: Invoice (Waits on how invoicing is done today) — *Paused*
- The app: Taken as done 14 days after, if nothing is out — *Needs work* — see 1

## 2. Quoting and the client

From an enquiry to the client’s answer, and what happens to the quote after the yes. Quote email and accepting online are both on in live.

**1. Start**

- Client: Enquiry by email
- The app: Claude drafts it: our kit first, questions to ask — *On in live, reaching people* — *new*
- Office: Build from the job, start empty, or from a similar past gig — *new*

**2. Build**

- Office: Lines on the row: kit, packages, crew, delivery each day — *new*
- The app: Accessories come with kit; Usually with it; who is free — *new*
- Office: LED screen builder and the crew’s wiring plan — *new*

**3. Check**

- The app: Last time here: what crews said at this venue — *new*
- Office: Client side: line items and price each, on or off — *new*
- The app: Lines with no price hold Send; one amber box to look at — *new*

**4. Send**

- Office: Send: email with the PDF, staff ticked to copy in — *On in live, reaching people* — *new*
- Office: Done another way: PDF, sent by hand
- The app: Watches a week for a bounce, delay or reply — *On in live, reaching people*

**5. Client**

- Client: Opens the link and accepts with a PO number, or asks for changes — *On in live, reaching people* — see 5
- Client: Replies or rings: yes, no, or changes
- The app: Accepted online reaches Home and the bell

**6. Answer**

- Office: Client accepted: Confirm job
- Office: Turned down: Mark lost, with why
- Office: Amend quote: a new version
- The app: A sent quote holds kit twice as long as its prices, then a follow-up task

**7. After the yes**

- Office: The job has changed: amend, or leave it off — *new*
- The app: Kit added at the pick list is told to the office — *new*
- Office: Invoice from the quote — *Paused* — see 9

## 3. Booking crew

Roles are set up once, offers go at a grade and a day rate, and the app warns about rest before anything is sent. Staff answer in the app, freelancers on their link.

**1. Set up**

- Office: Crew › Roles: a price and day rate for each grade — *new*
- Office: Crew › Skills: grade one skill across everyone — *new*

**2. Ask**

- Office: Add a role: grade needed, call and finish time — *new*
- Office: Offer: suggested by grade and who is free, rate per person — *new*
- The app: Warns: 7th day in a row, under 11 hours rest — *new*

**3. Reach them**

- The app: Google invite to hold the day, naming the rate — *On in live, reaching people* — *new*
- The app: WhatsApp with Yes and No (Only to the test numbers) — *In test only*
- Staff crew: Offers waiting on you, on Home and on your phone — see 8
- Freelancers: Their link: the offer, the rate, the days

**4. Answer**

- Staff crew: Accept all days, some days, or can’t do it
- Freelancers: Accept, some days, ask another rate, or no — *On in live, reaching people*

**5. Settle**

- Office: Next: Confirm the yes, or answer a rate
- The app: Booked: own invite copy and the call sheet — *On in live, reaching people*

**6. Changes**

- The app: Job moves day: everyone asked again — *new*
- Freelancers: Can’t make it, from their booking
- Office: Release, withdraw, or offer again

**7. On the day**

- Staff crew: I'm here and Finished; running late — *new* — see 7
- Freelancers: Same on their link; help with kit; photos — *new*
- Office: Hours on site, long days picked out, beside what’s owed — *new* — see 7

## 4. Kit, sub-hire and vans

Kit is held from the day before to the day after. Shortages are worked out ahead and hired in from suppliers, whose kit goes out and back with ours.

**1. Plan**

- Office: Add kit: its accessories ticked under it — *new*

**2. Short?**

- The app: Shortages: how many to hire, and the day to order by — *new*
- The app: Warns whoever runs stock in the bell — *new*
- Office: Buy or hire: what we keep hiring in — *new*

**3. Hire in**

- Office: Hire in: an order, a PO on our letterhead — *new*
- Suppliers: Gets the PO by email from the office (The app tells suppliers nothing)
- Warehouse: Book their kit in, short or damaged noted — *new*

**4. Van**

- Office: Book a van and a driver — *new*
- The app: Load weight against the van’s payload — *new*
- The app: A task for the driver, with when it leaves — *new*

**5. Going out**

- Warehouse: Pick list on the phone: scan bar, department buttons — *new*
- The app: Untested or failed kit can’t go out — *new*
- Warehouse: Add kit the quote missed — *new*

**6. Coming back**

- Warehouse: Coming back: every line on the job; never scanned out asks Count back, Didn’t go or Missing; Finish check back — *new* — see 1
- Warehouse: Report damage with photos; missing — see 2
- Office: Consumables settled as used — *new*

**7. Settle**

- Warehouse: Back to the supplier — *new*
- Office: Statement: charges, VAT, photos — *new*
- Client: Gets the statement (Email off: the office sends the PDF and marks it Sent another way) — *Switched off in live* — see 4

## 5. Stock: from a photo to a label to a test

How a product comes in, gets finished, labelled, counted, tested and earns its keep. The printers are wired up in the app; none has printed for real yet.

**1. Arrives**

- Warehouse: Add products from a photo or the webcam — *new*
- Office: New product from a quote line — *new*
- The app: Claude names everything in the photo — *new*

**2. Finish it**

- The app: Fill in with Claude: weight, power, value — *new*
- Warehouse: Photos, colour, length, accessories, help on site — *new*

**3. Label it**

- Warehouse: One press prints a product’s labels on the label printer — *Built, not tried for real* — *new* — see 10
- Warehouse: Cable labels: heat-shrink on the Brother, by the relay — *Built, not tried for real* — *new* — see 10
- The app: A run remembers what it printed — *new*

**4. Count it**

- Warehouse: Count bay by bay; a scan puts the label on — *new*
- Warehouse: Print a shelf’s labels from the count — *new*

**5. Keep it working**

- Warehouse: PAT, thorough and function tests; test after every job — *new*
- Warehouse: Faults and repairs; Gone wrong before — *new*
- The app: Tests due become To do rounds before kit leaves — *new*

**6. Decide**

- Office: Earnings and days out for each product — *new*
- Office: Categories, colours, combine products typed twice — *new*
- Office: Buy or hire, purchase list — *new*

## 6. To do and planning the week

One list of what wants doing, under Home. Most of it the app works out and ticks off itself; the office plans it onto people and days.

**1. Raised**

- The app: Job steps, kit short, tests, counts, purchases, sub-hire, vans — *new*
- The app: Claude’s questions, with an answer box — *On in live, reaching people* — *new*
- Office: Anyone on staff writes one; it can repeat — *new*

**2. Given**

- Office: Give with one press; mark Do first — *new*
- The app: Yours now: in the bell and on the phone — *On in live, reaching people* — *new*

**3. Planned**

- Office: Plan the work: people by days, hours against the day — *new*
- Freelancers: Your tasks on their link, on warehouse days — *new*

**4. Done**

- Warehouse: Do it where it is done: it ticks itself — *new*
- Warehouse: Tick a written task, with Undo — *new*
- Freelancers: Done: said done, staff record it — *new*
- The app: A planned day passes: back under To plan — *new*

**5. Not needed**

- Office: Dismiss, with Undo and Bring back — *new*
- The app: Tell whoever had it — *Waiting on a go* — see 11

## 7. Joining the crew, and working with us

From the public Apply page to a vetted freelancer with a link, and the staff side: sign-in, leave and the apps.

**1. Apply**

- Freelancers: Apply page: skills as pills, payment details — *On in live, reaching people*
- The app: Emails the applicant; one that didn’t go is said — *On in live, reaching people*
- The app: New application on Home and the Crew badge

**2. Take on**

- Office: Take on, then Mark as vetted
- Office: Grade each skill — *new*

**3. Set up**

- Office: Send their link; a new phone asks for a code — *On in live, reaching people*
- Freelancers: Keep their own details and payment; documents
- Staff crew: Sign in with Google: web, iPhone, Android — *new*

**4. Working**

- Freelancers: Offers, bookings, call sheets, calendar feed
- Staff crew: Trophies, the leaderboard, sparks — *new*

**5. Time off**

- Staff crew: Ask for leave or a day in lieu — see 12
- Office: Approve; days off block offers
- Freelancers: Days off and a busy calendar

## What reaches people in live

- Google Calendar: job days written: On in live, reaching people
- Crew invites to hold the day, naming the rate: On in live, reaching people
- Quote email from operations@ (2 staff copied in): On in live, reaching people
- Clients accept online: On in live, reaching people
- Apply page takes applications: On in live, reaching people
- Messages to crew, opened for the office: On in live, reaching people
- Claude in the app and the mailbox: On in live, reaching people
- A code on a freelancer’s new phone: On in live, reaching people
- Phone and browser notifications: On in live, reaching people
- WhatsApp offers: In test only
- Damage statement email: Switched off in live
- Timesheets: Switched off in live
- Invoicing: Paused

## Broken and weak flows, most important first

Nothing here has been changed.

### 1. Nobody has to finish checking kit back in (Fixed since the review)

*Pick list › Coming back; the job’s Back stage.* Since 1.375.0 Coming back lists the job’s whole kit and asks about kit never scanned out, so this is no longer broken. But a line nobody answers doesn’t hold the job open: it is taken as done 14 days later with kit still unchecked. In live, 4 of 7 past jobs with kit had no count out at all.

Done: Fixed in 1.377.0: Finish check back with a name and the day, once every line is answered; a job with kit stays in Back until someone finishes it. (`shared/src/sync/pick-view.ts (stillOut counts only kit out); shared/src/steps.ts SETTLED_AFTER_DAYS`)

### 2. Missing kit is never chased (Fixed since the review)

*Coming back › Missing; a freelancer’s Tell the warehouse.* A missing report shows under repairs and as a Find task, but nobody is told, it has no value, and it never ends. A report from a freelancer’s link is not tied to the job, so it never reaches that job’s damage and loss statement.

Done: Fixed in 1.378.0: a missing report reaches the bell of the office, directors, the warehouse head and whoever has the job’s Back in, with what it costs to replace; its Find task is due a week on and shows late after. (`server/src/crew (link fault report has no job)`)

### 3. Ways of reaching people are on in live before launch (Fixed since the review)

*Admin › Connections and Company, in live.* Read from live today: quote email, accepting online, the Apply page, messages to crew, Claude, freelancer link codes and phone notifications are all on. The standing rule is that the app contacts nobody until launch. They may be on by choice; it is worth a look before the warehouse move.

Done: Settled: Colly kept them all on by choice on 14 December. Nothing to build.

### 4. The damage statement can’t be emailed while quotes can (Fixed since the review)

*Job › Kit › Damage and loss.* Quote email is on in live but the statement’s email is off, so the office downloads the PDF and sends it from their own mail, and the app doesn’t know it went.

Done: Fixed in 1.379.0: Sent another way beside Download, with when and by whom. The statement’s email stays off.

### 5. A client can only say yes on their link (Fixed since the review)

*The client’s quote link.* The link takes a yes with a PO number. A client who wants changes or to say no has to email or ring, and the office types it in. The reply is caught by the mailbox, but the link itself is a dead end for anything but yes.

Done: Fixed in 1.379.0: Ask for changes on the link, kept on the version in their words, on the quoting step owner’s bell and on To do as Amend the quote until a new version goes. (`server/src/finance/accept-routes.ts`)

### 6. How it went is easy to skip (Fixed since the review)

*Job page after the show; crew chief’s link.* The three questions wait on the job page and the crew chief’s link, but they are not on anyone’s To do and nobody is prompted, so Last time here fills only when someone remembers.

Done: Fixed in 1.379.0: Say how it went is on To do for whoever ran the show or was booked on it, for two days, until they say. (`shared/src/sync/todo.ts (no debrief rows)`)

### 7. Hours on site are kept but go nowhere (Fixed since the review)

*Job › Crew › Hours on site.* Crew press I’m here and Finished and long days are picked out, but the hours don’t reach Money › Owed or a timesheet (timesheets are off), so overtime is seen and then lost.

Done: Fixed in 1.379.0: Money › Owed shows each freelancer’s hours on site over 45 days, with days over twelve hours and time past the planned finish.

### 8. Staff crew aren’t told of a new offer on their phone (Fixed since the review)

*Staff offers; phone notifications.* Phone notifications cover a stage or a task given to someone, not a crew offer. A staff member sees an offer only when they open Home, or in the Google invite.

Done: Fixed in 1.379.0: an offer goes to their phone as Offered, once its Undo wait is over, through the same switch. (`server/src/push/sender.ts`)

### 9. Money stops at the accepted quote (Paused)

*After the yes.* Invoicing is paused, so damage charges, sub-hire costs, hours and kit added later never meet an invoice. Paused by decision until the way it is done today is known.

First move: Nothing until invoicing is picked up.

### 10. No label has been printed for real (Built, not tried for real)

*The label printer and the Brother.* Printing over the internet, over the warehouse Wi-Fi, peeled labels and the Brother relay are all built and none has run on the real printers or phones. The warehouse move is when they’ll first be used.

First move: One test print of each way on the day the printers are set up.

### 11. Nobody is told when their task is dismissed (Waiting on a go)

*Home › To do › More › Dismiss.* A dismissed task leaves the list of whoever had it with no word. The bell for it is the third to-do addition, waiting for the go.

First move: Already planned.

### 12. Leave asked in December for January shows the wrong year (Fixed since the review)

*You › Leave.* After a request for January made in December, the page says it is under My requests while showing this year’s list, where it isn’t.

Done: Fixed in 1.379.0: the page moves to the year of the request just made.
