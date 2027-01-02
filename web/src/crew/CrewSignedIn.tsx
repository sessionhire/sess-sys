import { plural, type CrewSignIns, type PersonView } from '@sh/shared'
import { useState } from 'react'
import { Confirm, Refusal } from '../act.tsx'
import { when } from '../format.ts'
import { Heading } from '../Icon.tsx'
import { getJson, postJson, useAsked } from '../jobs/rms.ts'
import { showToast } from '../notices.ts'
import { useAccess } from '../role.ts'

/**
 * Where a freelancer is signed in to their own page with a code (ADR 0312),
 * on their Details tab, for whoever books crew: each phone and computer and
 * when it was last used, and signing them out of all of them, for one lost
 * or stolen. Only once freelancers can sign in.
 */
export function CrewSignedIn({ person, on }: { person: PersonView; on: boolean }) {
  const access = useAccess()
  const shown = on && access.can('crew') && person.kind === 'freelancer' && !person.archived
  const [again, setAgain] = useState(0)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const url = `/api/people/${encodeURIComponent(person.id)}`
  // Asked again when their link changes too, as a new one signs them out.
  const loaded = useAsked(shown, `${person.id} ${person.linkToken}`, () => getJson<CrewSignIns>(`${url}/crew-sign-ins`), again)
  if (!shown) return null
  const devices = loaded.state === 'ready' ? loaded.data.devices : undefined
  const go = async () => {
    setBusy(true)
    setError('')
    const done = await postJson<{ ended: number }>(`${url}/crew-sign-out`, {})
    setBusy(false)
    if (done.state !== 'ready') return setError(done.state === 'gone' ? done.error : "They weren't signed out: the server couldn't be reached. Try again once there's signal.")
    setAsking(false)
    setAgain((n) => n + 1)
    showToast({ id: `signed-out-${person.id}`, title: 'Signed out everywhere', body: `${person.name} is signed out on ${plural(done.data.ended, 'device')}.` })
  }
  return (
    <section className="card" aria-label="Signed in to their page">
      <Heading icon="locked">Signed in to their page</Heading>
      {!devices ? (
        <p className="hint" aria-busy={loaded.state === 'loading' || undefined}>
          {loaded.state === 'loading' ? 'Looking…' : "The server can't be reached, so where they're signed in isn't known."}
        </p>
      ) : devices.length === 0 ? (
        <p className="hint">{person.email?.trim() ? 'Not signed in anywhere. They can sign in with a code to their email.' : 'Not signed in anywhere. They need an email on this page to sign in with a code.'}</p>
      ) : (
        <>
          <ul className="account-list">
            {devices.map((d) => (
              <li key={`${d.since} ${d.device}`}>
                <span className="account-who">
                  <b>{d.device || 'A phone or computer'}</b>
                  <small>Signed in {when(d.since)}</small>
                </span>
                <small>Last used {when(d.lastUsed)}</small>
              </li>
            ))}
          </ul>
          {asking ? (
            <Confirm question={`Sign ${person.name} out everywhere?`} yes="Sign out everywhere" no="Keep them signed in" loss onYes={() => void go()} onNo={() => setAsking(false)}>
              They can sign in again with a new code. Their link still opens their page, so make a new link too if a phone was lost.
            </Confirm>
          ) : (
            <div className="actions">
              <button type="button" className="link danger" aria-busy={busy || undefined} disabled={busy} onClick={() => setAsking(true)}>
                Sign out everywhere
              </button>
            </div>
          )}
        </>
      )}
      <Refusal error={error} />
    </section>
  )
}
