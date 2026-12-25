import { dayLabel, irishToday, type OfficeView, type UseStatus } from '@sh/shared'
import { Refusal, useAct } from './act.tsx'
import { getJson, useAsked } from './jobs/rms.ts'
import { Pending } from './StatusPill.tsx'
import { client } from './sync.ts'

/**
 * How the app is used (ADR 0215), for directors: whether the screens people
 * open are recorded, and that something is coming in. On unless a director
 * says: it is kept in the app's own database and sent nowhere, and it is
 * what shows where the paths people take differ from the ones the app was
 * drawn for. It sits at the foot of Admin › Use, under the pages that read it (ADR 0216).
 */
export function UseCard({ office }: { office: OfficeView }) {
  const { run, error } = useAct()
  const on = office.recordUse
  const status = useAsked(true, String(on), () => getJson<UseStatus>('/api/use'))
  const kept = status.state === 'ready' ? status.data : undefined
  return (
    <section className="card" aria-label="How the app is used">
      <h2>
        How the app is used <Pending pending={office.usePending} />
      </h2>
      <p>
        A record of the screens people open, in the order they open them, so you can see where the way people really work differs from the way the
        app expects. It notes the kind of screen (a job’s Crew tab, say), never which job or person. Staff are named, and so are freelancers on their own page; only directors can see it.
        While it’s on, they can also see who has the app open now and on which kind of screen; that isn’t kept.
        Clients’ pages and the Apply page are counted with no names. It stays in this app’s own database, is sent nowhere, and each screen is kept{' '}
        {kept?.keptDays ?? 90} days.
      </p>
      <label className="signal">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => void run(() => client.mutate('use.record', { on: e.target.checked }))} />
        <span>
          <b>Record the screens people open</b>
          <small>{on ? 'On: each screen opened is noted from here on.' : 'Off: nothing is noted. What was kept before stays until its 90 days are up.'}</small>
        </span>
      </label>
      {kept && kept.screens > 0 && (
        <p className="muted">
          {kept.screens.toLocaleString('en-IE')} {kept.screens === 1 ? 'screen' : 'screens'} kept so far
          {kept.people > 0 ? `, from ${kept.people} ${kept.people === 1 ? 'person' : 'people'} on staff` : ''}
          {kept.since ? `, since ${dayLabel(irishToday(new Date(kept.since)))}` : ''}.
        </p>
      )}
      {kept && kept.screens === 0 && on && <p className="muted">Nothing kept yet: it starts as people open the app after this update.</p>}
      <Refusal error={error} />
    </section>
  )
}
