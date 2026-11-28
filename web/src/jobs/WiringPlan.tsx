import { quoteToWire, spanLabel, type JobView, type View } from '@sh/shared'
import { quoteWiring, WIRING_CSS, wiringPaper, type WiringGroup, type WiringSheet } from '@sh/shared/led-wiring'
import { useEffect, useMemo, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Heading } from '../Icon.tsx'

/**
 * The crew's wiring plan for the LED screens on a job's quote (ADR 0212), on its Show pack tab: each screen from
 * behind, every data line with its port and every power circuit with its way on the distro, and the same in words.
 *
 * It is drawn on this device from the quote, by the sums that counted the screen, so it is there with no signal and
 * never says another number than the quote. A phone that is sent no quotes (ADR 0042) holds nothing to draw it from:
 * crew open the same plan from their call sheet, where the server draws it.
 */

/** A list is open while it's short enough to read at a glance, and folded behind its count when it's long. */
const OPEN_UP_TO = 12

function Runs({ groups, what, paper }: { groups: readonly WiringGroup[]; what: 'line' | 'circuit'; paper: boolean }) {
  const count = groups.reduce((n, g) => n + g.runs.length, 0)
  const lists = groups.map((g, i) => (
    <div key={i} className="wire-group">
      {g.title && <p className="wire-unit">{g.title}</p>}
      <ul className="wire-runs">
        {g.runs.map((r, j) => (
          <li key={j}>
            <b>{r.label}</b>
            <span>{r.says}</span>
            {r.also.map((a) => (
              <small key={a}>{a}</small>
            ))}
          </li>
        ))}
      </ul>
    </div>
  ))
  if (paper) return <>{lists}</>
  return (
    <details className="wire-words" open={count <= OPEN_UP_TO}>
      <summary>
        Each {what} in words ({count.toLocaleString('en-IE')})
      </summary>
      <div>{lists}</div>
    </details>
  )
}

function Figure({ title, figure, groups, what, paper }: { title: string; figure: { svg: string; key: string }; groups: readonly WiringGroup[]; what: 'line' | 'circuit'; paper: boolean }) {
  return (
    <div className="wire-part-of">
      <h4>{title}</h4>
      <figure className="wire-figure">
        {/* The drawing is the shared code's own string of SVG, every word in it escaped there (led-wiring.ts). */}
        {/* Reached by the keyboard too, so that a wide one can be pushed sideways without a pointer. */}
        <div className="wire-scroll" tabIndex={0} role="group" aria-label={`${title}, drawn`} dangerouslySetInnerHTML={{ __html: figure.svg }} />
        <figcaption className="hint">{figure.key}</figcaption>
      </figure>
      <Runs groups={groups} what={what} paper={paper} />
    </div>
  )
}

function Sheet({ sheet, paper }: { sheet: WiringSheet; paper: boolean }) {
  const notes = (
    <ul className="wire-notes">
      {sheet.notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  )
  return (
    <article className="wire-sheet" aria-label={sheet.title}>
      <h3>{sheet.title}</h3>
      {sheet.facts.map((f) => (
        <p key={f}>{f}</p>
      ))}
      {sheet.warns.map((w) => (
        <p key={w} className="warn-line">
          {w}
        </p>
      ))}
      {sheet.screens.map((screen, i) => (
        <div key={i} className="wire-screen">
          {screen.data && <Figure title={`${screen.name ? `${screen.name}: ` : ''}Data lines`} figure={screen.data.figure} groups={screen.data.groups} what="line" paper={paper} />}
          {screen.power && <Figure title={`${screen.name ? `${screen.name}: ` : ''}Power`} figure={screen.power.figure} groups={screen.power.groups} what="circuit" paper={paper} />}
        </div>
      ))}
      {sheet.notes.length > 0 &&
        (paper ? (
          notes
        ) : (
          <details className="wire-words">
            <summary>How to read it</summary>
            {notes}
          </details>
        ))}
    </article>
  )
}

/**
 * The plan on paper: black on white whatever the screen's theme, each screen starting where a page can break before it,
 * and the page on its side where a screen is too wide for an upright one.
 */
function WiringPaper({ job, sheets }: { job: JobView; sheets: readonly WiringSheet[] }) {
  return (
    <div className="print-sheet wiring wiring-paper">
      <style>{`@page { size: ${wiringPaper(sheets)}; margin: 12mm; }`}</style>
      <header>
        <p className="kicker">Session Hire · wiring plan</p>
        <h1>{job.name}</h1>
        <p>
          {job.span ? spanLabel(job.span) : 'No dates yet'}
          {job.client && ` · for ${job.client.name}`} · printed {new Date().toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      </header>
      {sheets.map((s) => (
        <Sheet key={s.id} sheet={s} paper />
      ))}
    </div>
  )
}

/** The card on a job's Show pack tab. Nothing where the job's quote has no LED screen, or this device holds no quote. */
export function WiringCard({ view, job }: { view: View; job: JobView }) {
  const quote = quoteToWire(view.money.quotesOf(job.id))
  const models = view.warehouse.models
  const [turned, setTurned] = useState(false)
  const sheets = useMemo(() => (quote?.lines.some((l) => l.screen) ? quoteWiring(quote.lines, models, turned) : []), [quote, models, turned])
  const [printing, setPrinting] = useState<false | 'button' | 'browser'>(false)
  const any = sheets.length > 0
  useEffect(() => {
    if (!any) return
    // Drawn before the browser takes its picture of the page, so Ctrl+P prints the plan rather than the screen.
    const before = () => flushSync(() => setPrinting((p) => p || 'browser'))
    addEventListener('beforeprint', before)
    return () => removeEventListener('beforeprint', before)
  }, [any])
  useEffect(() => {
    if (!printing) return
    const done = () => setPrinting(false)
    addEventListener('afterprint', done)
    const frame = printing === 'button' ? requestAnimationFrame(() => print()) : 0
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('afterprint', done)
    }
  }, [printing])
  if (!any) return null
  // What the tick turns it to: the end one screen isn't taken to be fed at, or with screens of both kinds, the other.
  const ends = new Set(sheets.map((s) => (turned ? s.fed : s.fed === 'top' ? 'bottom' : 'top')))
  const other = ends.size === 1 ? `the ${[...ends][0]}` : 'the other end'
  return (
    <section className="card wiring" aria-label="Wiring plan">
      <style>{WIRING_CSS}</style>
      <Heading icon="cable">Wiring plan</Heading>
      <p className="hint">
        For the crew who cable {sheets.reduce((n, s) => n + Math.max(1, s.screens.length), 0) > 1 ? 'the LED screens' : 'the LED screen'} on this job's quote. Everyone who has said yes to a call on this job has it on their call sheet too.
      </p>
      {sheets.map((s) => (
        <Sheet key={s.id} sheet={s} paper={false} />
      ))}
      <label className="tick">
        <input type="checkbox" checked={turned} onChange={(e) => setTurned(e.target.checked)} />
        <span>
          Fed from {other}
          <small>Draws every line and circuit starting there. It isn't kept: the crew turn their own copy the same way.</small>
        </span>
      </label>
      <div className="actions">
        <button type="button" onClick={() => setPrinting('button')} disabled={!!printing}>
          Print the wiring plan
        </button>
      </div>
      {printing && createPortal(<WiringPaper job={job} sheets={sheets} />, document.body)}
    </section>
  )
}
