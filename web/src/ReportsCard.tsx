import { REPORT_KIND_LABELS, REPORT_STATE_LABELS, type AppReports, type ReportState, type View } from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from './act.tsx'
import { when } from './format.ts'
import { Heading } from './Icon.tsx'
import { getJson, useAsked } from './jobs/rms.ts'
import { ReportShots } from './ReportShots.tsx'
import { post } from './server.ts'
import { StatusPill } from './StatusPill.tsx'

/**
 * Admin › Reports (ADR 0317): the bugs and ideas about the app that freelancers sent from their own page, those still open
 * first. Done and Not doing are said on the sender's page too, and Open again takes either back.
 */
type Show = 'open' | 'settled'
type Report = AppReports['reports'][number]

export function ReportsCard({ view }: { view: View }) {
  const loaded = useAsked(true, 'app-reports', () => getJson<AppReports>('/api/reports'))
  const [changed, setChanged] = useState<AppReports>()
  const [show, setShow] = useState<Show>('open')
  const [busy, setBusy] = useState<string>()
  const { run, error } = useAct()
  const all = (changed ?? (loaded.state === 'ready' ? loaded.data : undefined))?.reports
  const shown = all?.filter((r) => (show === 'open') === (r.state === 'open'))

  const settle = (r: Report, state: ReportState) => {
    setBusy(r.id)
    void run(async () => setChanged(await post<AppReports>(`/api/reports/${encodeURIComponent(r.id)}`, { state }))).finally(() => setBusy(undefined))
  }

  return (
    <section className="card" aria-labelledby="reports-head">
      <Heading icon="mail" id="reports-head">
        Bugs and ideas
      </Heading>
      <p className="hint">What freelancers sent about the app from their own page. They see there when you mark one done or not doing.</p>
      {!all ? (
        <p className="hint" role="status" aria-busy={loaded.state === 'loading'}>
          {loaded.state === 'loading' ? 'Getting the reports…' : loaded.state === 'gone' ? loaded.error : 'Needs signal: the reports are kept on the server.'}
        </p>
      ) : (
        <>
          <div className="pills" role="group" aria-label="Show">
            {(['open', 'settled'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}>
                {s === 'open' ? 'Open' : 'Settled'} ({all.filter((r) => (s === 'open') === (r.state === 'open')).length})
              </button>
            ))}
          </div>
          <Refusal error={error} />
          {shown!.length === 0 ? (
            <p className="empty">{all.length === 0 ? 'Nothing sent yet. Freelancers have “Report a bug or send an idea” near the foot of their page.' : show === 'open' ? 'Nothing open. Everything sent is settled.' : 'Nothing settled yet.'}</p>
          ) : (
            <ul className="claude-reads">
              {shown!.map((r) => (
                <li key={r.id} className="claude-read">
                  <div className="claude-read-head">
                    <b>{REPORT_KIND_LABELS[r.kind]}</b>
                    {r.state !== 'open' && <StatusPill tone={r.state === 'done' ? 'confirmed' : 'cancelled'}>{REPORT_STATE_LABELS[r.state]}</StatusPill>}
                  </div>
                  <small className="hint">
                    {r.from && view.crew.people.some((p) => p.id === r.from!.id) ? <a href={`#crew/person/${encodeURIComponent(r.from.id)}`}>{r.from.name}</a> : (r.from?.name ?? 'Someone')}
                    {` · ${when(r.sentAt)}`}
                    {r.device && ` · ${r.device}`}
                  </small>
                  <p className="report-what">{r.what}</p>
                  <ReportShots report={r.id} shots={r.shots} from={r.from?.name ?? 'Someone'} />
                  <div className="actions">
                    {r.state === 'open' ? (
                      <>
                        <button type="button" disabled={busy === r.id} onClick={() => settle(r, 'done')}>
                          Mark done
                        </button>
                        <button type="button" disabled={busy === r.id} onClick={() => settle(r, 'no')}>
                          Not doing
                        </button>
                      </>
                    ) : (
                      <button type="button" disabled={busy === r.id} onClick={() => settle(r, 'open')}>
                        Open again
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
