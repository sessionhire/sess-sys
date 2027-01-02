# Data protection: record of processing and breach plan

These are drafts of two documents GDPR expects the company to keep. They were written after the security check of
24 November 2026 ([ADR 0193](adr/0193-payment-details-kept-locked.md)), from what the app does, for a director to
read, correct and adopt, and brought up to date on 23 December 2026
([ADR 0308](adr/0308-the-privacy-page-says-what-is-switched-on.md)). They are not legal advice: for the lawful bases,
what someone can't eat and the PPS number question in particular, check with the accountant or a data protection
adviser.

What everyone else reads is the privacy page, at `/privacy` on the app's address. It says the same as this in fewer
words, and the server draws it from what is switched on, so the two are changed together.

**This covers what the app does and the services it uses.** Anything the company uses beside it, such as accounts,
payroll, spreadsheets, forms, or booking travel and insurance, is for a director to add: to the tables here, and to
"Who else we give it to" on the page (`server/src/privacy/page.ts`).

## Record of processing (GDPR article 30)

**Controller:** the company that trades as Session Hire. Its legal name, CRO number and registered office are under
Admin › Company. **Contact for data questions:** the office email set there.

| Who | What we keep | Why, and the lawful basis | Who sees it | How long |
| --- | --- | --- | --- | --- |
| **People who apply to join the crew** | Name, email, mobile, roles, day rate, how they trade, where they're based, what they say about their experience. Optionally their PPS number, VAT number and bank account, kept locked. | To decide whether to offer them work. Basis: steps they asked for before a contract (6(1)(b)). | Directors, the office and heads of department. | Deleted when they're turned down, or after 6 months if nobody answers. |
| **Crew (freelancers)** | Name, contact details, photo, home address, roles and grades, rates, the company they trade as, offers and answers, bookings, days off, hours on site, timesheets, documents such as certificates, running-late notes, the office's notes on them, optionally their own calendar's busy times. What they wrote or did for a job on their link: a debrief, a load-out check, photos. | To offer them work, run the jobs, and pay them. Basis: contract (6(1)(b)). Telling Revenue what was paid: legal obligation (6(1)(c)). Sharing their own calendar: consent (6(1)(a)), and they can stop it on their page. | Directors, the office and heads of department; rates to heads only if a director lets them. Other staff see names, photos and mobiles, and who's working or away on which days. Crew booked on a job see each other's names and the mobile of whoever is in charge, who sees everyone's. | Until they ask, also after they leave the crew list. What they said of running late, 30 days. Payment records, 6 years after the end of their year (tax law). |
| **Crew and staff: what's locked** | PPS number, VAT number and bank account (ADR 0193); passport number and date of birth (ADR 0228). All optional. | To pay them, and to book travel, insurance or a venue's pass that asks for a passport. Basis: contract (6(1)(b)); PPS number, legal obligation (6(1)(c)), and see below. | Masked for the office; in full for directors only, each time recorded. The person sees their own masked. | Deleted when they leave the crew list, or after 12 months with no booking or offer. |
| **Crew and staff: what they can't eat** (ADR 0228) | A line in their own words. Optional. | To feed them on a job. It can say something about health or belief, which the law protects more: basis for an adviser to confirm, taken here as their explicit consent (9(2)(a)). | As their contact details. | Until they ask. |
| **Who to ring for them** (ADR 0228) | The name and phone of someone close to them, given by them. | To ring if they're hurt. Basis: legitimate interest (6(1)(f)). | As their contact details. | Until they ask. |
| **Crew: how we reach them** | The offers, invites, WhatsApp messages, notifications and emails the app sent, and whether each arrived; the phones their private link was opened on, and the codes sent to check them (ADR 0114); the phones and computers they signed in to their own page on with a code, and the codes (ADR 0312). | To know an offer arrived, and that a link is used by the person it was made for. Basis: legitimate interest. | Whether an offer arrived, whoever sees the offer. Where they're signed in, directors, the office and heads of department. The phones their link remembers and the codes, nobody: only the app reads them. | Messages, until they ask; a remembered phone or a sign-in 400 days after it was last used; when a code was sent, two days. |
| **Staff** | As crew, with leave. Their name, email, picture and account number from Google when they sign in, and the phones and computers they signed in on. Each change they make, with their name on it. | Employment contract; keeping the app safe and knowing who changed what: legitimate interest. | As crew. Everyone who signs in sees which days they're away; what they wrote about it, directors, the office and heads of department. | While employed, then as employment law asks: leave 3 years after the end of its year. A sign-in, up to 400 days after it was last used. |
| **Staff and crew, as they use the app** (ADRs 0215, 0324) | Each screen a member of staff opens: when, the kind of screen (never which job or person it showed), their account and role, phone or desk. While someone has the app open, the screen it is on now (ADR 0318), held in memory and not kept. For a freelancer, each part of their own page they open or send from: when, which part (never which job), and who, once the phone has opened their link before or they've signed in with a code; not where it's the office looking. A client's quote page and the Apply page are only counted, with nobody to them. | To see where the way people work differs from the way the app expects, and fix the app. Basis: legitimate interest (6(1)(f)); staff are to be told, the privacy page tells crew, and a director can turn it off under Admin › Use. Never used to measure anyone's work. | Directors only. Kept in the app's own database; no outside analytics service. A director can download the paths, with names, as a spreadsheet file (ADR 0218): once downloaded it is theirs to look after and to delete. | 90 days, then only a count for each day and screen, with nobody named. Deleted with the account, or the person, when someone is erased; a freelancer's is in the file of everything held on them. |
| **Everyone who signs in, as trophies and the leaderboard** (ADRs 0225, 0227) | Nothing new: counts read from the history every change is already kept in (items picked, checked in and counted, labels, products finished, safety tests, faults, job photos) and from bookings (gigs worked). The first person ever to play a hidden game, freelancer or staff: who, which game and when, for directors (ADR 0320); nobody after them is kept. Which trophies a person has been shown. Whether they've left the leaderboard. For staff and freelancers who play a hidden game, their best score at it (ADRs 0237, 0341). Counts only, never how fast. | To make routine work a little more rewarding, as the company asked. Basis: legitimate interest (6(1)(f)), balanced by short names, counts only, and anyone being able to leave the board from You, or for a freelancer from the card a game ends with; a director can turn the board off. Never used to measure or judge anyone's work. | Your own trophies: you. The leaderboard: everyone who signs in, as first name and initial with each count; someone who has left it isn't on it. A game's board: whoever has just played it. | Read when asked, nothing kept but what was shown and the opt-out, deleted with the account. |
| **Clients, venues, suppliers and their contacts** | Names, emails, phones, addresses, quotes, orders, jobs, and the emails that sent them. When a client answers a quote online: the name typed, when, and the kind of phone or computer. | To quote, run and bill jobs, and to know who accepted what. Basis: contract; for a contact at a company, legitimate interest. | Staff; prices and bills, directors and the office. | While the company deals with them, and 6 years for the money records. |
| **Anyone who emails the operations mailbox** (ADRs 0098, 0200), while Claude is on | The email stays in the mailbox. The app keeps who it's from, its subject, a short summary and any questions beside the job; and a log of what Claude read and decided. | To answer enquiries and quote. Basis: legitimate interest, or steps towards a contract. | Directors and the office. | The log 90 days. A summary while its job is kept, and gone when anyone is erased. |

**PPS numbers.** Under section 262 of the Social Welfare Consolidation Act 2005 a business may keep one only for
dealing with Revenue or Social Protection about that person, such as payroll or Form 46G. Admin › Company ›
Applications to join › Ask for PPS numbers turns the question off everywhere if the accountant says the company won't
use them that way. They are never used to identify anyone.

**When someone leaves.** Taking them off the crew list deletes what's locked at once, and keeps the rest until they ask. If the
company would rather the rest went by itself after a time, how long is for a director to choose.

**Where it's kept, and who processes it for us.** The page names each of these while it's in use, and a test fails when
the code reaches a company that isn't on it (`server/src/privacy/services.ts`). What each says of itself was looked up
on 23 December 2026: look again each year, or when one changes its terms.

| Service | What it does, and what it's sent | Where | Its data processing agreement |
| --- | --- | --- | --- |
| Neon, part of Databricks, through Vercel | The database: everything above | Frankfurt; both are American companies | Part of the terms of each: [Neon](https://neon.com/faqs/neon-dpa-gdpr-compliance), [Vercel](https://vercel.com/legal/dpa) |
| Railway | Runs the app, and keeps the files and the locked backups. Its own log of visits has internet addresses | EU West (Netherlands); an American company, its log in the United States for up to 90 days | Signed separately, by both: [Railway](https://railway.com/legal/dpa) |
| Google Workspace | Sign-in, email, calendars and the invites they send | EU and elsewhere, the United States among them | Google's data processing terms, accepted in the Admin console |
| Google, in the phone apps | Reads barcodes on the phone. [Tells Google](https://developers.google.com/ml-kit/android-data-disclosure) how well it ran and what phone it was on, never the picture | On the phone | None: it's sent nobody's details |
| Anthropic (Claude), while it's on | The words of emails to the operations mailbox and who they're from and to; notes on jobs; names of clients, venues and jobs. Never the crew list, payment or passport details, documents, or the files on an email | United States; [deleted within 30 days](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data) unless its safety rules or the law need longer; not used for training | Part of its [commercial terms](https://www.anthropic.com/legal/commercial-terms), with the EU's standard clauses: [its agreement](https://www.anthropic.com/legal/data-processing-addendum) |
| Current RMS, while the app reads it | The old quotes, jobs and stock, and clients' details, which the app reads and never writes | A British company, on Amazon's servers | [What it says](https://www.current-rms.com/gdpr-information); ask it for the agreement |
| Meta (WhatsApp) | Messages the office sends from its own phone; and, once turned on, offers the app sends to crew who haven't turned it off | An American company | WhatsApp Business terms |
| Apple, Google, Microsoft and Mozilla, while notifications are on | Notifications to staff's phones and browsers: a job's name, its days, what needs doing | As each phone and browser does | Part of each one's terms for developers |
| Sentry, while it's set up | Error reports: what failed, on which screen, what kind of device. Nothing anyone typed, and never who they are | Should be the EU region: Admin › Status says whether it is | Accepted separately: [Sentry](https://sentry.io/legal/dpa/) |
| OpenStreetMap | Draws maps and finds addresses: the internet address of whoever opens a map, and the address of a venue looked up | Britain and elsewhere | None: a public service |
| Digital Matter, while trackers are on | Where tracked kit is, never who has it | As it says | Its terms |

**Outside the EU.** Google, Meta, Vercel, Databricks and Sentry each say they have joined the EU–US Data Privacy
Framework ([Google](https://policies.google.com/privacy/frameworks),
[Meta](https://privacycenter.instagram.com/policies/data_privacy_framework),
[Vercel](https://vercel.com/changelog/vercel-is-now-certified-under-the-eu-us-data-privacy-framework-dpf),
[Databricks](https://www.databricks.com/legal/dpf)). The General Court upheld it in September 2025; an appeal was still
to be decided when this was written. Anthropic's agreement has the EU's standard clauses instead, and the Commission
accepts that the United Kingdom protects details as the EU does.

**When someone asks.** There is a month to answer, and it's free.

| They ask to | What to do |
| --- | --- |
| See what we have, or have a copy | Crew see theirs from their own page: "See everything we hold on you" opens it as a page in words, with the same as a file to download beside it. Both end with what isn't in them, which the office gives on request: passport and payment details in full, emails, notes on jobs, changes one by one. For anyone else, look in the app and in the mailbox. |
| Correct it | Crew change their own contact details on their page; the office changes the rest. |
| Delete it | Archive them, then Erase details ([ADR 0027](adr/0027-erasing-a-person-on-request.md)): it says what the law makes us keep, and until when. |
| Stop something | On their page: offers on WhatsApp, and sharing their calendar. Where a game ends: its leaderboard. On You: the leaderboard. Anything else, the office. |

**How it's kept safe:**
- Payment and passport details are locked with AES-256-GCM under a key that lives only in Railway's settings.
- Backups are locked again as a whole, under a key of their own; they and Download everything hold only the locked form
  of what's locked.
- Only signed-in staff can use the app, and the server holds back what each role doesn't need.
- Every change, and every full view of payment or passport details, is in History.
- Everything is sent only over HTTPS.

## Breach plan

A breach is any time personal details are lost, seen by someone who shouldn't see them, or changed without
permission. Examples: a laptop or phone signed in to the app is stolen; a crew link is posted publicly; someone gets
into Railway, Neon or the Google account; the database or a backup is copied.

1. **Whoever notices tells a director at once**, by phone. The director decides from here.
2. **Stop it getting worse within the hour.**
   - Sign the lost device out: a director opens the person on Crew, then the Details tab, and under **Signed in to
     the app** presses Sign out everywhere. For a freelancer's, whoever books crew can do it, in the same place.
     The device clears the app's copy of the company's data the next time it reaches the server (ADR 0350); a device
     that stays offline keeps what it had until then, so say in the record whether it has been online since.
   - Give the person whose link leaked a new one, on their page on Crew: the old one stops at once.
   - Change passwords, and turn on two-step sign-in where it's missing.
   - If the database and the payment details key could both have been taken, change the key at once. Put the current one in `PAYMENT_DETAILS_KEY_OLD` and a new random one in `PAYMENT_DETAILS_KEY`, and deploy.
3. **Write down what happened**, in one place: when it was noticed, what was exposed and about how many people, and what was done. History in the app shows who changed or looked at what.
4. **Report it to the Data Protection Commission within 72 hours** of noticing, at dataprotection.ie, unless it's unlikely to put anyone at risk. Bank details, PPS numbers or passport numbers exposed in a readable form count as a risk. If you don't yet know everything, report what you know and add the rest later.
5. **Tell the people affected without delay** if it's likely to put them at high risk, such as bank details, PPS numbers or passport numbers that could be read. Tell them in plain words what happened, what it means for them (for example, to watch for payments or emails asking them to change bank details), and who to contact.
6. **Afterwards**, note what would stop it happening again, and do it.

Keep this plan, and the record of every breach even if it wasn't reported, for the DPC to see if it asks.
