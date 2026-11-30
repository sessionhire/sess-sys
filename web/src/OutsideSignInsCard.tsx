import { plural, type OutsideSignInsStatus } from '@sh/shared'
import { when } from './format.ts'
import { getJson, useAsked } from './jobs/rms.ts'

/**
 * Who can sign in from outside the company, under Admin › Connections
 * (ADR 0226), for the directors: staff on Crew sign in with any Google
 * account whose address is on their page, a personal Gmail as well as a
 * company one. Each such address is listed with its person and when it was
 * last used, so an old one can be taken off. Taking it off their page,
 * archiving them or making them a freelancer signs that account out.
 */
export function OutsideSignInsCard() {
  const loaded = useAsked(true, 'outside-sign-ins', () => getJson<OutsideSignInsStatus>('/api/outside-sign-ins'))
  const s = loaded.state === 'ready' ? loaded.data : undefined
  const company = s?.domains.length ? s.domains.join(' or ') : 'the company'
  return (
    <section className="card company-accounts" aria-labelledby="outside-sign-ins-title">
      <h2 id="outside-sign-ins-title">Signing in from outside {company}</h2>
      <p>
        Staff on Crew can sign in with their own Google account, such as a Gmail, when its address is on their page. These are the addresses that can. Freelancers
        use their links, and nobody else gets in.
      </p>
      {!s ? (
        loaded.state === 'loading' ? (
          <p className="hint" aria-busy="true">
            Reading Crew…
          </p>
        ) : (
          <p className="hint">The server can't be reached, so the list isn't known.</p>
        )
      ) : !s.available ? (
        <p className="hint">Google sign-in is off on this copy, so nobody signs in with Google.</p>
      ) : s.people.length === 0 ? (
        <p className="hint" role="status">
          No staff on Crew have an address outside {company}, so everyone signs in with a company account.
        </p>
      ) : (
        <>
          <p className="hint" role="status">
            {plural(s.people.length, 'address', 'addresses')} can sign in. To stop one, take it off their page, archive them or make them a freelancer: that signs
            the account out at once.
          </p>
          <ul className="account-list">
            {s.people.map((p) => (
              <li key={`${p.personId} ${p.email}`}>
                <span className="account-who">
                  <a href={`#crew/person/${encodeURIComponent(p.personId)}`}>
                    <b>{p.name}</b>
                  </a>
                  <small>{p.email}</small>
                </span>
                <small>{p.lastSignIn ? `Last signed in to this app ${when(p.lastSignIn)}.` : 'Not signed in to this app with it yet.'}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
