import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IdentityDetails, PaymentDetails } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { sealIdentity } from '../src/crew/identity.ts'
import { sealPayment } from '../src/crew/payment.ts'
import { getPerson } from '../src/crew/store.ts'
import type { Db, Queryable } from '../src/db.ts'
import { IDENTITY_SEEN_ACTION, PAYMENT_SEEN_ACTION } from '../src/history-words.ts'
import { ACCOUNT_PARTS, LEFT_OUT, ownData, PERSON_PARTS } from '../src/privacy/own-data.ts'
import { PRIVACY_CHANGED, renderPrivacy } from '../src/privacy/page.ts'
import { privacyFacts, SERVICES, type PrivacyFacts } from '../src/privacy/services.ts'
import { ident } from '../src/tables.ts'
import { server } from './people.ts'
import { AT, DAY, everythingOf, NAMES_A_PERSON, NEXT, put, saying, type Kept } from './places.ts'

/**
 * What the company says about people's details stays true as the app grows (ADR 0308). The public page names every company
 * the app can reach, by its addresses and its packages; its words follow what's switched on; and "Download everything we
 * hold on you" has every place in the database that says a person or their account. Something new that isn't in either
 * fails here, with where to say it.
 */

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

/** Addresses and names in the code that aren't a company we send anything of anyone's to, and why each isn't. */
const SENT_NOTHING: Record<string, string> = {
  'server.letissier.ie': 'The app itself.',
  'shdemo.letissier.ie': 'The copy of the app the stores try.',
  '127.0.0.1': 'The computer the code runs on.',
  'example.com': 'An example, in the made-up data.',
  'app.example.com': 'An example, in a message to whoever sets the server up.',
  'crew.sessionhire.com': "The end of each event's id in a crew calendar: a name, not an address.",
  'com.sessionhire.app': "The phone apps' own name.",
  'urpq9675k6.com.sessionhire.app': "The iPhone app's, with its maker's number.",
  'github.com': 'This code, its notes and its guides.',
  'raw.githubusercontent.com': 'The list of versions of this code.',
  'design-system-colly.vercel.app': "Which version of the design system is current, for a check of this code's copy.",
  'www.theaa.ie': "The day's fuel prices, read from its page.",
  'www.dataprotection.ie': 'Whoever is unhappy with us complains to it: a link.',
  'support.google.com': "Google's own steps for making a calendar: a link.",
  'apps.apple.com': "Where a phone gets d&b's ArrayCalc Viewer (ADR 0342): a link.",
  'play.google.com': 'The same, for Android.',
  'www.w3.org': "The name of a file's format.",
  'api.github.com': 'Where each bug and idea is at (ADR 0322): that there is one, and which of the two, never who sent it or what they wrote.',
  'schemas.microsoft.com': "The name of a file's format.",
  'www.apple.com': "The name of a file's format.",
  'v1.weblink.zebra.com': "What the label printer calls its way in to our own server.",
  'v1.raw.zebra.com': 'The same.',
  'v1.config.zebra.com': 'The same.',
}

/** Packages that run on our own server or in the app and send nothing to anyone. */
const RUNS_HERE = [
  '@capacitor/android', '@capacitor/app', '@capacitor/browser', '@capacitor/core', '@capacitor/ios', '@electric-sql/pglite', '@fastify/compress', '@fastify/rate-limit', '@fastify/static',
  '@fastify/websocket', '@fontsource/archivo', '@fontsource/ibm-plex-mono', '@fontsource/ibm-plex-sans', '@node-projects/acad-ts', '@sh/shared', '@zxing/library', 'aws4fetch', 'fastify', 'fflate', 'fzstd', 'ical.js', 'jsqr',
  'leaflet', 'meshoptimizer', 'pdfjs-dist', 'pdfkit', 'pg', 'react', 'react-dom', 'three', 'tsx', 'uqr', 'zod',
]

describe('the companies the privacy page names', () => {
  it('has every address in the code, but for those sent nothing of anyone’s', () => {
    const found = new Map<string, string>()
    for (const dir of ['server/src', 'web/src', 'shared/src'])
      for (const file of readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })) {
        if (!/\.(ts|tsx|mjs)$/.test(file) || file === join('privacy', 'services.ts')) continue
        // A line that is only a comment is a note to whoever reads the code.
        const text = readFileSync(join(ROOT, dir, file), 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, '')
        const whole = text.matchAll(/\b(?:https?|wss?):\/\/((?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)
        // On its own in quotes, with three parts or more: two is an email address's end, or a file's name.
        const named = text.matchAll(/['"`]\.?((?:[a-z0-9-]+\.){2,}(?:com|org|net|io|dev|ie|eu|app|cloud))(?=['"`/:])/gi)
        for (const m of [...whole, ...named]) found.set(m[1]!.toLowerCase(), join(dir, file))
      }
    const known = [...SERVICES.flatMap((s) => s.hosts ?? []), ...Object.keys(SENT_NOTHING)]
    expect([...found].filter(([host]) => !known.includes(host)).map(([host, file]) => `${host}, in ${file}`), 'Say who this is in server/src/privacy/services.ts, so the page names them').toEqual([])
    expect(known.filter((host) => !found.has(host)), 'Gone from the code: take these off the list').toEqual([])
  })

  it('has every package that reaches one', () => {
    const used = ['server', 'web', 'app', 'shared'].flatMap((dir) => Object.keys((JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')) as { dependencies?: object }).dependencies ?? {}))
    const known = [...SERVICES.flatMap((s) => s.packages ?? []), ...RUNS_HERE]
    expect(used.filter((p) => !known.includes(p)), 'Say in server/src/privacy/services.ts who it sends to, or that it runs here above').toEqual([])
    expect(known.filter((p) => !used.includes(p)), 'Gone: take these off the list').toEqual([])
  })
})

const NOTHING_ON: PrivacyFacts = { office: undefined, ppsn: false, claude: false, mailbox: false, whatsapp: false, push: false, dayCards: false, screens: false, trackers: false, errors: null, rms: false, locked: false }
const ALL_ON: PrivacyFacts = { office: undefined, ppsn: true, claude: true, mailbox: true, whatsapp: true, push: true, dayCards: true, screens: true, trackers: true, errors: 'eu', rms: true, locked: true }
/** The page's words, as someone reads them: what's between the tags of its main part, which has no script or style in it. */
const words = (f: PrivacyFacts) => {
  const [, main = ''] = /<main[^>]*>([^]*)<\/main>/.exec(renderPrivacy(f)) ?? []
  return Array.from(main.matchAll(/(?:^|>)([^<>]+)/g), (m) => m[1]!)
    .join(' ')
    .replace(/\s+/g, ' ')
}

describe('the privacy page', () => {
  it('says what is switched on, and nothing of what is not', async () => {
    // Proves: a company is named once the app uses it and not before, and what depends on it is said with it.
    const { app, db } = await server()
    const none = await privacyFacts(db.reads, {})
    expect(none).toMatchObject({ claude: false, mailbox: false, whatsapp: false, push: false, trackers: false, errors: null, rms: false })
    const quiet = words(none)
    for (const name of ['Neon', 'Railway', 'Google', 'WhatsApp', 'OpenStreetMap']) expect(quiet).toContain(name)
    for (const name of ['Anthropic', 'Claude', 'Current RMS', 'Sentry', 'Digital Matter', 'Mozilla', 'offers of work the app sends by itself']) expect(quiet, name).not.toContain(name)

    await db.query(
      `INSERT INTO settings (id, use_assistant, whatsapp_mode, phone_push) VALUES ('assistant', true, NULL, NULL), ('whatsapp', NULL, 'on', NULL), ('phone-push', NULL, NULL, true)
       ON CONFLICT (id) DO UPDATE SET use_assistant = EXCLUDED.use_assistant, whatsapp_mode = EXCLUDED.whatsapp_mode, phone_push = EXCLUDED.phone_push`
    )
    const set = { claude: true, rms: true, trackers: true, errors: 'https://key@o1.ingest.de.sentry.io/2' }
    expect(await privacyFacts(db.reads, set)).toMatchObject({ claude: true, mailbox: false, whatsapp: true, errors: 'eu', rms: true })
    // Claude reads the mail only once a mailbox is connected, and nothing at all without a key for it.
    await db.query(`INSERT INTO assistant_mailbox (id, state) VALUES ('main', 'on')`)
    expect(await privacyFacts(db.reads, set)).toMatchObject({ claude: true, mailbox: true })
    expect(await privacyFacts(db.reads, { ...set, claude: false })).toMatchObject({ claude: false, mailbox: false })
    expect(await privacyFacts(db.reads, { errors: 'https://key@o1.ingest.us.sentry.io/2' })).toMatchObject({ errors: 'elsewhere' })

    const all = words(ALL_ON)
    for (const s of SERVICES) expect(all).toContain(s.name)
    for (const said of ['deletes it within 30 days', 'offers of work the app sends by itself', 'PPS number', 'passport number and date of birth', 'home address', "what you can't eat"]) expect(all).toContain(said)
    expect(words({ ...ALL_ON, errors: 'elsewhere' })).toContain('those reports are kept in the United States')
    // Backups and files are said to be locked only while the server has the key that locks them (ADR 0388).
    expect(await privacyFacts(db.reads, {})).toMatchObject({ locked: false })
    expect(await privacyFacts(db.reads, { locked: true })).toMatchObject({ locked: true })
    for (const said of ['keeps its files and its locked backups', 'Backups are locked, and each is deleted within 13 months', 'The documents and photos we keep are locked where they are kept, as our backups are.']) {
      expect(all).toContain(said)
      expect(quiet).not.toContain(said)
    }
    expect(quiet).toContain('keeps its files and its backups, in the Netherlands')
    expect(quiet).toContain('Each backup is deleted within 13 months')
    expect(quiet).not.toMatch(/\block(ed)? (backup|where)/)
    // What Claude is sent of an email's files: their names, and never what is in them.
    expect(all).toContain("or what's in the files on an email, only the files' names")
    // The page anyone reads is that one, read afresh each time.
    const res = await app.inject({ url: '/privacy' })
    expect(res.headers['cache-control']).toBe('no-cache')
    expect(res.body).toContain('OpenStreetMap')
  })

  it('has moved its date on since its words last changed', () => {
    const said = [ALL_ON, { ...ALL_ON, errors: 'elsewhere' as const }, NOTHING_ON].map(words).join('\n').replace(/Last changed [^.]+\./g, '')
    const now = { changed: PRIVACY_CHANGED, words: createHash('sha256').update(said).digest('hex').slice(0, 12) }
    expect(now, "The page's words have changed: put today's date in PRIVACY_CHANGED (server/src/privacy/page.ts), then both here").toEqual({ changed: '2027-01-02', words: '5b39beabf991' })
  })
})

const GONE = 'ciara-4d1c'
const LINK = 'ciara-walsh-private-link-7f3a'
const KEY = 'a test key'
const PAY: PaymentDetails = { ppsn: '1234567T', vatNumber: 'IE9988776Q', accountName: 'Ciara Walsh', iban: 'IE29AIBK93115212345678', bic: '' }
const PASSPORT: IdentityDetails = { dateOfBirth: '1998-08-18', passport: 'PA7654321' }

/** What an account she signs in with has, in each place that names one. */
const accountRows = (id: string): Kept[] => [
  ['sessions', { id: 'secret-session', user_id: id, expires_at: '2031-01-01T00:00:00Z', user_agent: 'Phone' }],
  ['push_devices', { token: 'secret-push-token', user_id: id, web_keys: '{"auth":"secret-push-key"}' }],
  ['use_screens', { who: 'staff', user_id: id, screen: 'jobs' }],
  ['achievements_seen', { user_id: id, key: 'picker-1' }],
  ['game_scores', { user_id: id, game: 'one', best: 7 }],
  ['calendar_link', { id: 'main', state: 'off', app_key: 'key', connected_by: id, refresh_token: 'secret-calendar-key', tell_to: '{ciara@example.ie}' }],
  ['assistant_mailbox', { id: 'main', state: 'off', connected_by: id, refresh_token: 'secret-mailbox-key' }],
  ['company_accounts_link', { id: 'main', state: 'off', connected_by: id, refresh_token: 'secret-accounts-key' }],
  ['quotes', { id: 'q1', project_id: 'gala', version: 1, status: 'sent', lines: '[]', stands_by: id, stands_at: AT, accept_token: 'secret-accept-token' }],
  ['quote_emails', { id: 'mail', quote_id: 'q1', project_id: 'gala', version: 1, sent_by: id, from_address: 'o@example.com', to_addresses: '{client@example.com}', cc_addresses: '{Ciara@example.ie}', subject: 'Quote', pdf_base64: 'secret-pdf' }],
  ['damage_statements', { project_id: 'gala', emailed_at: AT, emailed_by: id, sent_otherwise_at: AT, sent_otherwise_by: id }],
  ['damage_emails', { id: 'dmg', project_id: 'gala', sent_at: AT, sent_by: id, from_address: 'o@example.com', to_addresses: '{client@example.com}', subject: 'Damage', message: '', gross_cents: 100, vat: true, pdf_base64: 'secret-pdf' }],
  ['job_billing', { project_id: 'ball', how: 'nothing', said_by: id }],
  ['mutations', { id: 'm1', client_id: 'laptop', name: 'kit.add', args: '{}', created_at: AT, status: 'applied', result: '{}', user_id: id }],
]

/** Ciara Walsh, with something of hers in every place that names a person or their account, beside Aoife and Dara. */
async function ciara() {
  const { app, db } = await server({ paymentKey: KEY })
  await put(db, GONE, everythingOf(GONE))
  await put(db, GONE, [
    ['people', { id: 'dara', kind: 'staff', name: 'Dara Quinn', email: 'dara@example.ie', link_token: 'dara-link' }],
    ['timesheets', { id: 'own', status: 'sent', days: '[]', sent: '{"days":[],"dayRateCents":null,"extras":[]}', sent_at: AT, sent_via: 'link', note: 'Parked in town.' }],
    // Hours she said for someone else, as whoever is in charge on the day can.
    ['site_times', { id: `first.${NEXT}`, offer_id: 'first', day: NEXT, arrived: '08:00', by_person: GONE }],
    // When a director looked at what's locked, and an answer she gave on her link.
    ...[PAYMENT_SEEN_ACTION, IDENTITY_SEEN_ACTION].map((name): Kept => ['mutations', { id: name, client_id: 'laptop', name, args: JSON.stringify({ personId: GONE }), created_at: AT, status: 'applied', result: '{}', user_id: 'u-dara' }]),
    ['mutations', { id: 'answered', client_id: `link:${GONE}`, name: 'offer.respond', args: '{}', created_at: AT, status: 'applied', result: '{}' }],
    ['applications', { id: 'again', first_name: 'Ciara', last_name: 'Walsh', email: 'CIARA@example.ie ', phone: '087 555 0110', payment_sealed: 'secret-sealed' }],
    ['users', { id: 'u-ciara', google_sub: 'g1', email: 'ciara@example.ie', name: 'Ciara Walsh' }],
    ['users', { id: 'u-dara', google_sub: 'g2', email: 'dara@example.ie', name: 'Dara Quinn' }],
    ['settings', { id: 'whatsapp', whatsapp_mode: 'test', whatsapp_test_to: '{+353 87 555 0110}' }],
    ...accountRows('u-ciara'),
  ])
  await db.query(`UPDATE people SET name = 'Ciara Walsh', email = 'ciara@example.ie', phone = '087 555 0110', link_token = $2 WHERE id = $1`, [GONE, LINK])
  // The first to play a hidden game is one row, by their person or their account: both here, so each is looked for.
  await db.query(`UPDATE games_first SET user_id = 'u-ciara'`)
  await db.query('UPDATE payment_details SET sealed = $2 WHERE person_id = $1', [GONE, sealPayment(KEY, PAY)])
  await db.query('UPDATE identity_details SET sealed = $2 WHERE person_id = $1', [GONE, sealIdentity(KEY, PASSPORT)])
  return { app, db, read: async (q: Queryable = db.reads) => ownData(q, (await getPerson(q, GONE))!, { current: KEY }) as Promise<Record<string, any>> }
}

/** The file as it would be if this place said Dara instead: changed, read, and put back. */
async function ifItWereDaras(db: Db, place: string, was: string, now: string, read: (q: Queryable) => Promise<Record<string, any>>) {
  const [table, column] = place.split('.') as [string, string]
  const undo = new Error('undo')
  let file: Record<string, any> | undefined
  await db
    .transaction(async (tx) => {
      // Their own calendar is kept under their id, so that goes with it.
      const { rows } = await tx.query(`UPDATE ${ident(table)} SET ${ident(column)} = $2 ${table === 'own_calendars' ? ', id = $2' : ''} WHERE ${ident(column)} = $1 RETURNING 1`, [was, now])
      expect(rows.length, `Give ${place} a row above`).toBeGreaterThan(0)
      file = await read(tx)
      throw undo
    })
    .catch((err) => {
      if (err !== undo) throw err
    })
  return file!
}

/**
 * Every column that holds a list or a record inside, where nothing that asks the database who a column names would find
 * anyone: the part of the file that has them, or why nobody is.
 */
const INSIDE: Record<string, readonly string[]> = {
  profile: ['people.certificates', 'people.emergency_contact', 'people.other_emails', 'people.skill_grades', 'people.skills'],
  applications: ['applications.skills'],
  jobs: ['offers.asked', 'offers.days', 'offers.noted_no'],
  timesheets: ['timesheets.days', 'timesheets.extras', 'timesheets.sent'],
  ownCalendar: ['own_calendars.busy'],
  // Who combining and erasing look for too, in server/src/office/listed.ts.
  inOurSettings: ['quote_settings.quote_cc', 'settings.whatsapp_test_to', 'settings.work_day', 'calendar_link.tell_to'],
  quoteEmailsCopiedToYou: ['quote_emails.cc_addresses'],
  'said at its end: every change, one by one': ['changes.data', 'mutations.args', 'mutations.result'],
  'said at its end: emails, and what our notes on a job say': ['assistant_lists.items', 'mail_notes.advice', 'mail_notes.questions', 'mail_reads.did'],
  'said at its end: as a contact at a client, a venue or a supplier': [
    'clients.contacts', 'suppliers.contacts', 'venues.contact', 'quotes.changes_earlier', 'quotes.for_job', 'damage_emails.to_addresses', 'damage_statements.emailed_to', 'quote_emails.to_addresses', 'quote_emails.bounced_to',
    'quote_emails.delayed_to',
  ],
  'left out: it opens something': ['push_devices.web_keys'],
  // The email as it was handed to Gmail, kept until Gmail says whether it went (ADR 0362), a week at most: once it has gone it is a quote email or a damage statement, above.
  'left out: an email while it is being sent': ['damage_email_sends.held', 'quote_email_sends.held'],
  nobody: [
    'assistant_mailbox.scopes', 'counts.items', 'counts.products', 'counts.summary', 'counts.unknown', 'crew_calls.call_times', 'crew_calls.needs_certificates', 'day_cards.card', 'job_photos.tags', 'job_stops.calls', 'job_stops.offers', 'load_outs.short', 'fly_sheets.content', 'fly_sheets.issued',
    'mail_threads.drafted_lines', 'models.accessories', 'models.aliases', 'models.not_same', 'models.panel', 'packages.items', 'projects.cabled', 'projects.hire', 'quote_emails.seen_ids', 'quote_pictures.about', 'quotes.lines',
    'rms_opportunities.tags', 'role_prices.by_grade', 'role_prices.needs_certificates', 'settings.cable_colours', 'settings.task_times', 'subhire_orders.got', 'subhire_orders.lines', 'trackers.place', 'vehicles.checks', 'venue_layout_items.at', 'venue_layout_items.hangs_from', 'venue_layout_items.pa_array', 'venue_marks.points', 'venue_sights.at',
  ],
}
/** Columns named as if they said who, that say something else. */
const NOT_WHO = ['models.finish_by', 'own_calendars.added_by', 'quotes.delivery_by', 'running_late.late_by', 'vehicle_bookings.arrive_by']

describe('everything we hold on you', () => {
  it('has a part for every place in the database that says a person, or the account they sign in with', async () => {
    const { db } = await server()
    const { rows: columns } = await db.query<{ at: string; type: string }>(
      `SELECT table_name || '.' || column_name AS at, data_type AS type FROM information_schema.columns
        WHERE table_schema = current_schema() AND (data_type IN ('ARRAY', 'jsonb') OR (data_type = 'text' AND column_name ~ '(^|_)by$')) ORDER BY 1`
    )
    const by = columns.filter((c) => c.type === 'text').map((c) => c.at)
    const places = [...new Set([...(await saying(db, 'people', NAMES_A_PERSON)), ...(await saying(db, 'users', '(^|_)user_id$')), ...by])]
    const parts = [...Object.values(PERSON_PARTS), ...Object.values(ACCOUNT_PARTS)].flatMap((p) => p.from ?? [])
    const known = [...parts, ...Object.keys(LEFT_OUT), ...NOT_WHO]
    expect(places.filter((p) => !known.includes(p)), 'Add these to a part of the file in server/src/privacy/own-data.ts, or to LEFT_OUT there with why').toEqual([])
    expect([...new Set(known)].filter((p) => !places.includes(p)), 'Gone: take these off the lists').toEqual([])

    const inside = Object.values(INSIDE).flat().sort()
    expect(columns.filter((c) => c.type !== 'text').map((c) => c.at).filter((p) => !inside.includes(p)), 'Say above whether anyone is in these, and give them a part of the file if so').toEqual([])
    expect(inside.filter((p) => !columns.some((c) => c.at === p)), 'Gone: take these off the list').toEqual([])
    for (const part of Object.keys(INSIDE)) if (!/^(profile|applications|nobody)$|:/.test(part)) expect(PERSON_PARTS).toHaveProperty(part)
  })

  it('has what is in each of them', async () => {
    // Proves: every place a part says it holds, it does. With that place saying someone else instead, the part changes.
    const { db, read } = await ciara()
    const file = await read()
    const [account] = file.accounts
    for (const [name, part] of Object.entries(PERSON_PARTS))
      for (const place of part.from ?? []) {
        const other = await ifItWereDaras(db, place, GONE, 'dara', read)
        expect(other[name], `${name}, from ${place}`).not.toEqual(file[name])
      }
    for (const [name, part] of Object.entries(ACCOUNT_PARTS))
      for (const place of part.from) {
        const other = await ifItWereDaras(db, place, 'u-ciara', 'u-dara', read)
        expect(other.accounts[0][name], `${name}, from ${place}`).not.toEqual(account[name])
      }
    // And those that are hers through something else: a booking, a link, an address or a list.
    expect(file).toMatchObject({
      profile: { name: 'Ciara Walsh', phone: '087 555 0110' },
      timesheets: [{ note: 'Parked in town.' }],
      hoursYouSaidForOthers: [{ times: 1 }],
      lockedDetailsOpened: [{ what: 'payment details' }, { what: 'passport number and date of birth' }],
      changesFromYourLink: [{ what: 'offer.respond', times: 1 }],
      quoteEmailsCopiedToYou: [{ job: 'Gala', version: 1 }],
      inOurSettings: { copiedInOnQuoteEmails: true, minutesInYourWorkingDay: 240, whatsappOffersTriedOnYou: true, invitesTriedOnYou: true },
      applications: [{ firstName: 'Ciara', paymentDetailsGiven: true }],
      accounts: [{ email: 'ciara@example.ie' }],
    })
    expect(file.hoursOnSite).toHaveLength(3)
    expect(file.tasks.map((t: { title: string }) => t.title).sort()).toEqual(['Fix the flight case', "Get someone's new certificate", 'Say how a job went'])
  })

  it('opens nothing, has what is locked only masked, and names nobody else', async () => {
    const { app, db } = await ciara()
    // As it comes from her own page.
    const res = await app.inject({ url: `/f/${LINK}/data.json` })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-disposition']).toContain('session-hire-my-data.json')
    const file = res.json()
    expect(file.paymentDetails).toMatchObject({ ppsn: '•••••67T' })
    expect(file.passportAndDateOfBirth.passport).toMatch(/^•+/)
    for (const secret of [LINK, 'older-link', 'secret-', 'calendar.example', PAY.iban, PAY.ppsn, PASSPORT.passport, 'Aoife', 'Dara', 'aoife', 'dara', 'client@example.com']) expect(res.body, secret).not.toContain(secret)
    expect(file.notInHere.join(' ')).toContain('ask the office')

    // An address Dara has too is as much Dara's: the account that signs in with it isn't in Ciara's file.
    await db.query(`UPDATE people SET other_emails = '["ciara@example.ie"]' WHERE id = 'dara'`)
    expect((await app.inject({ url: `/f/${LINK}/data.json` })).json().accounts).toEqual([])
    // With the key changed and the old one not kept, they're said to be here and not shown.
    await db.query(`UPDATE payment_details SET sealed = $1`, [sealPayment('another key', PAY)])
    expect((await app.inject({ url: `/f/${LINK}/data.json` })).json().paymentDetails).toContain("the app can't open them just now")
  })

  it('says the same on a page in words, with the file beside it (audit of 1 January 2027)', async () => {
    const { app } = await ciara()
    const res = await app.inject({ url: `/f/${LINK}/data` })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/html')
    expect(res.headers['cache-control']).toBe('no-store')
    // What a person reads is all inside <main>: the styles are before it and the script after.
    const text = res.body.slice(res.body.indexOf('<main>'), res.body.indexOf('</main>')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    // Each part under a heading a person would say, and what is in it as they'd read it.
    for (const said of ['Everything we hold on you', 'Your details', 'Ciara Walsh', '087 555 0110', 'Timesheets', 'Parked in town.', 'Payment details', '•••••67T', 'Changes made from your link', 'Offer: respond', 'Asked by You', 'Your own page', 'Answer Needs action', 'Platform iPhone or iPad', 'First to play a game', 'WhatsApp messages', "What isn't here, and how to get it", 'ask the office'])
      expect(text, said).toContain(said)
    // A program's names, a record's own number and a moment as a computer writes it are left to the file.
    for (const programs of ['dayRateCents', 'respondedVia', 'linkToken', 'offer.respond', 'needsAction', 'T00:00', '.000Z', GONE]) expect(text, programs).not.toContain(programs)
    expect(text).not.toMatch(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}\b/)
    // Nothing more than the file has: what is locked is masked here too, and nobody else is named. Their link is where the page's own links go, and nowhere in its words.
    for (const secret of ['older-link', 'secret-', 'calendar.example', PAY.iban, PAY.ppsn, PASSPORT.passport, 'Aoife', 'Dara', 'aoife', 'dara', 'client@example.com']) expect(res.body, secret).not.toContain(secret)
    expect(text).not.toContain(LINK)
    expect(res.body).toMatch(/<a class="button" href="[^"]*\/data\.json" download>Download it as a file<\/a>/)
  })

  it('has nothing of what isn’t kept, for someone just added', async () => {
    const { db } = await server()
    await put(db, GONE, [['people', { id: 'dara', kind: 'freelancer', name: 'Dara Quinn', link_token: 'dara-link' }]])
    const file = (await ownData(db.reads, (await getPerson(db.reads, 'dara'))!)) as Record<string, unknown>
    expect(file).toMatchObject({ jobs: [], hoursOnSite: [], ownCalendar: null, paymentDetails: null, passportAndDateOfBirth: null, accounts: [], applications: [] })
    expect(file.inOurSettings).toEqual({ copiedInOnQuoteEmails: false, minutesInYourWorkingDay: null, whatsappOffersTriedOnYou: false, invitesTriedOnYou: false })
  })
})
