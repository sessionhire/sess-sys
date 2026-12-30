import { useEffect, useState } from 'react'
import { browserPushState, turnOffHere, turnOnHere, type BrowserPush } from './webPush.ts'

/**
 * On Notifications, for someone using the app in a browser (ADR 0270): turns on the same notifications the iPhone and
 * Android apps get, for this browser, so a job given to them reaches them with the tab closed. The browser asks from the
 * press; the server sends only once the office has them on (Admin › Connections). Not shown in the apps, which ask
 * by themselves after signing in.
 */
export function BrowserPushSwitch({ officeOn }: { officeOn: boolean }) {
  const [state, setState] = useState<BrowserPush | 'failed' | undefined>()
  const [busy, setBusy] = useState(false)
  useEffect(() => void browserPushState().then(setState), [])
  if (!state || state === 'unsupported') return null
  if (state === 'home-screen')
    return (
      <p className="hint">
        To get a notification when a job is given to you on this iPhone, add the app to your Home Screen (Share › Add to Home Screen) and turn it on there.
      </p>
    )
  const on = state === 'on'
  const flip = async (want: boolean) => {
    setBusy(true)
    if (want) setState(await turnOnHere())
    else {
      await turnOffHere()
      setState(await browserPushState())
    }
    setBusy(false)
  }
  return (
    <>
      <label className="signal">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={busy || state === 'blocked'}
          aria-busy={busy}
          onChange={(e) => void flip(e.target.checked)}
        />
        <span>
          <b>Tell me on this device</b>
          <small>
            {state === 'blocked'
              ? 'Blocked in this browser’s settings for this site. Allow notifications there to turn it on.'
              : on
                ? officeOn
                  ? 'A job given to you, or your next call, shows in this browser, even with the app closed.'
                  : 'On here. Nothing is sent until the office turns phone notifications on.'
                : 'Off: a job given to you shows only here and on the bell.'}
          </small>
        </span>
      </label>
      {state === 'failed' && (
        <p className="alert" role="alert">
          Couldn’t turn it on. Check the signal and try again.
        </p>
      )}
    </>
  )
}
