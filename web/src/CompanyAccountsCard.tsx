import { plural, type AccountFlag, type CompanyAccount, type CompanyAccountsStatus } from '@sh/shared'
import { useState } from 'react'
import { Confirm } from './act.tsx'
import { dayOf, when } from './format.ts'
import { getJson, postJson, useAsked } from './jobs/rms.ts'
import { serverUrl } from './server.ts'

/**
 * Who holds a company email address, under Admin › Connections (ADR 0221),
 * for the directors: every account Google Workspace has, beside the people
 * on Crew and who signs in to the app, with the ones worth a look first, so
 * someone who has left but still holds an address is seen. A Workspace
 * admin connects once; the app only reads the list, read again each time
 * the card opens, and suspending or deleting is done in Google Admin from
 * each row's link. The lists grow the page, never a box of their own.
 */

type Note = { ok: boolean; text: string }
const OUTCOMES: Record<string, Note> = {
  connected: { ok: true, text: 'Connected. The list below is read from Google.' },
  cancelled: { ok: false, text: 'Connecting was cancelled.' },
  failed: { ok: false, text: "Connecting didn't work. Please try again, signed in as a Workspace admin." },
  missing: { ok: false, text: "It wasn't connected, because seeing the list of users was left unticked on Google's page. Connect again and allow it." },
  off: { ok: false, text: 'Connecting needs the Google key on the server first.' },
  busy: { ok: false, text: 'Too many tries from here just now. Wait a minute and try again.' },
}

/** How the last try at connecting went: in the address the server sent the browser back to, read once and tidied away. */
const outcome = (() => {
  const params = new URLSearchParams(location.search)
  const got = params.get('accounts')
  if (!got) return undefined
  params.delete('accounts')
  const query = params.toString()
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`)
  return OUTCOMES[got] ?? OUTCOMES.failed
})()

const FLAG_WORDS: Record<AccountFlag, (a: CompanyAccount, days: number) => string> = {
  archived: (a) => `${a.person?.name ?? 'They'} ${a.person?.name ? 'is' : 'are'} archived on Crew, but the address is still live.`,
  idle: (a, days) => (a.lastSignIn ? `Nobody has signed in to it for over ${days} days.` : `Never signed in to, and made over ${days} days ago.`),
  'not-on-crew': () => 'Nobody on Crew has this address. A shared mailbox, or someone not in the app.',
}

const adminLink = (a: CompanyAccount) => `https://admin.google.com/ac/users/${encodeURIComponent(a.id)}`

export function CompanyAccountsCard() {
  const [again, setAgain] = useState(0)
  const loaded = useAsked(true, 'company-accounts', () => getJson<CompanyAccountsStatus>('/api/company-accounts'), again)
  const [note, setNote] = useState<Note | undefined>(outcome)
  const [asking, setAsking] = useState(false)
  const s = loaded.state === 'ready' ? loaded.data : undefined
  const connect = serverUrl('/api/company-accounts/connect')
  const disconnect = async () => {
    const l = await postJson<CompanyAccountsStatus>('/api/company-accounts/disconnect', {})
    setNote(l.state === 'gone' ? { ok: false, text: l.error } : l.state === 'ready' ? { ok: true, text: 'Disconnected. Its key is handed back to Google.' } : undefined)
    setAgain((n) => n + 1)
  }
  const accounts = s?.accounts ?? []
  const look = accounts.filter((a) => a.flag)
  const inUse = accounts.filter((a) => !a.flag && !a.suspended && !a.archived)
  const off = accounts.filter((a) => a.suspended || a.archived)

  return (
    <section className="card company-accounts" aria-labelledby="company-accounts-title">
      <h2 id="company-accounts-title">Company email addresses</h2>
      <p>
        Who holds a company address in Google Workspace, beside who is on Crew and who signs in here, so someone who has left isn't missed. The app only sees
        the list: suspend or delete an account in Google Admin, and archive the person on Crew, which signs them out of the app.
      </p>
      {!s ? (
        loaded.state === 'loading' ? (
          <p className="hint" aria-busy="true">
            Reading the list from Google…
          </p>
        ) : (
          <p className="hint">The server can't be reached, so the list isn't known.</p>
        )
      ) : !s.available ? (
        <p className="hint">Connecting needs the Google key on the server, as sign-in does.</p>
      ) : s.state === 'off' ? (
        <>
          <p className="hint">Not connected. Sign in as a Workspace admin and allow the app to see the list of users. It can't read anyone's mail or change an account.</p>
          <a className="button" href={connect}>
            Connect as a Workspace admin
          </a>
        </>
      ) : (
        <>
          {s.state === 'reconnect' || !s.accounts ? (
            <p className="warn-line" role="status">
              {s.problem ?? 'It needs connecting again.'}
            </p>
          ) : (
            <p className="hint" role="status">
              {plural(accounts.length, 'account')} in Google, read just now.{' '}
              {look.length ? `${plural(look.length, 'is', 'are')} worth a look.` : 'None looks left behind.'}
            </p>
          )}

          {s.accounts && (
            <>
              <h3>Worth a look</h3>
              {look.length ? (
                <ul className="account-list">
                  {look.map((a) => (
                    <AccountRow key={a.id} a={a} days={s.idleDays} />
                  ))}
                </ul>
              ) : (
                <p className="hint">Every live account is on Crew and was signed in to in the last {s.idleDays} days.</p>
              )}
              {s.noAccount.length > 0 && (
                <>
                  <h3>On Crew as staff with no company address</h3>
                  <p className="hint">Google has no account for these addresses any more. If they've left, archive them on Crew.</p>
                  <ul className="account-list">
                    {s.noAccount.map((p) => (
                      <li key={p.id}>
                        <a href={`#crew/person/${encodeURIComponent(p.id)}`}>
                          <b>{p.name}</b>
                        </a>
                        <small>{p.email}</small>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {inUse.length > 0 && (
                <details>
                  <summary>In use ({inUse.length})</summary>
                  <ul className="account-list">
                    {inUse.map((a) => (
                      <AccountRow key={a.id} a={a} days={s.idleDays} />
                    ))}
                  </ul>
                </details>
              )}
              {off.length > 0 && (
                <details>
                  <summary>Suspended or archived in Google ({off.length})</summary>
                  <p className="hint">A suspended account can't sign in, but Google still charges a licence for it until it's deleted or archived.</p>
                  <ul className="account-list">
                    {off.map((a) => (
                      <AccountRow key={a.id} a={a} days={s.idleDays} />
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}

          <p className="hint">
            Connected as {s.account ?? 'a Workspace admin'}
            {s.connectedAt ? ` on ${dayOf(s.connectedAt, true)}` : ''}.
          </p>
          {asking ? (
            <Confirm
              question="Disconnect? The list can't be seen here until a Workspace admin connects again. No account in Google changes."
              yes="Disconnect it"
              loss
              no="Stay connected"
              onYes={() => {
                setAsking(false)
                void disconnect()
              }}
              onNo={() => setAsking(false)}
            />
          ) : (
            <div className="actions">
              {s.state === 'reconnect' && (
                <a className="button" href={connect}>
                  Connect again
                </a>
              )}
              {s.state === 'on' && (
                <button type="button" className="secondary" onClick={() => setAgain((n) => n + 1)}>
                  Read the list again
                </button>
              )}
              <button type="button" className="link danger" onClick={() => setAsking(true)}>
                Disconnect
              </button>
            </div>
          )}
        </>
      )}
      {note && (
        <p className={note.ok ? 'hint' : 'alert'} role={note.ok ? 'status' : 'alert'}>
          {note.text}
        </p>
      )}
    </section>
  )
}

function AccountRow({ a, days }: { a: CompanyAccount; days: number }) {
  const google = a.lastSignIn ? `Google ${dayOf(a.lastSignIn, true)}` : 'Google never'
  const app = a.appSignIn ? `this app ${when(a.appSignIn)}` : 'this app never'
  return (
    <li>
      <span className="account-who">
        <b>{a.name || a.email}</b>
        <small>
          {a.email}
          {a.admin ? ' · admin' : ''}
          {a.suspended ? ' · suspended' : a.archived ? ' · archived' : ''}
        </small>
      </span>
      {a.flag && <small className="account-why">{FLAG_WORDS[a.flag](a, days)}</small>}
      <small>
        Last signed in: {google}, {app}.
        {a.person && (
          <>
            {' '}
            On Crew: <a href={`#crew/person/${encodeURIComponent(a.person.id)}`}>{a.person.name}</a>
            {a.person.archived ? ' (archived)' : ''}.
          </>
        )}
      </small>
      <a href={adminLink(a)} target="_blank" rel="noreferrer">
        Open in Google Admin
      </a>
    </li>
  )
}
