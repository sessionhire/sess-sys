import {
  dayLabel,
  invitesLabel,
  TELL_TO_MAX,
  type CalendarCheck,
  type CalendarChoice,
  type CalendarInvites,
  type CalendarLink,
  type TellMode,
  type View,
} from '@sh/shared'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Confirm } from './act.tsx'
import { when } from './format.ts'
import { ask, post, serverUrl } from './server.ts'
import { client, syncSoon } from './sync.ts'
import { useToday } from './view.ts'
import { useLate } from './useLate.ts'

/**
 * Google Calendar (ADR 0008), as Admin shows it: connecting the
 * Google account that writes the jobs, choosing its calendar, how it is
 * going, crew invites (ADR 0009) and what they tell crew (ADR 0153), and disconnecting. The connection reaches
 * every device through the sync like everything else, so all of them show
 * the same.
 */

type Note = { ok: boolean; text: string }
/**
 * A question before something that reaches crew or Google: what will happen, what to do on yes, whether it's about the
 * crew invites or what they tell crew, which are asked in their own groups, and whether the yes is a loss.
 */
type Asking = { question: string; yes: string; no: string; go: () => void; invites?: true; tell?: true; loss?: true; more?: ReactNode }

const OUTCOMES: Record<string, Note> = {
  connected: { ok: true, text: 'Connected to Google.' },
  cancelled: { ok: false, text: 'Connecting Google Calendar was cancelled.' },
  failed: { ok: false, text: "Connecting Google Calendar didn't work. Please try again." },
  missing: {
    ok: false,
    text: "Google Calendar wasn't connected, because a permission was left unticked on Google's page. Connect again and allow both: seeing the list of calendars, and changing events.",
  },
  off: { ok: false, text: 'Google Calendar needs the Google key on the server first.' },
  busy: { ok: false, text: 'Too many tries from here just now. Wait a minute and try again.' },
}

/**
 * How the last try at connecting went. The server says so in the address
 * it sends the browser back to; it is read once and tidied away.
 */
const outcome = (() => {
  const params = new URLSearchParams(location.search)
  const got = params.get('calendar')
  if (!got) return undefined
  params.delete('calendar')
  const query = params.toString()
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`)
  return OUTCOMES[got] ?? OUTCOMES.failed
})()

const connectUrl = () => serverUrl(`/api/calendar/connect?client=${encodeURIComponent(client.clientId)}`)

/**
 * Whether the jobs are on the connected account's own calendar, whose id is its address. Crew's own invites go on that one,
 * and each is between that person and the office (ADR 0009), so the jobs belong on another. The app says so where a calendar
 * is picked, before invites are turned on, and for as long as both are on it. It never refuses: it can't see who a calendar
 * is shared with, and one that nobody else sees is fine.
 */
const onOwnCalendar = (link: CalendarLink) => !!link.account && link.calendarId?.toLowerCase() === link.account.toLowerCase()

/** Google's own steps for making a calendar, which only works in a browser. */
const STEPS = (
  <a href="https://support.google.com/calendar/answer/37095" target="_blank" rel="noreferrer">
    Google's steps
  </a>
)

/** "Aoife Byrne", "Aoife Byrne and Seán Murphy", "Aoife Byrne, Conor Walsh and Seán Murphy". */
const names = (list: string[]) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

/** "Checked: all 12 days are as they should be." */
function checked(r: CalendarCheck, onIt: number): string {
  if (r.problem) return r.problem
  const did = [r.written && `wrote ${r.written} ${r.written === 1 ? 'day' : 'days'}`, r.removed && `took ${r.removed} off`].filter(Boolean)
  const failed = r.failed ? ` ${r.failed === 1 ? "1 day couldn't" : `${r.failed} days couldn't`} be written; the job pages say why.` : ''
  if (did.length) return `Checked: ${did.join(' and ')}.${failed}`
  return failed ? `Checked.${failed}` : `Checked: ${onIt === 1 ? 'the 1 day is' : `all ${onIt} days are`} as they should be.`
}

export function CalendarCard({ view, available }: { view: View; available: boolean }) {
  const link = view.calendar.link
  const [note, setNote] = useState<Note | undefined>(outcome)
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [picking, setPicking] = useState(false)
  const [asking, setAsking] = useState<Asking | undefined>()
  const asked = asking && (
    <Confirm
      question={asking.question}
      yes={asking.yes}
      no={asking.no}
      loss={asking.loss}
      onYes={() => {
        setAsking(undefined)
        asking.go()
      }}
      onNo={() => setAsking(undefined)}
    >
      {asking.more}
    </Confirm>
  )
  const question = asking?.invites || asking?.tell ? undefined : asked
  const invitesQuestion = asking?.invites ? asked : undefined
  const tellQuestion = asking?.tell ? asked : undefined

  const run = async (what: () => Promise<Note | undefined>) => {
    setBusy(true)
    setNote(undefined)
    try {
      setNote(await what())
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
      syncSoon()
    }
  }

  const today = useToday()
  const onIt = Object.values(view.calendar.days).filter((d) => d.state === 'on' && d.day >= today && d.calendarId === link?.calendarId).length

  const invites = link?.state === 'on' && link.invites === true
  const together = !!link && onOwnCalendar(link)

  const disconnect = () => {
    const where = link?.calendarName ? ` off ${link.calendarName}` : ''
    const told = invites ? ' Crew invited to those days get an email saying they are cancelled, and crew invites turn off.' : ''
    setAsking({
      question: `Disconnect Google Calendar? The app takes its days${where} from today on, and hands back its access. Days before today stay.${told}`,
      yes: 'Disconnect it',
      no: 'Stay connected',
      loss: true,
      go: () =>
        void run(async () => {
          await post<CalendarLink>('/api/calendar/disconnect')
          return undefined
        }),
    })
  }

  const noteLine = note && (
    <p className={note.ok ? 'hint' : 'alert'} role={note.ok ? 'status' : 'alert'}>
      {note.text}
    </p>
  )

  if (!available) {
    return (
      <section className="card" aria-label="Google Calendar">
        <h2>Google Calendar</h2>
        <p>Confirmed jobs can go on a Google calendar for everyone to see. That needs the Google key on the server, the same one as sign-in.</p>
        {noteLine}
      </section>
    )
  }

  if (!link || link.state === 'off') {
    return (
      <section className="card" aria-label="Google Calendar">
        <h2>Google Calendar</h2>
        <p>
          Put every day of every confirmed job on a Google calendar, from today on, kept up to date as jobs change. Connect the Google account
          that should write them, then choose its calendar.
        </p>
        {/* Bringing old jobs in needs the same connection, and reading is all it does (audit, 5 November 2026, finding 98). */}
        <p className="hint">
          Connecting is also how jobs are brought in from its calendars. Bringing in only reads: nothing goes on a calendar until you choose one here.
        </p>
        {link?.problem && <p className="alert">{link.problem}</p>}
        {noteLine}
        <a className="button primary" href={connectUrl()}>
          Connect Google Calendar
        </a>
        <p className="hint">
          The app asks Google only to see that account's list of calendars and to change events. A job's event names its crew, with no rates or
          phone numbers on it. Crew invites are off until you turn them on: each goes on that account's own calendar, with the person's day rate and
          the private link to their page.
        </p>
      </section>
    )
  }

  if (link.state === 'stopping') {
    return (
      <section className="card" aria-label="Google Calendar">
        <h2>Google Calendar</h2>
        <p>Disconnecting: taking the app's days off {link.calendarName ?? 'the calendar'}…</p>
        {noteLine}
      </section>
    )
  }

  if (link.state === 'reconnect') {
    return (
      <section className="card attention" aria-label="Google Calendar">
        <h2>Google Calendar needs connecting again</h2>
        {link.problem && <p className="alert">{link.problem}</p>}
        {noteLine}
        {question ?? (
          <div className="actions">
            <a className="button primary" href={connectUrl()}>
              Connect again
            </a>
            <button type="button" className="link danger" onClick={disconnect} disabled={busy}>
              Disconnect
            </button>
          </div>
        )}
        <p className="hint">Until then nothing on {link.calendarName ?? 'the calendar'} is updated. Everything else in the app carries on.</p>
      </section>
    )
  }

  if (link.state === 'choosing' || picking) {
    const use = (choice: CalendarChoice) => {
      // Crew's own invites are on the connected account's calendar, so they stay as they are (ADR 0009).
      const told = invites ? ' Crew keep their own invites, and nothing is sent to them.' : ''
      const go = () =>
        void run(async () => {
          await post<CalendarLink>('/api/calendar/use', { calendarId: choice.id })
          setPicking(false)
          return { ok: true, text: `Jobs go on ${choice.name} from now on.` }
        })
      if (link.state === 'on' && link.calendarName)
        return setAsking({
          question: `Move the app's days from ${link.calendarName} to ${choice.name}? Days before today stay where they are.${told}`,
          yes: 'Move them',
          no: 'Leave them',
          go,
        })
      go()
    }
    return (
      <section className="card" aria-label="Google Calendar">
        <h2>Choose the calendar</h2>
        <p>
          Connected as <b>{link.account}</b>. Which of its calendars should the jobs go on?
        </p>
        <p className="hint">
          Best is a calendar only for jobs, shared with the crew and the office. If there isn't one, make it in Google Calendar ({STEPS}) and it's in
          the list when you come back.
        </p>
        {noteLine}
        <Picker current={link.calendarId} busy={busy} invites={invites} onUse={use} />
        {question ?? (
          <div className="actions">
            {picking && (
              <button type="button" onClick={() => setPicking(false)} disabled={busy}>
                Keep {link.calendarName}
              </button>
            )}
            <button type="button" className="link danger" onClick={disconnect} disabled={busy}>
              Disconnect
            </button>
          </div>
        )}
      </section>
    )
  }

  // The counts come from the server first, so the question comes a moment after the press.
  const turnOn = () =>
    void run(async () => {
      const ahead = await ask<CalendarInvites>('/api/calendar/invites')
      const now = ahead.invites ? `${invitesLabel(ahead.invites, ahead.people)} go out straight away` : 'Nobody is invited straight away'
      const missing = ahead.noEmail.length
        ? ` ${names(ahead.noEmail)} ${ahead.noEmail.length === 1 ? 'has' : 'have'} no email address in the app, so won't be invited.`
        : ''
      // What their invites tell them stays as it was set while invites were off (ADR 0153).
      const telling = link.tell === 'on' ? ' Their invites also tell them what happens next.' : ''
      setAsking({
        question: `Turn on crew invites? ${now}, by email from ${link.account}, and more as crew are offered work.${missing}${telling}`,
        // Who they'd reach, by name and address, with each day's event, so the office can check before anything is sent.
        more: together || ahead.guests.length > 0 ? (
          <>
            {together && (
              <p>
                They go on the calendar the jobs are on, each with that person's day rate and the private link to their page, and anyone who can see its
                events can read them. Better to give the jobs a calendar of their own first, with Change calendar.
              </p>
            )}
            {ahead.guests.length > 0 && (
              <ul className="invitees" aria-label="Who would be invited">
                {ahead.guests.map((g) => (
                  <li key={g.email}>
                    <b>{g.name}</b> <span className="invitee-email">{g.email}</span>
                    <small>{g.days.map((d) => `${d.title} (${dayLabel(d.day, today)})`).join(', ')}</small>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : undefined,
        yes: 'Turn them on',
        no: 'Not now',
        invites: true,
        go: () =>
          void run(async () => {
            await post<CalendarLink>('/api/calendar/invites', { on: true })
            return { ok: true, text: ahead.invites ? `Crew invites are on: ${invitesLabel(ahead.invites, ahead.people)} on their way.` : 'Crew invites are on.' }
          }),
      })
      return undefined
    })

  const turnOff = () =>
    setAsking({
      question:
        'Turn off crew invites? Nothing more is sent, and answers in Google stop counting. Crew already invited keep their invites; answers on their links still count.',
      yes: 'Turn them off',
      no: 'Keep them on',
      invites: true,
      go: () =>
        void run(async () => {
          await post<CalendarLink>('/api/calendar/invites', { on: false })
          return { ok: true, text: 'Crew invites are off.' }
        }),
    })

  return (
    <section className={link.problem ? 'card attention' : 'card'} aria-label="Google Calendar">
      <h2>Google Calendar</h2>
      <p>
        Confirmed jobs go on <b>{link.calendarName}</b>, written by {link.account}, and jobs not confirmed yet go on as HOLD, short for hold the day, once crew are added to them.
      </p>
      {link.problem && (
        <p className="alert" role="alert">
          {link.problem}
        </p>
      )}
      {invites && together && (
        <p className="warn-line">
          Each person's own invite is on this calendar too, with their day rate and the private link to their page, and anyone who can see its events can
          read them. Give the jobs a calendar of their own: make one in Google Calendar ({STEPS}), share it with the crew and the office, then press Change
          calendar.
        </p>
      )}
      {noteLine}
      {question ?? (
        <div className="actions">
          <button type="button" onClick={() => void run(async () => ({ ok: true, text: checked(await post<CalendarCheck>('/api/calendar/check'), onIt) }))} disabled={busy}>
            {late ? 'Checking…' : 'Check calendar'}
          </button>
          <button type="button" onClick={() => setPicking(true)} disabled={busy}>
            Change calendar
          </button>
          <button type="button" className="link danger" onClick={disconnect} disabled={busy}>
            Disconnect
          </button>
        </div>
      )}
      <p className="hint">
        Jobs already on a calendar {link.account} can see? <a href="#jobs/import">Bring them in</a>.
      </p>
      <p className="hint">
        {onIt === 0 ? 'Nothing' : onIt === 1 ? '1 day' : `${onIt} days`} on it from today.
        {link.connectedBy && link.connectedAt ? ` Connected by ${link.connectedBy} ${when(link.connectedAt)}.` : ''} Changes in the app reach
        the calendar within seconds; each night the app also puts back anything changed there by hand.
      </p>
      <div className="invites" role="group" aria-label="Crew invites">
        <h3>Crew invites: {invites ? 'on' : 'off'}</h3>
        {invites ? (
          <p>
            Each person offered or booked gets their own invite to the job's days from {link.account}, asking if they're free, and marked HOLD while the job isn't confirmed.
            Their Yes or No in Google counts as their answer within a couple of minutes.
          </p>
        ) : (
          <p>
            When on, each person offered or booked gets their own invite to the job's days from {link.account}, asking if they're free, and marked HOLD while the job isn't
            confirmed. Their Yes or No in Google counts as their answer.
          </p>
        )}
        {!(together && (invites || invitesQuestion)) && (
          <p className="hint">
            Each invite goes on {link.account}'s own calendar, with that person's day rate and the private link to their page. Share that calendar only with
            people who may read them.
          </p>
        )}
        {invitesQuestion ??
          (!asking && (
            <button type="button" onClick={invites ? turnOff : turnOn} disabled={busy}>
              {invites ? 'Turn off crew invites' : 'Turn on crew invites'}
            </button>
          ))}
        {!invites && <p className="hint">Try it on a test calendar first, with staff as the crew, to see what freelancers will get.</p>}
      </div>
      {invites && <TellGroup link={link} busy={busy} question={tellQuestion} asking={!!asking} setAsking={setAsking} run={run} />}
    </section>
  )
}

const TELL_CHOICES: { mode: TellMode; label: string; line: string }[] = [
  { mode: 'off', label: 'Off', line: 'Invites ask if they’re free. After that, Google emails them only when the job’s name, its days or the place change, or a day comes off.' },
  { mode: 'test', label: 'Only to the addresses below', line: 'For trying it out: everyone else’s invites stay as they are.' },
  { mode: 'on', label: 'On', line: 'Everyone invited is told.' },
]
const TELL_STATE: Record<TellMode, string> = { off: 'off', test: 'being tried', on: 'on' }

/**
 * Whether crew's own invites tell them what happens next (ADR 0153; audit of 12 November 2026, findings 4 and 8): the
 * title of a person's own day says where they stand and their call time, so being booked, or a call time that moves, is
 * emailed to them by Google, and a day that comes off says why. Off to start, as every new way of reaching crew is;
 * "Only to the addresses below" tries it on the office's own first, as WhatsApp's numbers do. On asks first, as it
 * reaches every freelancer; nothing is sent by the switch itself.
 */
function TellGroup({
  link,
  busy,
  question,
  asking,
  setAsking,
  run,
}: {
  link: CalendarLink
  busy: boolean
  question: ReactNode
  asking: boolean
  setAsking: (a: Asking) => void
  run: (what: () => Promise<Note | undefined>) => Promise<void>
}) {
  const mode = link.tell ?? 'off'
  const saved = (link.tellTo ?? []).join('\n')
  const [addresses, setAddresses] = useState(saved)
  // What the server holds comes back as typed; another device's change shows here too.
  useEffect(() => setAddresses(saved), [saved])
  const listed = addresses
    .split(/[\n,;]+/)
    .map((e) => e.trim())
    .filter(Boolean)
  const save = (next: TellMode, done: string) =>
    void run(async () => {
      await post<CalendarLink>('/api/calendar/tell', { mode: next, to: listed })
      return { ok: true, text: done }
    })
  const choose = (next: TellMode) => {
    if (next === 'off') return save('off', 'Crew invites no longer tell crew what happens next.')
    if (next === 'test') return save('test', `Telling crew what happens next is being tried on ${listed.length === 1 ? listed[0] : `${listed.length} addresses`}.`)
    setAsking({
      question:
        'Tell crew what happens next? From now on Google emails each person invited when they’re booked or their call time moves, and a day that comes off says why. Nothing is sent now: their invites’ titles change quietly.',
      yes: 'Turn it on',
      no: 'Not now',
      tell: true,
      go: () => save('on', 'Crew invites now tell crew what happens next.'),
    })
  }
  return (
    <div className="invites" role="group" aria-label="Tell crew what happens next">
      <h3>Tell crew what happens next: {TELL_STATE[mode]}</h3>
      <p>
        Each person’s own invite says where they stand and their call time, such as “Booked: Harbour Lights Festival - Show 1/2, call 08:00”. So Google
        emails them when they’re booked or their call time moves, and a day that comes off says why, such as “Filled by someone else”.
      </p>
      {question ?? (
        <div className="choices" role="radiogroup" aria-label="Who is told">
          {TELL_CHOICES.map((c) => (
            <label key={c.mode} className="signal">
              <input type="radio" name="calendar-tell" value={c.mode} checked={mode === c.mode} disabled={busy || asking} onChange={() => choose(c.mode)} />
              <span>
                <b>{c.label}</b>
                <small>{c.line}</small>
              </span>
            </label>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(mode, 'The addresses are saved.')
        }}
      >
        <div className="field">
          <label htmlFor="calendar-tell-to">Addresses to try it on</label>
          <small className="hint" id="calendar-tell-to-hint">
            Up to {TELL_TO_MAX}, one a line, each the email address of someone in Crew, such as your own. Their invites tell them what happens next while this
            is on “Only to the addresses below”.
          </small>
          <textarea
            id="calendar-tell-to"
            aria-describedby="calendar-tell-to-hint"
            rows={2}
            value={addresses}
            onChange={(e) => setAddresses(e.target.value)}
            placeholder="name@sessionhire.com"
          />
        </div>
        <button disabled={busy || addresses === saved}>Save the addresses</button>
      </form>
    </div>
  )
}

type Loaded = { state: 'loading' } | { state: 'failed'; text: string } | { state: 'ready'; choices: CalendarChoice[] }

/** The calendars the connected account can change, to pick one: its own last, as the one not to pick for jobs. */
function Picker({ current, busy, invites, onUse }: { current: string | null; busy: boolean; invites: boolean; onUse: (choice: CalendarChoice) => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [chosen, setChosen] = useState(current ?? '')
  const got = (choices: CalendarChoice[]) => setLoaded({ state: 'ready', choices: [...choices].sort((a, b) => Number(a.primary) - Number(b.primary)) })
  const load = () => {
    setLoaded({ state: 'loading' })
    ask<CalendarChoice[]>('/api/calendar/calendars').then(got, (err: Error) => setLoaded({ state: 'failed', text: err.message }))
  }
  useEffect(() => {
    load()
    // Back from making one in Google: it's in the list, with what was chosen still chosen.
    const again = () => {
      if (document.visibilityState === 'visible') ask<CalendarChoice[]>('/api/calendar/calendars').then(got, () => undefined)
    }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])

  if (loaded.state === 'loading') return <p className="hint">Getting the account's calendars…</p>
  if (loaded.state === 'failed')
    return (
      <>
        <p className="alert">{loaded.text}</p>
        <button type="button" onClick={load}>
          Try again
        </button>
      </>
    )
  const { choices } = loaded
  if (choices.length === 0) return <p className="alert">This account can't change any calendars. Share one with it, with permission to make changes, then connect again.</p>
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const choice = choices.find((c) => c.id === chosen)
    if (choice) onUse(choice)
  }
  return (
    <form className="choices" onSubmit={submit}>
      {choices.map((c) => (
        <label key={c.id} className="signal">
          <input type="radio" name="calendar" value={c.id} checked={chosen === c.id} onChange={() => setChosen(c.id)} />
          <span>
            <b>{c.name}</b>
            <small>{c.primary ? "The account's own calendar, where crew invites go" : c.access === 'owner' ? 'Owned by this account' : 'Shared with this account'}</small>
          </span>
        </label>
      ))}
      <div aria-live="polite">
        {choices.some((c) => c.primary && c.id === chosen) && (
          <p className="warn-line">
            {invites ? "Each person's own invite is on this calendar too, with their" : "Once they're on, crew invites go on this calendar too, each with that person's"} day
            rate and the private link to their page, and anyone who can see its events can read them. Pick another for the jobs.
          </p>
        )}
      </div>
      <button type="submit" className="primary" disabled={busy || !chosen || chosen === current}>
        Use this calendar
      </button>
    </form>
  )
}
