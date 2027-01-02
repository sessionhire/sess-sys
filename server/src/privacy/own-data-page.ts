import { dateLabel, dsText, LOGO_SVG, money, screenWords, stampLabel, type OfficeDetails } from '@sh/shared'
import { CSS, h, keepLine, officeBlock, sized, STATUS_BAR, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from '../crew/page.ts'

/**
 * Everything kept with a person's name to it, as a page in words: /f/<token>/data (ADR 0308; audit of 1 January 2027).
 * "Download everything we hold on you" used to hand over only the file, whose names are a program's (dayRateCents,
 * respondedVia, phonesYourLinkKnows), with record numbers and times in a computer's form; on a phone it saved something
 * most people can't open as anything they can read. This is the same file (own-data.ts), said: each part under a heading,
 * money as euro, days as days, a moment as its day and time in Ireland. The file is still here, beside it, for passing on.
 *
 * It is drawn from the file itself, part by part, and never from a list of parts kept here: a part added to the file is on
 * this page the day it's added, under its own name in words. Record numbers are the one thing left to the file.
 */

/** A part's name where the file's own, put in words, wouldn't say it. */
const HEADINGS: Record<string, string> = {
  profile: 'Your details',
  jobs: 'Jobs you were offered',
  accounts: 'Your sign-in to the app',
  paymentDetails: 'Payment details',
  passportAndDateOfBirth: 'Passport and date of birth',
  lockedDetailsOpened: 'When your locked details were opened',
  inOurSettings: 'Where our settings name you',
  changesFromYourLink: 'Changes made from your link',
  changes: 'Changes you made in the app',
}
/** A field's name, likewise. */
const LABELS: Record<string, string> = {
  tradesAs: 'Trades as',
  basedIn: 'Based in',
  dob: 'Date of birth',
  iban: 'IBAN',
  bic: 'BIC',
  vat: 'VAT',
  vatNumber: 'VAT number',
  ppsn: 'PPS number',
  at: 'When',
}

/** "dayRateCents" is "Day rate", "phonesYourLinkKnows" is "Phones your link knows", "firstToPlayAGame" is "First to play a game". */
function inWords(key: string): string {
  const words = key
    .replace(/Cents$/, '')
    .replace(/[_-]/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .trim()
    .toLowerCase()
    .replace(/\bwhatsapp\b/g, 'WhatsApp')
  return words ? words[0]!.toUpperCase() + words.slice(1) : key
}
const heading = (key: string) => HEADINGS[key] ?? inWords(key)
const label = (key: string) => LABELS[key] ?? inWords(key)

/** A record's own number, which says nothing read: left to the file. By the name it's under, and by its shape wherever it is. */
const isNumberOfARecord = (key: string) => key === 'id' || /(?:Id|Ids|_id)$/.test(key)
const A_NUMBER_OF_A_RECORD = /^(?:[0-9a-z]{21}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const nothing = (v: unknown): boolean =>
  v === null ||
  v === undefined ||
  v === '' ||
  (typeof v === 'string' && A_NUMBER_OF_A_RECORD.test(v) && /\d/.test(v)) ||
  (Array.isArray(v) && v.every(nothing)) ||
  (isRecord(v) && Object.entries(v).every(([k, x]) => isNumberOfARecord(k) || nothing(x)))
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date)

const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d/
const DAY = /^\d{4}-\d\d-\d\d$/
/** An action as the database names it, "offer.respond": said as "Offer: respond". */
const ACTION = /^[a-z][A-Za-z]*(?:\.[a-zA-Z][\w-]*)+$/
/** One word of a program's for a state, run together: "needsAction" is "Needs action", "safe-pass" is "Safe pass". */
const RUN_TOGETHER = /^[a-z]+(?:[A-Z][a-z]+|[-_][a-z]+)+$/
/** The few a person wouldn't know by the program's word. */
const VALUES: Record<string, Record<string, string>> = { platform: { ios: 'iPhone or iPad', android: 'Android', web: 'A browser' } }

/** One value as a person reads it. `you` is their own record's number, which is them. */
function said(key: string, v: unknown, you: string): string {
  if (v instanceof Date) return h(stampLabel(v))
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (typeof v === 'number') return h(/Cents$/.test(key) ? money(v) : String(v))
  if (typeof v === 'string') {
    if (you && v === you) return 'You'
    if (MOMENT.test(v)) return h(stampLabel(v) || v)
    if (DAY.test(v)) return h(dateLabel(v))
    if (key === 'screen' || key === 'page')
      return h(
        screenWords(v, true)
          .replace(/^Their own page/, 'Your own page')
          .replace(/ on them$/, ' on you'),
      )
    if (key === 'what' && ACTION.test(v)) {
      const [first, ...rest] = v.split('.')
      return h(`${inWords(first!)}: ${rest.map((r) => inWords(r).toLowerCase()).join(', ')}`)
    }
    if (VALUES[key]?.[v]) return h(VALUES[key][v])
    if (RUN_TOGETHER.test(v)) return h(inWords(v))
    return h(v).replace(/\n/g, '<br>')
  }
  if (Array.isArray(v))
    return v.every((x) => !isRecord(x) && !Array.isArray(x))
      ? v
          .filter((x) => !nothing(x))
          .map((x) => said(key, x, you))
          .join(', ')
      : rows(v, you)
  if (isRecord(v)) return facts(v, you)
  return h(String(v))
}

/** A record's facts, each with its name; what's empty, and its own number, aren't said. */
function facts(r: Record<string, unknown>, you: string): string {
  const shown = Object.entries(r).filter(([k, v]) => !isNumberOfARecord(k) && !nothing(v))
  return shown.length ? `<dl>${shown.map(([k, v]) => `<div><dt>${h(label(k))}</dt><dd>${said(k, v, you)}</dd></div>`).join('')}</dl>` : ''
}

/** Several of a thing, one under another. */
function rows(list: readonly unknown[], you: string): string {
  const shown = list.filter((x) => !nothing(x))
  return `<ul class="held">${shown.map((x) => `<li>${isRecord(x) ? facts(x, you) : said('', x, you)}</li>`).join('')}</ul>`
}

export interface OwnDataPage {
  base: string
  office?: OfficeDetails | null
  /** The file, as own-data.ts makes it. */
  file: Record<string, unknown>
  /** Their own record's number: where the file has it as who did a thing, the page says "You". */
  you: string
}

/** The file's own opening and closing lines, which are sentences already. */
const APART = new Set(['about', 'exportedAt', 'notInHere'])

export function renderOwnData(d: OwnDataPage): string {
  const parts = Object.entries(d.file).filter(([k]) => !APART.has(k))
  const kept = parts.filter(([, v]) => !nothing(v))
  const none = parts.filter(([, v]) => nothing(v)).map(([k]) => heading(k))
  const notHere = Array.isArray(d.file.notInHere) ? (d.file.notInHere as unknown[]).filter((x): x is string => typeof x === 'string') : []
  const section = ([key, v]: [string, unknown]) => {
    const many = Array.isArray(v) && v.some((x) => isRecord(x))
    return `<section><h2>${h(heading(key))}${many ? ` (${(v as unknown[]).filter((x) => !nothing(x)).length})` : ''}</h2>${isRecord(v) ? facts(v, d.you) : many ? rows(v as unknown[], d.you) : `<p>${said(key, v, d.you)}</p>`}</section>`
  }
  return `<!doctype html>
<html lang="en-IE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${STATUS_BAR}
<title>Session Hire: everything we hold on you</title>
<style>${CSS}${OWN_DATA_CSS}</style>
</head>
<body>
<main>
  <header class="top"><span class="mark">${LOGO_SVG}</span><div><b>Session Hire</b><h1>Everything we hold on you</h1><small>As it is now${typeof d.file.exportedAt === 'string' ? `, ${h(stampLabel(d.file.exportedAt))}` : ''}.</small></div></header>
  ${officeBlock(d.office)}
  <a class="back" href="${h(d.base)}">‹ Your work</a>
  <section id="file">
    <p>What Session Hire's app keeps with your name to it, as it is now, each part under its own heading. What isn't here, and how to get it, is at the end.</p>
    <a class="button" href="${h(d.base)}/data.json" download>Download it as a file</a>
    <p class="small">The file holds the same, with each record's number, written for another program to read. It's there to pass on if you want to: it won't open as anything to read.</p>
  </section>
  ${kept.map(section).join('\n  ')}
  ${none.length ? `<section id="none"><h2>Nothing kept under</h2><p class="small">${h(none.join(' · '))}</p></section>` : ''}
  ${notHere.length ? `<section id="not-here"><h2>What isn't here, and how to get it</h2><ul class="not-here">${notHere.map((x) => `<li>${h(x.replace(/this file/g, 'the file'))}</li>`).join('')}</ul></section>` : ''}
  <footer>
    ${keepLine(d.base, 'see all of this')}
  </footer>
</main>
<script>${TEXT_SIZE_SCRIPT}</script></body>
</html>`
}

const OWN_DATA_CSS = `
#file .button{justify-self:start}
dl{margin:0;display:grid;gap:8px}
dl div{display:grid;grid-template-columns:minmax(0,11rem) minmax(0,1fr);gap:4px 12px;align-items:baseline}
dt{color:var(--muted);font-size:${sized(dsText.touch.caption.size)};overflow-wrap:anywhere}
dd{margin:0;min-width:0;overflow-wrap:anywhere}
dd dl,dd .held{margin-top:4px}
section>dl,.held>li{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px}
.held{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.held .held>li{padding:8px}
.not-here{margin:0;padding-left:20px;display:grid;gap:8px;color:var(--muted)}
@media (max-width:419px){dl div{grid-template-columns:minmax(0,1fr);gap:0}}
`
