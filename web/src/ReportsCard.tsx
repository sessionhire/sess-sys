import { REPORT_KIND_LABELS, REPORT_STATE_LABELS, REPORT_STATES, reportOver, type AppReports, type ReportState, type View } from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from './act.tsx'
import { when } from './format.ts'
import { Heading } from './Icon.tsx'
import { getJson, useAsked } from './jobs/rms.ts'
import { ReportShots } from './ReportShots.tsx'
import { showToast } from './notices.ts'
import { post } from './server.ts'
import { StatusPill } from './StatusPill.tsx'

/**
 * Admin › Reports (ADR 0317): the bugs and ideas about the app that freelancers sent from their own page, those still going
 * first. Where each is at (ADR 0322) is said on the sender's page in the same words.
 */
type Show = 'going' | 'over'
const SHOWS: Record<Show, string> = { going: 'Open', over: 'Settled' }
type Report = AppReports['reports'][number]

export function ReportsCard({ view }: { view: View }) {
  const loaded = useAsked(true, 'app-reports', () => getJson<AppReports>('/api/reports'))
  const [changed, setChanged] = useState<AppReports>()
  const [show, setShow] = useState<Show>('going')
  const [busy, setBusy] = useState<string>()
  const { run, error } = useAct()
  const all = (changed ?? (loaded.state === 'ready' ? loaded.data : undefined))?.reports
  const shown = all?.filter((r) => (show === 'over') === reportOver(r.state))

  const say = (r: Report, state: ReportState) => {
    setBusy(r.id)
    const put = async (to: ReportState) => setChanged(await post<AppReports>(`/api/reports/${encodeURIComponent(r.id)}`, { state: to }))
    void run(async () => {
      await put(state)
      // Live and Not doing take it off the list it was on, so what was said is said over the page, with its way back.
      showToast({
        id: `report-${r.id}-${Date.now()}`,
        title: `${REPORT_KIND_LABELS[r.kind]}: ${REPORT_STATE_LABELS[state].toLowerCase()}`,
        body: r.from ? `${r.from.name} sees that on their page.` : '',
        undo: () => put(r.state),
        undone: `Back to ${REPORT_STATE_LABELS[r.state].toLowerCase()}`,
      })
    }).finally(() => setBusy(undefined))
  }

  return (
    <section className="card" aria-labelledby="reports-head">
      <Heading icon="mail" id="reports-head">
        Bugs and ideas
      </Heading>
      <p className="hint">What freelancers sent about the app from their own page. Say where each is at, and they see it there.</p>
      {!all ? (
        <p className="hint" role="status" aria-busy={loaded.state === 'loading'}>
          {loaded.state === 'loading' ? 'Getting the reports…' : loaded.state === 'gone' ? loaded.error : 'Needs signal: the reports are kept on the server.'}
        </p>
      ) : (
        <>
          <div className="pills" role="group" aria-label="Show">
            {(['going', 'over'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}>
                {SHOWS[s]} ({all.filter((r) => (s === 'over') === reportOver(r.state)).length})
              </button>
            ))}
          </div>
          <Refusal error={error} />
          {shown!.length === 0 ? (
            <p className="empty">{all.length === 0 ? 'Nothing sent yet. Freelancers have “Report a bug or send an idea” near the foot of their page.' : show === 'going' ? 'Nothing open. Everything sent is settled.' : 'Nothing settled yet.'}</p>
          ) : (
            <ul className="claude-reads">
              {shown!.map((r) => (
                <li key={r.id} className="claude-read">
                  <div className="claude-read-head">
                    <b>{REPORT_KIND_LABELS[r.kind]}</b>
                    <StatusPill tone={r.state === 'open' ? 'pending' : r.state === 'no' ? 'cancelled' : 'confirmed'}>{REPORT_STATE_LABELS[r.state]}</StatusPill>
                  </div>
                  <small className="hint">
                    {r.from && view.crew.people.some((p) => p.id === r.from!.id) ? <a href={`#crew/person/${encodeURIComponent(r.from.id)}`}>{r.from.name}</a> : (r.from?.name ?? 'Someone')}
                    {` · Sent ${when(r.sentAt)}`}
                    {r.device && ` · ${r.device}`}
                    {r.issue && (
                      <>
                        {' · '}
                        <a href={r.issue.url} target="_blank" rel="noreferrer">
                          #{r.issue.number} on GitHub
                        </a>
                      </>
                    )}
                  </small>
                  <p className="report-what">{r.what}</p>
                  <ReportShots report={r.id} shots={r.shots} from={r.from?.name ?? 'Someone'} />
                  <label className="report-at">
                    Where it’s at
                    <select value={r.state} disabled={busy === r.id} onChange={(e) => say(r, e.target.value as ReportState)}>
                      {REPORT_STATES.map((x) => (
                        <option key={x} value={x}>
                          {REPORT_STATE_LABELS[x]}
                        </option>
                      ))}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
