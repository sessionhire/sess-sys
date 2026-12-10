import type { OfficeView, PushStatus } from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from './act.tsx'
import { getJson, postJson, useAsked } from './jobs/rms.ts'
import { Pending } from './StatusPill.tsx'
import { client } from './sync.ts'
import { useLate } from './useLate.ts'

/**
 * Phone notifications under Admin › Connections (ADR 0267), for the office. With it on, a member of staff given a job's
 * stage by someone else hears of it on their iPhone, the app closed or not, as their bell says it: "Yours now: Quoting
 * on Harbour Lights". Off to start, as every way the app reaches people outside it is (ADR 0048), until launch.
 * "Send me a test" sends to the presser's own phones only, whatever the switch says, so it can be tried before then.
 */
export function PushCard({ office }: { office: OfficeView }) {
  const { run, error } = useAct()
  const [asked, setAsked] = useState(0)
  const status = useAsked(true, 'push', () => getJson<PushStatus>('/api/push/status'), asked)
  const s = status.state === 'ready' ? status.data : undefined
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [note, setNote] = useState<{ ok: boolean; text: string }>()
  const on = office.phonePush
  const test = async () => {
    setBusy(true)
    setNote(undefined)
    const sent = await postJson<{ sent: number }>('/api/push/test', {})
    setBusy(false)
    setAsked((n) => n + 1)
    if (sent.state === 'ready') setNote({ ok: true, text: sent.data.sent === 1 ? 'Sent to your phone. It should show in a few seconds.' : `Sent to your ${sent.data.sent} phones.` })
    else setNote({ ok: false, text: sent.state === 'gone' ? sent.error : 'Couldn’t reach the server. Check the signal and try again.' })
  }
  return (
    <section className="card" aria-label="Phone notifications">
      <h2>
        Phone notifications <Pending pending={office.pushPending} />
      </h2>
      <p>
        When someone gives a member of staff a job’s stage, from the Board or the job’s page, the iPhone app tells them, even when it’s closed: “Yours now:
        Quoting on Harbour Lights”. Tapping it opens the job. Each person allows notifications on their own phone the first time they sign in to the app.
        Whoever handed it over isn’t told. It stays off until launch, because it reaches people outside the app.
      </p>
      {s && !s.configured && (
        <p className="hint">Apple’s push key isn’t on the server yet, so nothing can be sent. It goes in Railway as APNS_KEY_ID and APNS_KEY_P8.</p>
      )}
      <label className="signal">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => void run(() => client.mutate('push.use', { on: e.target.checked }))} />
        <span>
          <b>Tell staff on their phone</b>
          <small>{on ? 'A stage given to someone goes to their iPhone, a few seconds after it’s given.' : 'Off: nothing is sent to anyone’s phone. The bell in the app still says it.'}</small>
        </span>
      </label>
      <Refusal error={error} />
      {s && (
        <p className="hint">
          {s.phones === 0 ? 'None of your phones has the app signed in with notifications allowed.' : s.phones === 1 ? 'You have the app on one phone.' : `You have the app on ${s.phones} phones.`}
        </p>
      )}
      <button type="button" className="secondary" onClick={() => void test()} disabled={busy || !s?.configured || !s.phones} aria-busy={busy}>
        {late ? 'Sending…' : 'Send me a test'}
      </button>
      {note && (
        <p className={note.ok ? 'hint' : 'alert'} role={note.ok ? 'status' : 'alert'}>
          {note.text}
        </p>
      )}
    </section>
  )
}
