import { dayLabel, irishToday, screenWords, USE_RANGES, type Column, type JourneySeen, type OfficeView, type UseAround, type UseJourneys, type UseRange, type UseSummary } from '@sh/shared'
import { useState } from 'react'
import { FirstToPlay } from './FirstToPlay.tsx'
import { GetFile } from './GetFile.tsx'
import { Chart, type Series } from './home/Chart.tsx'
import { Heading } from './Icon.tsx'
import { getJson, useAsked, type Loaded } from './jobs/rms.ts'
import { UseCard } from './UseCard.tsx'
import { UseNow } from './UseNow.tsx'

/**
 * Admin › Use (ADR 0216), for directors: who used the app, which screens
 * they opened, and where they went from each, read from the record of
 * screens opened (ADR 0215). One stretch of days for the whole page. It is
 * for finding where the way people work differs from the way the app
 * expects, so everything here is a count and a path, never a score.
 */

const base = import.meta.env.VITE_API_BASE ?? ''
const RANGE_KEY = 'sh.useRange'
const STAFF: readonly Series[] = [{ name: 'on staff', tone: 'settled' }]
const SHOWN = 12

function lastRange(): UseRange {
  try {
    const n = Number(localStorage.getItem(RANGE_KEY))
    return USE_RANGES.find((r) => r === n) ?? 30
  } catch {
    return 30
  }
}

const times = (n: number) => (n === 1 ? 'once' : `${n.toLocaleString('en-IE')} times`)
const people = (n: number) => (n === 1 ? '1 person' : `${n} people`)
const share = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : '')

/** What every card says while its numbers aren't there. */
function Waiting<T>({ loaded, what }: { loaded: Loaded<T>; what: string }) {
  if (loaded.state === 'loading')
    return (
      <p className="hint" role="status" aria-busy="true">
        Getting {what}…
      </p>
    )
  if (loaded.state === 'offline') return <p className="hint">Needs signal: {what} is kept on the server.</p>
  if (loaded.state === 'gone')
    return (
      <p className="alert" role="alert">
        {loaded.error}
      </p>
    )
  return null
}

export function UsePanel({ office }: { office: OfficeView }) {
  const [days, setDays] = useState<UseRange>(lastRange)
  const [again, setAgain] = useState(0)
  const [screen, setScreen] = useState<string>()
  const summary = useAsked(true, String(days), () => getJson<UseSummary>(`/api/use/summary?days=${days}`), again)
  const s = summary.state === 'ready' ? summary.data : undefined
  const today = irishToday()
  const pick = (d: UseRange) => {
    setDays(d)
    try {
      localStorage.setItem(RANGE_KEY, String(d))
    } catch {
      // Storage that's off just doesn't remember.
    }
  }
  // A day a column up to a month; past that a week a column, where a person who came on three days is one.
  const weekly = days > 30
  const date = (day: string) => String(Number(day.slice(8)))
  const columns: Column[] = weekly
    ? (s?.byWeek ?? []).map((w, i, all) => ({ key: w.week, tick: date(w.week), name: `Week of ${dayLabel(w.week, today)}`, parts: [w.people], ...(i === all.length - 1 ? { now: true } : {}) }))
    : (s?.byDay ?? []).map((d) => ({ key: d.day, tick: date(d.day), name: dayLabel(d.day, today), parts: [d.people], ...(d.day === today ? { now: true } : {}) }))
  const onDays = (n: number) => `on ${n} ${n === 1 ? 'day' : 'days'}`
  const last = (at: string) => `last ${dayLabel(irishToday(new Date(at)), today)}`
  const nothing = !!s && s.screens.length === 0 && s.pages.length === 0
  // The screen whose before and after are shown: the one picked, or the most opened.
  const around = screen && s?.screens.some((x) => x.screen === screen) ? screen : s?.screens[0]?.screen

  return (
    <div className="use">
      <UseNow />

      <section className="card" aria-label="The days looked at">
        <div className="filters" role="group" aria-label="How far back">
          {USE_RANGES.map((d) => (
            <button key={d} type="button" aria-pressed={d === days} onClick={() => pick(d)}>
              Last {d} days
            </button>
          ))}
        </div>
        <Waiting loaded={summary} what="how the app was used" />
        {nothing && (
          <p className="empty">
            {office.recordUse
              ? 'Nothing recorded in these days yet. It fills as people open the app.'
              : 'Nothing recorded in these days, and the record is off: turn it on below to start.'}
          </p>
        )}
        {s && !nothing && (
          <div className="actions">
            <button type="button" className="link" onClick={() => setAgain((n) => n + 1)}>
              Check again
            </button>
          </div>
        )}
      </section>

      {s && !nothing && (
        <>
          <Chart
            title={weekly ? 'People using the app each week' : 'People using the app each day'}
            icon="people"
            series={STAFF}
            columns={columns}
            empty="No one on staff opened the app in these days."
            {...(weekly ? { pages: ['Earlier weeks', 'Later weeks'] } : {})}
          />

          <section className="card" aria-label="Who used it">
            <Heading icon="person">Who used it</Heading>
            <div className="use-around">
              <div>
                <h3>Staff</h3>
                {s.people.length === 0 ? (
                  <p className="empty">No one on staff opened the app in these days.</p>
                ) : (
                  <ul className="use-rows">
                    {s.people.map((p) => (
                      <li key={p.userId ?? ''}>
                        <b>{p.name}</b>
                        <small className="hint">
                          {[`${p.opens.toLocaleString('en-IE')} ${p.opens === 1 ? 'screen' : 'screens'}`, `${p.visits} ${p.visits === 1 ? 'visit' : 'visits'}`, onDays(p.days), last(p.lastAt)].join(' · ')}
                        </small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3>Freelancers, on their own page</h3>
                {s.freelancers.length === 0 ? (
                  <p className="empty">No freelancer’s name in these days. Pages opened before 25 December 2026 were counted without one.</p>
                ) : (
                  <ul className="use-rows">
                    {s.freelancers.map((f) => (
                      <li key={f.personId}>
                        <b>{f.name}</b>
                        <small className="hint">{[`${f.opens.toLocaleString('en-IE')} ${f.opens === 1 ? 'page' : 'pages'}`, onDays(f.days), last(f.lastAt)].join(' · ')}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          <Journeys key={`${days} ${again}`} days={days} />

          <Screens screens={s.screens} picked={around} onPick={setScreen} />

          {around && <Around key={`${around} ${days} ${again}`} screen={around} days={days} screens={s.screens} onPick={setScreen} />}

          {s.pages.length > 0 && (
            <section className="card" aria-label="Pages opened from a link">
              <Heading icon="link">Pages opened from a link</Heading>
              <p className="hint">Freelancers’ own pages, clients’ quote pages and the Apply page. Freelancers known to have opened one are named under Who used it. The rest have no name: clients, applicants, the first look on a new phone, and the office looking at someone’s page.</p>
              <ul className="use-rows">
                {s.pages.map((p) => (
                  <li key={`${p.who} ${p.screen}`}>
                    <span>{screenWords(p.screen)}</span>
                    <small className="hint">
                      {times(p.opens)}
                      {p.people > 0 && ` · ${p.people === 1 ? '1 freelancer' : `${p.people} freelancers`}`}
                    </small>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <FirstToPlay />
      <UseCard office={office} />
    </div>
  )
}

/** The screens staff opened, the most first: names down, read like a list, each with a bar as long as its share of the most opened. */
function Screens({ screens, picked, onPick }: { screens: UseSummary['screens']; picked: string | undefined; onPick: (screen: string) => void }) {
  const [all, setAll] = useState(false)
  const most = screens[0]?.opens ?? 0
  const shown = all ? screens : screens.slice(0, SHOWN)
  return (
    <section className="card" aria-label="Screens opened">
      <Heading icon="count">Screens opened</Heading>
      {screens.length === 0 ? (
        <p className="empty">No screens opened by staff in these days.</p>
      ) : (
        <>
          <p className="hint">The most opened first. Pick one to see where people came from and went next.</p>
          <ul className="use-rows use-screens">
            {shown.map((x) => (
              <li key={x.screen}>
                <button type="button" className="use-screen" aria-pressed={x.screen === picked} onClick={() => onPick(x.screen)}>
                  <span className="use-screen-name">{screenWords(x.screen)}</span>
                  <small className="hint">
                    {times(x.opens)} · {people(x.people)}
                  </small>
                  <span className="use-bar" aria-hidden="true">
                    <span style={{ width: `${most ? Math.max(2, (x.opens / most) * 100) : 0}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {screens.length > SHOWN && (
            <div className="actions">
              <button type="button" className="link quiet" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all ${screens.length}`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** Around one screen: where people were just before it, and where they went next, within the same visit. */
function Around({ screen, days, screens, onPick }: { screen: string; days: UseRange; screens: UseSummary['screens']; onPick: (screen: string) => void }) {
  const loaded = useAsked(true, `${screen} ${days}`, () => getJson<UseAround>(`/api/use/around?days=${days}&screen=${encodeURIComponent(screen)}`))
  const a = loaded.state === 'ready' ? loaded.data : undefined
  const side = (rows: UseAround['before'], none: string) => (
    <ul className="use-rows">
      {rows.map((r) => (
        <li key={r.screen ?? ''}>
          {r.screen === null ? (
            <span className="muted">{none}</span>
          ) : (
            // In a span, so it reads as words in a list of them (app.css: a link-button inside text stays a link).
            <span>
              <button type="button" className="link" onClick={() => onPick(r.screen!)}>
                {screenWords(r.screen)}
              </button>
            </span>
          )}
          <small className="hint">
            {share(r.count, a!.opens)} · {times(r.count)}
          </small>
        </li>
      ))}
    </ul>
  )
  return (
    <section className="card" aria-label="Before and after a screen">
      <Heading icon="history">Before and after</Heading>
      <label className="field">
        Screen
        <select value={screen} onChange={(e) => onPick(e.target.value)}>
          {screens.map((x) => (
            <option key={x.screen} value={x.screen}>
              {screenWords(x.screen)}
            </option>
          ))}
        </select>
      </label>
      <Waiting loaded={loaded} what="where people went" />
      {a && a.opens === 0 && <p className="empty">Not opened in these days.</p>}
      {a && a.opens > 0 && (
        <div className="use-around">
          <div>
            <h3>Where they came from</h3>
            {side(a.before, 'Started here')}
          </div>
          <div>
            <h3>Where they went next</h3>
            {side(a.after, 'Stopped here')}
          </div>
        </div>
      )}
    </section>
  )
}

const visits = (n: number) => (n === 1 ? '1 visit' : `${n.toLocaleString('en-IE')} visits`)

/**
 * The journeys the app was drawn for, beside what visits did (ADR 0218):
 * how many started each, how many got to the end, and for the one picked,
 * each step, where visits stopped and what they opened instead. A visit
 * is counted; nobody is named.
 */
function Journeys({ days }: { days: UseRange }) {
  const loaded = useAsked(true, `journeys ${days}`, () => getJson<UseJourneys>(`/api/use/journeys?days=${days}`))
  const [picked, setPicked] = useState<string>()
  const all = loaded.state === 'ready' ? loaded.data.journeys : undefined
  const started = (j: JourneySeen) => j.steps[0]!.reached
  const finished = (j: JourneySeen) => j.steps[j.steps.length - 1]!.reached
  // The one picked, or the first anyone started.
  const open = all?.find((j) => j.key === picked) ?? all?.find((j) => started(j) > 0)
  return (
    <>
      <section className="card" aria-label="Journeys">
        <Heading icon="trend">Journeys</Heading>
        <p className="hint">Work the app expects to be done in one sitting, step by step, beside what visits did. Pick one to see where visits stopped.</p>
        <Waiting loaded={loaded} what="the journeys" />
        {all && (
          <ul className="use-rows use-screens">
            {all.map((j) => (
              <li key={j.key}>
                <button type="button" className="use-screen" aria-pressed={j.key === open?.key} onClick={() => setPicked(j.key)}>
                  <span className="use-screen-name">{j.name}</span>
                  <small className="hint">{started(j) === 0 ? 'Not started in these days' : `${visits(started(j))} started · ${finished(j)} finished (${share(finished(j), started(j))})`}</small>
                  <span className="use-bar" aria-hidden="true">
                    <span style={{ width: `${started(j) ? (finished(j) / started(j)) * 100 : 0}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          <GetFile href={`${base}/api/use/paths.csv?days=${days}`} name={`paths-last-${days}-days.csv`} label="Download every path" working="Getting the paths…" className="link" />
        </div>
        <p className="hint">The download is every visit in these days, a row for each screen opened and each thing done, with who it was. It opens in a spreadsheet.</p>
      </section>

      {open && (
        <section className="card" aria-label="A journey, step by step">
          <Heading icon="forward">{open.name}</Heading>
          <p className="hint">
            {open.who}. From the map of user flows: {open.from}.
          </p>
          {started(open) === 0 ? (
            <p className="empty">No visit started this in these days.</p>
          ) : (
            <>
              <ol className="use-rows use-steps">
                {open.steps.map((step, i) => {
                  const stop = open.stops.find((x) => x.step === i)
                  return (
                    <li key={step.label}>
                      <b>
                        {i + 1}. {step.label}
                      </b>
                      <small className="hint">
                        {visits(step.reached)}
                        {i > 0 && ` · ${share(step.reached, started(open))} of those that started`}
                      </small>
                      <span className="use-bar" aria-hidden="true">
                        <span style={{ width: `${(step.reached / started(open)) * 100}%` }} />
                      </span>
                      {stop && (
                        <p className="use-stop">
                          {visits(stop.count)} stopped here. Next: {stop.next.map((n) => `${n.screen === null ? 'left the app' : screenWords(n.screen)} (${n.count})`).join(', ')}.
                        </p>
                      )}
                    </li>
                  )
                })}
              </ol>
              {open.minutes !== null && (
                <p className="hint">
                  Start to finish took {open.minutes < 1 ? 'under a minute' : `${Math.round(open.minutes)} ${Math.round(open.minutes) === 1 ? 'minute' : 'minutes'}`} for the visit in the middle of those that finished.
                </p>
              )}
              {open.aside.length > 0 && (
                <>
                  <h3>Opened on the way</h3>
                  <p className="hint">Screens the journey doesn’t have, that visits opened after starting it.</p>
                  <ul className="use-rows">
                    {open.aside.map((a) => (
                      <li key={a.screen}>
                        <span>{screenWords(a.screen)}</span>
                        <small className="hint">{visits(a.count)}</small>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
      )}
    </>
  )
}
