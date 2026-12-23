import type { OfficeView } from '@sh/shared'
import { Refusal, useAct } from './act.tsx'
import { Pending } from './StatusPill.tsx'
import { client } from './sync.ts'

/**
 * Freelancers sign in to their own page with a code (ADR 0312), for the
 * office. Off until it's turned on, as it emails whoever asks for a code;
 * their private links work the same either way.
 */
export function CrewSignInCard({ office }: { office: OfficeView }) {
  const { run, error } = useAct()
  const on = office.crewSignIn
  return (
    <section className="card" aria-label="Freelancers signing in">
      <h2>
        Freelancers signing in <Pending pending={office.crewSignInPending} />
      </h2>
      <p>
        A freelancer types the email or mobile on their Crew page and gets a six-digit code by email, from the operations mailbox. They stay signed in on that
        phone or computer until they sign out. They see their own page and nothing else, and the links you send them go on working.
      </p>
      <label className="signal">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => void run(() => client.mutate('links.signIn', { on: e.target.checked }))} />
        <span>
          <b>Let freelancers sign in with a code</b>
          <small>{on ? 'On: a freelancer with an email on their Crew page can sign in.' : 'Off: freelancers use their links, and no codes are sent.'}</small>
        </span>
      </label>
      {on && (
        <p className="hint">
          They sign in at{' '}
          <a href="/signin" target="_blank" rel="noreferrer">
            {location.host}/signin
          </a>
          . Someone with no email on their page can't get a code, so they use their link.
        </p>
      )}
      <Refusal error={error} />
    </section>
  )
}
