import { dsSpace, dsText, legalLine, letterDay, LOGO_SVG, officeContact, TRADING_NAME, tradingNameOf, type OfficeDetails } from '@sh/shared'
import { CSS, h, officeBlock, sized, TEXT_SIZE_META, TEXT_SIZE_SCRIPT } from '../crew/page.ts'
import { servicesNow, type PrivacyFacts } from './services.ts'

/**
 * How we look after people's details (ADR 0193, ADR 0308): the company's privacy policy, for everyone it keeps details
 * on: crew, people who apply, staff, clients, venues and suppliers, and whoever writes to the office. Public, with no
 * sign-in, so the website, both app stores and the phone apps link to it. It says what the law asks a person be told
 * (GDPR articles 13 and 14) in words for someone on a phone, the short version first, and it's drawn from what is
 * switched on (services.ts), so it can't name a company the app no longer uses, or leave out one it does.
 */

/** The day these words last changed: server/test/privacy.test.ts asks for it to be moved on whenever they do. */
export const PRIVACY_CHANGED = '2027-01-02'

const TITLE = 'How we look after your details'

/** Read as a page is, not used as a form is: a real heading over each part, and room between them. */
const PRIVACY_CSS = `.privacy-page{gap:${dsSpace[8]}px}.privacy-page section{gap:${dsSpace[2]}px;scroll-margin-top:${dsSpace[4]}px}.privacy-page p{margin:0}
.privacy-page h1{font-size:${sized(dsText.touch.heading.size)}}.privacy-page h2{margin:0;font-size:${sized(dsText.touch.title.size)};line-height:${dsText.touch.title.leading};font-weight:${dsText.touch.title.weight};letter-spacing:0;text-transform:none;color:var(--ink)}
.privacy-page ul{margin:0;padding-inline-start:1.2em;display:grid;gap:${dsSpace[2]}px}.privacy-page .short{padding:${dsSpace[4]}px;background:var(--panel);border:1px solid var(--line);border-radius:12px}`

const numbersOf = (ppsn: boolean) => (ppsn ? 'PPS number, VAT number and bank account' : 'VAT number and bank account')

/** Who to ask, as a sentence goes on: "email office@example.com", or the office with no email yet. */
const asking = (office: OfficeDetails | null | undefined) => {
  const email = office?.email?.trim()
  return email ? `email <a href="mailto:${h(email)}">${h(email)}</a>` : 'get in touch with the office'
}

const list = (items: readonly (string | false)[]) => `<ul>${items.filter(Boolean).map((i) => `<li>${i}</li>`).join('')}</ul>`
const part = (id: string, heading: string, body: string) => `<section id="${id}"><h2>${heading}</h2>${body}</section>`
/** "Meta, Vercel and Neon". */
const names = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

export function renderPrivacy(f: PrivacyFacts): string {
  const office = officeContact(f.office)
  const ask = asking(office)
  const numbers = numbersOf(f.ppsn)
  const trade = h(tradingNameOf(f.office))
  // The directors' names are on its quotes, where the law asks for them; nothing here needs them.
  const legal = legalLine(f.office && { ...f.office, directors: null })
  const used = servicesNow(f)
  const uses = (name: string) => used.some((s) => s.name === name)
  // The ones that say they've joined the EU–US framework, as last looked up on the day above (docs/data-protection.md has where).
  const joined = ['Google', 'Meta', 'Vercel', 'Databricks', ...(uses('Sentry') ? ['Sentry'] : [])]
  const logs = [...(f.screens ? ['which screens were opened'] : []), ...(f.mailbox ? ['what Claude read'] : [])]

  return `<!doctype html><html lang="en-IE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${TEXT_SIZE_META}
<meta name="robots" content="noindex"><title>${TITLE}: privacy policy · ${trade}</title><style>${CSS}${PRIVACY_CSS}</style></head>
<body><main class="privacy-page"><header class="top"><span class="mark">${LOGO_SVG}</span><div><b>${trade}</b><h1>${TITLE}</h1><small>Our privacy policy. Last changed ${letterDay(PRIVACY_CHANGED)}.</small></div></header>
<p>${trade} hires out sound, lighting and video equipment and the crew to run it. This page says what we keep about the people who work with us, apply to, hire from us or write to us, who else handles it, and what you can ask of us.</p>
<section class="short" aria-labelledby="short"><h2 id="short">In short</h2>${list([
    'We keep <a href="#keep">what we need</a> to offer you work, run and quote jobs, and pay and bill for them.',
    "We don't sell your details or use them for advertising.",
    '<a href="#companies">Other companies</a> run parts of it for us. Each one is named here, with where it keeps things.',
    '<a href="#ask">Ask us</a> to show you what we have, correct it or delete it, whenever you like.',
  ])}</section>
${part(
  'us',
  'Who we are',
  `<p>${legal ? `${h(legal)} ` : ''}We decide what's kept and why, so any question about your details is ours to answer: ${ask}.</p>`
)}
${part(
  'keep',
  'What we keep',
  list([
    `<b>If you apply to join our crew:</b> your name, email, mobile, what you do, your day rate, whether you're a sole trader or have a company, where you're based, what you tell us about your experience and, if you give them, your ${numbers}.`,
    `<b>If you're on our crew list:</b> the same and, once you or we have added them, your photo, home address, who to ring in an emergency, what you can't eat, passport number and date of birth, and documents such as certificates. If you sign in to your page with a code, the phones and computers you signed in on. Then the work we offer you and your answers, the days you're booked and can't work, your hours on site, your timesheets, what you write to us about a job, the messages the app sends you, and our own notes on working with you. If you play any of the app's games, your best scores, which the others who play see beside your first name and the first letter of your family name; you can leave that board where you see it.`,
    "<b>If you share your own calendar with us:</b> when you're busy, never what you're doing.",
    `<b>If you sign in to our app:</b> your name, email, picture and account number from your Google account and nothing else from it, the phones and computers you signed in on, your leave, and each change you make, with your name on it.${
      f.screens ? ' We record which kinds of screen you open, to see what gets used; only our directors can see whose they were.' : ''
    } The app counts your trophies from what you've done in it (items picked, stock counted, gigs worked and the like: how many, never how fast). Your first name, the first letter of your family name and those counts are on a leaderboard that everyone who signs in can see; you can leave it from You.`,
    '<b>If you hire from us, run a venue or supply us:</b> your name, email, phone, company and address, and the quotes, orders and jobs between us. When you accept a quote online, or ask for a change to it, the name you type, when, and what kind of phone or computer you were on.',
    `<b>If you email our office:</b> your email stays in our mailbox.${f.mailbox ? " The app keeps who it's from, its subject and a short summary, beside the job it's about." : ''}`,
    `<b>When you open one of our pages:</b> ${
      f.screens
        ? "on your own crew page, we record which parts of it you open and when, to see what gets used; only our directors can see it was you. For any other page, such as a quote or this one, we count that it was opened, not that it was you. "
        : ''
    }The only cookies we set keep you signed in, or remember that your phone has opened your link before.`,
  ])
)}
${part(
  'from',
  'Where it comes from',
  `<p>Mostly from you. Some may come from someone who recommended you, from the company or venue you work for${f.rms ? ', from Current RMS, the hire system that also holds our jobs and quotes' : ''}, or from the lists and calendars we kept before this app.</p>`
)}
${part(
  'why',
  'Why we keep it',
  `<p>The law asks for a reason for each thing a company keeps. Ours are:</p>${list([
    "<b>A contract with you, or steps towards one:</b> reading your application, offering you work, running the days you're booked for, paying you, quoting and billing.",
    `<b>The law tells us to:</b> records of pay, tax and leave${f.ppsn ? ", and telling Revenue what we've paid you. We use your PPS number for that alone, never to identify you" : ''}.`,
    "<b>A fair reason of our own, which you can object to:</b> keeping the app safe and working, knowing who changed what, seeing which screens get used, answering your emails, knowing who to ring if you're hurt, booking travel or insurance for a job, and trophies. The law calls this legitimate interest.",
    "<b>You said yes, and can change your mind at any time:</b> what you can't eat, which can say something about your health or beliefs, and sharing your own calendar.",
  ])}<p>You don't have to give us any of it. But we need a name and a way to reach you to offer you work, bank details to pay you, and for some jobs a certificate or a passport number.</p>`
)}
${part(
  'who',
  'Who sees it here',
  list([
    'Our directors and office.',
    `Your ${numbers}, passport number and date of birth are kept locked. Our office sees them with most of each number hidden; only a director can open them in full, and each time one does it's recorded.`,
    "Our heads of department see what we keep about crew, apart from what's locked, and what you're paid only if a director lets them.",
    "Everyone else on our staff sees names, photos and mobiles, and who's working or away on which days.",
    "On a job, everyone booked on it sees each other's names. Whoever is in charge sees everyone's mobiles, and everyone sees theirs.",
  ])
)}
${part(
  'others',
  'Who else we give it to',
  list([
    "Revenue, and whoever does our accounts: the records of what we've paid.",
    'A company we book travel, a bed or insurance with for a job: what it asks for, such as your name, date of birth or passport number.',
    "A job's client or venue, if they need to know who's coming: names, for passes and safety.",
    'The Gardaí, a court or a regulator, where the law tells us to.',
  ])
)}
${part(
  'companies',
  'The companies that run parts of it for us',
  `<p>Each is sent only what its part needs.</p>${list(used.map((s) => `<b>${h(s.name)}</b> ${s.says(f)}`))}`
)}
${
  f.claude
    ? part(
        'claude',
        'What Claude is sent',
        `<p>Claude is an AI made by Anthropic. It helps our office ${
          f.mailbox ? 'sort the emails that come to our office address, add new jobs and draft their quotes' : 'draft quotes'
        }, list what needs doing, and read photos of kit. A person checks what it drafts, and it can't write to anyone.</p>${list([
          "It's sent the words of an email and who it's from and to, our notes on a job, and the names of clients, venues and jobs.",
          "It isn't sent our crew list, anyone's payment or passport details, their documents, or what's in the files on an email, only the files' names.",
          "Anthropic keeps what it's sent in the United States and deletes it within 30 days, or later only where its safety rules or the law need it. It doesn't use it to train its AI.",
        ])}`
      )
    : ''
}
${part(
  'outside',
  'Outside the European Union',
  `<p>The app's database, files and backups are in the European Union. Some of the companies above also handle details in the United States${uses('Current RMS') ? ' or the United Kingdom' : ''}. What protects them there:</p>${list([
    f.claude && "Anthropic's terms with us include the European Commission's standard clauses, which hold it to Europe's rules.",
    `${names(joined)} have joined the EU–US Data Privacy Framework, which the Commission accepts.`,
    uses('Current RMS') && 'The Commission accepts that the United Kingdom, where Current RMS is, protects details as the European Union does.',
  ])}<p>Ask us for a copy of any of these.</p>`
)}
${part(
  'long',
  'How long we keep it',
  list([
    "An application we turn down is deleted at once, and one we haven't answered in 6 months is deleted too.",
    `Your ${numbers}, passport number and date of birth are deleted when you leave our crew list, or when we haven't booked you or asked you for work in 12 months.`,
    "Records of what we've paid you are kept for 6 years after the end of the year, as tax law asks, and staff's leave for 3.",
    'What we keep about clients, venues and suppliers stays while we do business together, and quotes and bills for 6 years after.',
    logs.length > 0 && `Our records of ${names(logs)} are deleted after 90 days.`,
    "Everything else stays until you ask us to delete it, even if you've left our crew list by then.",
    `${f.locked ? 'Backups are locked, and each' : 'Each backup'} is deleted within 13 months. If we ever went back to one, we'd delete again whatever had been deleted since.`,
  ])
)}
${part(
  'safe',
  'How we keep it safe',
  `<p>Everything is encrypted on its way. Payment and passport details are locked with a key kept apart from them.${
    f.locked ? ' The documents and photos we keep are locked where they are kept, as our backups are.' : ''
  } People see what their role needs and no more, every change is recorded with who made it, and a private link that gets shared can be replaced.</p>`
)}
${part(
  'ask',
  'What you can ask of us',
  `${list([
    'Show you what we have, and give you a copy. Crew can download theirs from their own page.',
    'Correct it, or delete it.',
    'Stop or limit something we do with it, or object to it.',
    'Take back a yes you gave us.',
    'Hand it to you, or to another company, in a form a computer can read.',
  ])}<p>To ask, ${ask}. It's free, and we'll answer within a month. The law makes us keep some records for a time, such as pay, even if you ask us to delete the rest.</p>
<p>Nobody is offered work, turned down or paid by a computer on its own: a person decides.</p>
<p>If you're not happy with our answer, you can complain to the Data Protection Commission at <a href="https://www.dataprotection.ie">dataprotection.ie</a>.</p>`
)}
${part(
  'apps',
  'Our phone apps',
  `<p>On iPhone and Android the app uses the camera to read the labels on kit, to take a photo when you add one to a job, kit, a fault or a person, and to measure a venue's rooms when someone asks it to: that stays on the phone until they add it to the venue. It saves a photo or a file when you choose to, finds our label printers on the same Wi-Fi, and sends notifications if you say yes. It doesn't know where you are, look through your contacts or photos, show adverts or follow what you do anywhere else.</p>
<p>The part that reads labels is made by Google. It tells Google how well it ran and what kind of phone it was on, never what the camera saw.</p>`
)}
${officeBlock(office)}</main>
<script>${TEXT_SIZE_SCRIPT}</script></body></html>`
}

/** The fold a form that asks for details has above its button, and its look: the page above in short. */
export const NOTICE_CSS = `details.privacy{border:1px solid var(--line);border-radius:12px;padding:${dsSpace[3]}px ${dsSpace[4]}px}details.privacy summary{cursor:pointer;font-weight:700;min-height:44px;display:flex;align-items:center}details.privacy ul{margin:${dsSpace[2]}px 0 0;padding-left:1.2em;display:grid;gap:${dsSpace[2]}px}details.privacy ul+p{margin:${dsSpace[3]}px 0 0}`

/**
 * What the law asks a person be told when their details are taken (GDPR article 13), on the public Apply page: who keeps
 * them and how to reach them, why, who sees them, where, for how long, and their rights, with the regulator they can
 * complain to (ADR 0193). The rest is the page above, which it links to.
 */
export function privacyNotice(office: OfficeDetails | null | undefined, payment: boolean | undefined, ppsn = true): string {
  const numbers = ppsn ? 'PPS number and bank details' : 'bank details'
  return `<details class="privacy"><summary>${TITLE}</summary>
    <ul class="small">
      <li><b>Who keeps them:</b> ${h(TRADING_NAME)}, the company you're applying to. To ask about them, ${asking(office)}.</li>
      <li><b>Why:</b> to read your application and, if we add you to our crew list, to offer you work${payment ? `, and to pay you${ppsn ? ' and tell Revenue what we paid you where the law asks us to' : ''}` : ''}.</li>
      <li><b>Who sees them:</b> our directors, office and heads of department.${
        payment ? ` Your ${numbers} are kept locked, shown to the office with most of each number hidden, and only a director can open them in full; each time one does, that is recorded.` : ''
      } We don't sell them.</li>
      <li><b>Where:</b> in the European Union. The companies that run our app, email and calendars handle some of it in the United States too, and the full page names each one.</li>
      <li><b>How long:</b> if we don't add you to our crew list, we delete your application and everything in it, and an application we haven't answered within 6 months is deleted too. If we do add you, we keep your details until you ask us to delete them.${
        payment ? ` Your ${numbers} are deleted when you leave our crew list, or when we haven't booked you or asked you for work in 12 months; records of what we paid you are kept only as long as tax law asks.` : ''
      }</li>
      <li><b>Your rights:</b> you can ask to see, correct or delete your details at any time, and complain to the Data Protection Commission at <a href="https://www.dataprotection.ie">dataprotection.ie</a>.</li>
    </ul><p class="small"><a href="/privacy">Read all of how we look after people's details</a></p></details>`
}
