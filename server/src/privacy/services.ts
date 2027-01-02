import { OFFICE_SETTING_ID, type Setting } from '@sh/shared'
import { asksPpsn } from '../applications/store.ts'
import type { Queryable } from '../db.ts'
import { reportsStayInEu } from '../monitoring.ts'
import { getSetting, usesAssistant, whatsappSetting } from '../office/store.ts'
import { sendsDayCards } from '../push/day-cards.ts'
import { sendsPush } from '../push/sender.ts'
import { getTrackerSettings } from '../trackers/store.ts'
import { recordsUse } from '../use/routes.ts'

/**
 * Who else handles people's details for the company (ADR 0308): every other company the app sends any of them to, what
 * each does with them, and where. The public page (page.ts) is drawn from this list and from what is switched on, so it
 * says what's true on the day it's read, not on the day it was written. server/test/privacy.test.ts reads the code for
 * every outside address and every package, and fails for one that is neither a service's here nor in its own short list
 * of those sent nothing of anyone's: a service added later is named on the page or the build stops.
 */

/** What is switched on, and what the server was started with, as far as the page has to say it. */
export interface PrivacyFacts {
  /** The company, as Admin › Company details has it. */
  office: Setting | undefined
  /** A PPS number is among them. */
  ppsn: boolean
  /** Claude is on for the office. */
  claude: boolean
  /** And reads the mail that comes to the operations mailbox. */
  mailbox: boolean
  /** Offers go out on WhatsApp by themselves. */
  whatsapp: boolean
  /** Staff's phones and browsers are sent notifications. */
  push: boolean
  /** Everyone booked, freelancers too, can have their call sent to their phone (ADR 0345). */
  dayCards: boolean
  /** The screens staff open, and freelancers on their own page, are recorded. */
  screens: boolean
  /** Trackers on kit send in where it is. */
  trackers: boolean
  /** Where reports of the app's errors are kept; null while none are sent. */
  errors: 'eu' | 'elsewhere' | null
  /** Current RMS is read. */
  rms: boolean
  /** Backups and people's files are locked where they are kept: the server has its key for them (docs/backups.md). */
  locked: boolean
}

/** What the server was started with, beside the switches in Admin. */
export interface PrivacySetUp {
  claude?: boolean
  rms?: boolean
  trackers?: boolean
  /** Sentry's address for the project, where error reports go. */
  errors?: string
  /** The key that locks backups and files is set. The page says they are locked only while it is (ADR 0388). */
  locked?: boolean
}

export async function privacyFacts(q: Queryable, set: PrivacySetUp): Promise<PrivacyFacts> {
  const claude = !!set.claude && (await usesAssistant(q))
  const mailbox = claude && (await q.query(`SELECT 1 FROM assistant_mailbox WHERE state = 'on'`)).rows.length > 0
  return {
    office: await getSetting(q, OFFICE_SETTING_ID),
    ppsn: await asksPpsn(q),
    claude,
    mailbox,
    whatsapp: (await whatsappSetting(q)).mode === 'on',
    push: await sendsPush(q),
    dayCards: await sendsDayCards(q),
    screens: await recordsUse(q),
    trackers: !!set.trackers && (await getTrackerSettings(q)).on,
    errors: set.errors ? (reportsStayInEu(set.errors) ? 'eu' : 'elsewhere') : null,
    rms: !!set.rms,
    locked: !!set.locked,
  }
}

export interface Service {
  /** As the page names it. */
  name: string
  /** What it does for us, what it's sent, and where that is, after its name, for whoever the details are about: our own words, put in the page as HTML. */
  says: (f: PrivacyFacts) => string
  /** On the page only while this holds; always, when there's none. */
  when?: (f: PrivacyFacts) => boolean
  /** Its addresses, as the code has them. One only the server's settings know, such as the database's, isn't in the code. */
  hosts?: readonly string[]
  /** Its packages, which know its addresses themselves. */
  packages?: readonly string[]
}

export const SERVICES: readonly Service[] = [
  {
    name: 'Neon',
    says: () => "keeps the app's database, in Germany. It's part of Databricks and we use it through Vercel, all three American companies.",
  },
  {
    name: 'Railway',
    says: (f) =>
      `runs the app and keeps its files and its ${f.locked ? 'locked ' : ''}backups, in the Netherlands. It's an American company, and its own log of visits (the time, the address opened and the visitor's internet address) is kept in the United States for up to 90 days.`,
    hosts: ['t3.storageapi.dev'],
  },
  {
    name: 'Google',
    says: () => 'runs our email, our calendars and the invites they send, and how our staff sign in. It keeps them in the European Union and elsewhere, including the United States.',
    hosts: [
      'accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com', 'gmail.googleapis.com', 'admin.googleapis.com',
      // Only opened from a link, by whoever taps it.
      'www.google.com', 'admin.google.com', 'docs.google.com', 'drive.google.com', 'mail.google.com',
    ],
    // The phone apps' label reader, which reads on the phone and tells Google how well it ran; the page says so under the apps.
    packages: ['@capacitor-mlkit/barcode-scanning'],
  },
  {
    name: 'Current RMS',
    says: () => "is the hire system that also holds our jobs and quotes, and the names, emails, phones and addresses of our clients. It's a British company, and keeps them on Amazon's servers.",
    when: (f) => f.rms,
    hosts: ['api.current-rms.com'],
  },
  {
    name: 'Anthropic',
    says: () => 'makes Claude, the AI our office uses. <a href="#claude">What Claude is sent</a> has a part of its own below.',
    when: (f) => f.claude,
    packages: ['@anthropic-ai/sdk'],
  },
  {
    name: 'WhatsApp',
    says: (f) =>
      `carries the messages we send you there.${f.whatsapp ? ' That includes offers of work the app sends by itself, with the job, its days, your rate and your private link, unless you turn them off on your page.' : ''} It's part of Meta, an American company.`,
    hosts: ['graph.facebook.com', 'wa.me'],
  },
  {
    name: 'Apple, Google, Microsoft and Mozilla',
    says: (f) =>
      `pass notifications to the phones and browsers of ${f.dayCards ? 'our staff, and of anyone working with us,' : 'our staff'} who said yes to them. One can name a job, its days and what needs doing${f.dayCards ? ', or say when and where your call is' : ''}.`,
    when: (f) => f.push || f.dayCards,
    hosts: ['api.push.apple.com', 'web.push.apple.com', 'push.apple.com', 'fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'notify.windows.com'],
    packages: ['@capacitor/push-notifications'],
  },
  {
    name: 'Sentry',
    says: (f) =>
      `is told when something in the app goes wrong: what failed, on which screen and what kind of phone or computer. Never who you are or anything you typed. It's an American company, and those reports are kept in ${f.errors === 'eu' ? 'Germany' : 'the United States'}.`,
    when: (f) => f.errors !== null,
    hosts: ['*.ingest.de.sentry.io', '*.ingest.sentry.io', '*.ingest.us.sentry.io'],
    packages: ['@sentry/node', '@sentry/browser'],
  },
  {
    name: 'OpenStreetMap',
    says: () => 'draws the maps in the app and finds addresses on them. It sees the internet address of whoever opens a map, and the address of a venue we look up.',
    hosts: ['nominatim.openstreetmap.org', 'tile.openstreetmap.org', 'www.openstreetmap.org'],
  },
  {
    name: 'Digital Matter',
    says: () => 'makes the trackers on some of our kit, which tell us where that kit is.',
    when: (f) => f.trackers,
  },
]

export const servicesNow = (f: PrivacyFacts) => SERVICES.filter((s) => !s.when || s.when(f))
