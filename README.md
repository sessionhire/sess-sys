# Session Hire

Management system for Session Hire, an Irish A/V rental company: event
booking and planning, warehouse and stock, crew booking, and light finance.
Offline-first web app for phone and laptop, coexisting with Google Calendar
during the move and handing off to [Crewbox](https://github.com/legofsalmon/crewbox)
on site.

It has been live since autumn 2026 and, from 1 January 2027, is the
company's one system for every job quoted from that day. What it does,
as of the end of December 2026 (version 1.43x; Admin › What's changed in
the app, and [shared/src/changelog.ts](shared/src/changelog.ts), list
every version in plain words):

- **Jobs:** enquiries, quotes and confirmed work with their phases,
  venues and clients; a board, a week and month planner, and a master
  calendar; each job's stages and tasks with who has them; documents,
  photos and a 3D plan of the venue.
- **Quotes:** priced lines for kit, crew, delivery and subsistence, an
  LED screen builder, a PDF and an email to the client, and a page where
  the client accepts online.
- **Crew:** staff and freelancers with skills, grades and documents;
  calls and offers answered on a private link, by calendar invite or in
  the app; call sheets, timesheets and leave; roles that decide what each
  person can change and read.
- **Stock and warehouse:** the catalogue, numbered items and counts,
  labels, scanning with a phone's camera, pick lists out and back with no
  signal, faults, tests and inspections, sub-hire and purchases, vans.
- **Money:** margins by job and month, what is quoted and not yet
  billed, hire rates and replacement values. Invoicing stays in the
  accounts package.
- **Around it:** a shared to-do list, a history of every change, nightly
  backups with a test restore, a status page, and Claude reading the
  operations mailbox and drafting quotes, each behind its own switch.

It runs as one server (Fastify on Node, Postgres) on Railway, with the
web app as an installable page and thin iPhone and Android shells in
[app/](app). The same code runs offline on every device and syncs when
there is signal.

### Working on it

```bash
npm install
npm run dev            # the server and the web app, with an in-memory database
npm run typecheck
npm test               # shared and server tests (long: the pull request's checks run them too)
npm run build:web && npx playwright test e2e/<file>   # browser tests, against the built web app
```

[CLAUDE.md](CLAUDE.md) has the rules for a change: the design system,
the changelog entry and version every app change carries, and the
decision records in [docs/adr/](docs/adr). [docs/progress.md](docs/progress.md)
is the log of what was built and checked, newest first.

Start with the **Session Hire Blueprint**,
[docs/hub/index.html](docs/hub/index.html): one page that pulls together the
research, principles, architecture, stock tracking, roadmap and decisions,
with the full documents embedded. Open it in a browser. After editing any
markdown file in `docs/`, rebuild it with `node scripts/build-hub.mjs`.

### Deploying the blueprint on Vercel

Import this repo in Vercel; no settings are needed, `vercel.json` covers it.
The planned domain is `sh.letissier.ie`: add it under the project's
Domains settings and point a `CNAME` for `sh` at the target Vercel shows.
Each push rebuilds the page from the markdown in `docs/` (`npm run build`
writes `dist/index.html`). The page asks search engines not to index it,
but a production deployment is public to anyone with the URL unless you
turn on Deployment Protection in the Vercel project settings.

The source documents:

- [docs/architecture.md](docs/architecture.md): the design, what's built
  of it and what isn't, and what each role's device holds
- [docs/roadmap.md](docs/roadmap.md): the phased plan
- [docs/research/](docs/research/): competitor audit, today's booking process,
  and the Crewbox handoff
