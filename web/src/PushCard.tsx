import type { OfficeView, PushStatus } from '@sh/shared'
import { useState } from 'react'
import { Refusal, useAct } from './act.tsx'
import { getJson, postJson, useAsked } from './jobs/rms.ts'
import { Pending } from './StatusPill.tsx'
import { client } from './sync.ts'
import { useLate } from './useLate.ts'

/**
 * Phone notifications under Admin › Connections (ADR 0267, ADR 0270), for the office. With it on, a member of staff given
 * a job's stage by someone else hears of it on their iPhone or Android phone, or in a browser they turned it on in, the
 * app closed or not, as their bell says it: "Yours now: Quoting on Harbour Lights". Off to start, as every way the app
 * reaches people outside it is (ADR 0048), until launch. "Send me a test" sends to the presser's own phones and browsers
 * only, whatever the switch says, so it can be tried before then.
 */
export function PushCard({ office }: { office: OfficeView }) {
  const { run, error } = useAct()
  const { s, button, said } = useTest('job')
  const on = office.phonePush
  return (
    <section className="card" aria-label="Phone notifications">
      <h2>
        Phone notifications <Pending pending={office.pushPending} />
      </h2>
      <p>
        When someone gives a member of staff a job’s stage, from the Board or the job’s page, the iPhone or Android app tells them, even when it’s closed:
        “Yours now: Quoting on Harbour Lights”. Tapping it opens the job. A task on the to-do list given to them says so the same way, and opens their list. Each person allows notifications on their own phone the first time they sign in
        to the app, or turns them on in a browser under Notifications. Whoever handed it over isn’t told. It stays off until launch, because it reaches
        people outside the app.
      </p>
      {s && !s.apple && <p className="hint">Apple’s push key isn’t on the server yet, so iPhones can’t be sent them. It goes in Railway as APNS_KEY_ID and APNS_KEY_P8.</p>}
      {s && !s.android && <p className="hint">Firebase’s key isn’t on the server yet, so Android phones can’t be sent them. It goes in Railway as FCM_SERVICE_ACCOUNT.</p>}
      <label className="signal">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => void run(() => client.mutate('push.use', { on: e.target.checked }))} />
        <span>
          <b>Tell staff on their phone</b>
          <small>
            {on
              ? 'A stage given to someone goes to their phone or browser, a few seconds after it’s given.'
              : 'Off: nothing is sent to anyone’s phone or browser. The bell in the app still says it.'}
          </small>
        </span>
      </label>
      <Refusal error={error} />
      {s && (
        <p className="hint">
          {s.phones === 0
            ? 'None of your phones or browsers has notifications allowed.'
            : s.phones === 1
              ? 'You have them on one phone or browser.'
              : `You have them on ${s.phones} phones and browsers.`}
        </p>
      )}
      {button}
      {said}
    </section>
  )
}

/** Whether the server can send, and "Send me a test": one of this kind to the presser's own phones and browsers alone. */
function useTest(what: 'job' | 'call') {
  const [asked, setAsked] = useState(0)
  const status = useAsked(true, 'push', () => getJson<PushStatus>('/api/push/status'), asked)
  const s = status.state === 'ready' ? status.data : undefined
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [note, setNote] = useState<{ ok: boolean; text: string }>()
  const test = async () => {
    setBusy(true)
    setNote(undefined)
    const sent = await postJson<{ sent: number }>('/api/push/test', { what })
    setBusy(false)
    setAsked((n) => n + 1)
    if (sent.state === 'ready') setNote({ ok: true, text: sent.data.sent === 1 ? 'Sent. It should show in a few seconds.' : `Sent to ${sent.data.sent} of your phones and browsers.` })
    else setNote({ ok: false, text: sent.state === 'gone' ? sent.error : 'Couldn’t reach the server. Check the signal and try again.' })
  }
  const button = (
    <button type="button" className="secondary" onClick={() => void test()} disabled={busy || !s?.phones} aria-busy={busy}>
      {late ? 'Sending…' : 'Send me a test'}
    </button>
  )
  const said = note && (
    <p className={note.ok ? 'hint' : 'alert'} role={note.ok ? 'status' : 'alert'}>
      {note.text}
    </p>
  )
  return { s, button, said }
}

/**
 * Everyone's call on their phone (ADR 0345), for the office: a switch of its own beside the one above, since it reaches
 * freelancers, who have said yes to nothing yet. Off to start. The test goes to the presser alone, whatever it says.
 */
export function CallsCard({ office }: { office: OfficeView }) {
  const { run, error } = useAct()
  const { button, said } = useTest('call')
  const on = office.dayCards
  return (
    <section className="card" aria-label="Calls on phones">
      <h2>
        Calls on phones <Pending pending={office.dayCardsPending} />
      </h2>
      <p>
        Two hours before their call, everyone booked is told on their phone: “Call 07:30 · Harbour Lights”, with the part of the job, the venue and what they’re on
        next. Tapping it opens their call sheet. If you move the call or the venue after that, or the job is cancelled, their phone says so once. On an iPhone, and on Android 16, the newest
        app keeps it on the Lock Screen until they’re on site. It goes only to people you’ve
        confirmed, on jobs the client has said yes to, and only where there’s a call time. It never shows rates, phone numbers or who else is on.
      </p>
      <label className="signal">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => void run(() => client.mutate('push.dayCards', { on: e.target.checked }))} />
        <span>
          <b>Tell everyone booked their call</b>
          <small>
            {on
              ? 'Staff get it wherever they have notifications on. Freelancers signed in to their page turn it on there, for that phone.'
              : 'Off: nobody is sent their call, and freelancers aren’t asked whether they’d like it.'}
          </small>
        </span>
      </label>
      <Refusal error={error} />
      {on && !office.crewSignIn && <p className="hint">Freelancers can’t sign in to their page yet, so only staff are told. Turn that on under Company › Freelancers signing in.</p>}
      {button}
      {said}
    </section>
  )
}
