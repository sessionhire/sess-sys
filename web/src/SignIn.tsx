import { useEffect, useState } from 'react'
import { enterPasscode, signInProblem, signInUrl, useAuth } from './auth.ts'
import { demoLink, inApp, leaveDemoLink, ownPage, signInFromApp } from './native.ts'
import { client } from './sync.ts'
import { ThemeButton } from './ThemeButton.tsx'
import { Mark } from './Mark.tsx'
import { PrivacyLink } from './PrivacyLink.tsx'

const PROBLEMS = {
  denied: "That Google account isn't set up for Session Hire. Staff can use their sessionhire.com account, or ask the office to add this address to their page on Crew.",
  cancelled: 'Sign-in was cancelled.',
  failed: "Sign-in didn't work. Please try again.",
}

/**
 * What a device that isn't signed in sees instead of the app: nothing of
 * the company's, just the way in. Changes made on the device before it was
 * signed out stay in its outbox and go once someone signs in.
 */
export function SignIn() {
  const auth = useAuth()
  const passcode = auth.status === 'signed-out' && auth.passcode
  const crew = auth.status === 'signed-out' ? auth.crew : undefined
  const [pending, setPending] = useState(() => client.view().pendingCount)
  useEffect(() => client.subscribe((view) => setPending(view.pendingCount)), [])
  const own = ownPage()
  const demo = demoLink()
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    addEventListener('online', update)
    addEventListener('offline', update)
    return () => {
      removeEventListener('online', update)
      removeEventListener('offline', update)
    }
  }, [])

  return (
    <div className="app signin">
      <header className="top">
        <div className="brand">
          <Mark />
          <span>
            <b><span className="sr-only">Session Hire</span></b>
            <small className="where">Staff sign-in</small>
          </span>
        </div>
        <div className="state">
          <ThemeButton />
        </div>
      </header>
      <section className="card">
        <h1>Sign in</h1>
        {passcode ? (
          <PasscodeForm />
        ) : (
          <>
            {signInProblem && (
              <p className="alert" role="alert">
                {PROBLEMS[signInProblem]}
              </p>
            )}
            <p>Use your Session Hire Google account.</p>
            {/* Back to where they were, or Home, which starts each role on its own view; not the office's Jobs (audit, 5 November 2026, finding 48). */}
            {/* In the phone app, Google opens in the phone's own browser and comes back to the app (ADR 0112). */}
            <a
              className="button primary"
              href={signInUrl(location.hash || '#home')}
              onClick={(e) => {
                if (!inApp()) return
                e.preventDefault()
                void signInFromApp(location.hash || '#home')
              }}
            >
              Sign in with Google
            </a>
            {/* A freelancer who opened their link in the phone app has no account to sign in with: their page, kept by the phone, is one press away (ADR 0271). */}
            {own && !crew && (
              <>
                <p>Freelance crew: your own page is the link the office sent you. This phone has kept it.</p>
                <a className="button" href={own}>
                  Open my page
                </a>
              </>
            )}
            {/* Freelancers have no account here: their own page, by a code to their email (ADR 0312), a page of the server's own. */}
            {crew && (
              <>
                <p>Freelance crew have a page of their own, with their offers, bookings and days off.</p>
                <a className="button" href={crew === 'in' ? '/f/me' : '/signin'}>
                  {crew === 'in' ? 'Open my page' : 'Sign in as freelance crew'}
                </a>
              </>
            )}
            {/* Last and in words: the way in for someone with no account here, such as Apple's and Google's reviewers (ADR 0303). */}
            {demo && (
              <p>
                No Session Hire account? <a href={demo}>Look round the demo</a>, which has made-up jobs, kit and crew.
              </p>
            )}
          </>
        )}
        {!online && <p className="hint">No signal right now. Sign in when you're back online.</p>}
        {pending > 0 && (
          <p className="hint">
            {pending === 1 ? '1 change' : `${pending} changes`} made on this device {pending === 1 ? 'is' : 'are'} waiting, and will sync once you're signed in.
          </p>
        )}
        {/* Before Google hands over their name, email and picture, as the law asks (ADR 0308); and in the phone apps, where both stores ask for it. */}
        <p>
          <PrivacyLink />
        </p>
      </section>
    </div>
  )
}

/** A demo copy's way in: one passcode shared with whoever is shown the demo. */
function PasscodeForm() {
  const back = leaveDemoLink()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <form
      className="passcode"
      onSubmit={(e) => {
        e.preventDefault()
        setBusy(true)
        setProblem(undefined)
        void enterPasscode(value).then((p) => {
          setBusy(false)
          setProblem(p)
        })
      }}
    >
      <p>This is a demo with made-up data. Enter the passcode you were given.</p>
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      <label className="field">
        Passcode
        <input type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} required />
      </label>
      <button type="submit" className="primary" disabled={busy || !value.trim()}>
        Open the demo
      </button>
      {/* In the app, the demo was reached from the real sign-in: the way back to it (ADR 0303). */}
      {back && (
        <p>
          <a href={back}>Back to Session Hire sign-in</a>
        </p>
      )}
    </form>
  )
}
