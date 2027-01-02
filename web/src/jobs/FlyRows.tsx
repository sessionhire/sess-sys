import {
  FLY_NOT_A_SIGN_OFF,
  hangInWords,
  irishClock,
  irishDay,
  irishToday,
  NOT_GIVEN,
  stampLabel,
  ticksThatCount,
  weekdayLabel,
  type FlyIssue,
  type FlyRow,
  type FlySheetView,
  type View,
} from '@sh/shared'
import { useEffect, useId } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'

/**
 * A fly sheet as it's read (ADR 0390): the same lines in the same order as the crew's page (server/src/crew/fly-page.ts),
 * on the screen, as it's checked before it's issued, and on paper.
 */

const nameOf = (view: View, id: string | null) => view.crew.people.find((p) => p.id === id)?.name

const when = (at: string) => (irishDay(at) === irishToday() ? irishClock(at) : `${weekdayLabel(irishDay(at))} ${irishClock(at)}`)

/** What a line says, apart from its tick. */
function Line({ row: r }: { row: Pick<FlyRow, 'label' | 'what' | 'value'> & Partial<Pick<FlyRow, 'since' | 'was'>> }) {
  return (
    <>
      <span className="fly-what">
        <b>{r.label}</b>
        {r.what && <span> {r.what}</span>}
      </span>
      {r.value === null ? <strong className="fly-was">{NOT_GIVEN}</strong> : r.value ? <strong>{r.value}</strong> : null}
      {r.was !== undefined && <small className="fly-was">{`Changed in version ${r.since}, was ${r.was}`}</small>}
    </>
  )
}

const PARTS: readonly [string, RegExp][] = [
  ['From the top down', /^(frame|b\d+)$/],
  ['How high it goes', /^(top|bottom)$/],
  ['What it weighs', /^(weight|p\d+)$/],
]

/** The lines under their three headings. `tick` where a line can be ticked here; `paper` has an empty box for each instead. */
export function FlyLines({
  rows,
  tick,
  paper = false,
}: {
  rows: readonly (Pick<FlyRow, 'key' | 'label' | 'what' | 'value' | 'tick'> & Partial<Pick<FlyRow, 'since' | 'was'>>)[]
  tick?: { done: (row: string) => string | undefined; set: (row: string, on: boolean) => void } | undefined
  paper?: boolean
}) {
  return PARTS.map(([title, keys]) => (
    <div key={title} className="fly-part">
      <h3 className="group">{title}</h3>
      <ol className="fly-rows">
        {rows
          .filter((r) => keys.test(r.key))
          .map((r) => {
            const by = tick?.done(r.key)
            return (
              <li key={r.key} className={by === undefined ? undefined : 'done'}>
                {r.tick && tick ? (
                  <label>
                    <input type="checkbox" checked={by !== undefined} onChange={(e) => tick.set(r.key, e.target.checked)} />
                    <Line row={r} />
                    {by !== undefined && <small>{by}</small>}
                  </label>
                ) : (
                  <div className={paper && r.tick ? 'fly-paper-tick' : undefined}>
                    <Line row={r} />
                  </div>
                )}
              </li>
            )
          })}
      </ol>
    </div>
  ))
}

/** What's out: its version and who stands behind it, what changed, and every line to tick. Opening it is what "opened" means. */
export function FlyRead({ view, sheet: s }: { view: View; sheet: FlySheetView }) {
  const { personId } = useAccess()
  const { run, error } = useAct()
  const issue = s.issued
  const mine = personId && issue && !(s.opened.find((o) => o.personId === personId)?.version === issue.version)
  useEffect(() => {
    if (mine) void client.mutate('flySheet.open', { id: s.id, version: issue.version, by: personId, at: new Date().toISOString() }).catch(() => {})
  }, [mine, s.id, issue?.version, personId])
  if (!issue) return null
  const ticks = ticksThatCount(issue, s.ticks)
  return (
    <div className="fly-read">
      {issue.changes.length > 0 && (
        <div className="warn-line">
          <p>
            <b>{`Changed in version ${issue.version}.`}</b> Each changed line needs doing and ticking again.
          </p>
          <ul>
            {issue.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {issue.sheet.note && <p className="lines">{issue.sheet.note}</p>}
      <FlyLines
        rows={issue.rows}
        tick={{
          done: (row) => {
            const t = ticks.get(row)
            return t && `Done by ${nameOf(view, t.by) ?? 'someone'}, ${when(t.at)}`
          },
          set: (row, on) => void run(() => client.mutate('flySheet.tick', { id: s.id, row, on, version: issue.version, by: personId ?? null, at: new Date().toISOString() })),
        }}
      />
      <Refusal error={error} />
      <p className="hint">{FLY_NOT_A_SIGN_OFF}</p>
    </div>
  )
}

/** "Version 2, checked and issued by Aoife Brennan, 2 Jan 2027, 14:05". */
export const issuedSaid = (view: View, issue: FlyIssue) => `Version ${issue.version}, checked and issued by ${nameOf(view, issue.by) ?? 'the office'}, ${stampLabel(issue.at)}`

/** One sheet on one page, with a box to tick by hand beside each line. */
export function FlyPaper({ view, job, sheet: s }: { view: View; job: string; sheet: FlySheetView }) {
  const issue = s.issued
  const id = useId()
  if (!issue) return null
  return (
    <div className="print-sheet fly-paper" aria-labelledby={id}>
      <style>{'@page { size: A4; margin: 12mm; }'}</style>
      <header>
        <p className="kicker">Session Hire · fly sheet</p>
        <h1 id={id}>{`${issue.sheet.name}: ${job}`}</h1>
        <p>
          <b>{issuedSaid(view, issue)}</b>
        </p>
        <p>{`${hangInWords(issue.sheet)}. Typed from ${issue.sheet.design}.`}</p>
        {issue.sheet.note && <p className="lines">{issue.sheet.note}</p>}
      </header>
      <FlyLines rows={issue.rows} paper />
      <footer>{`Version ${issue.version}. Check the call sheet for a newer one before the hang goes up. ${FLY_NOT_A_SIGN_OFF}`}</footer>
    </div>
  )
}
