import { lookInApp } from '../files.ts'
import { newId, QUOTE_EMAIL_LIMITS, type DamageEmailed, type DamageEmailPrefill } from '@sh/shared'
import { useId, useRef, useState } from 'react'
import { Icon } from '../Icon.tsx'
import { NoAnswer, post, serverUrl } from '../server.ts'
import { client, syncSoon } from '../sync.ts'
import { getJson, useAsked } from './rms.ts'

/**
 * Emailing a job's damage and loss statement to the client (ADR 0252, step 3): a compose box filled in by the server from
 * the job and the client's contacts, which the office reads over, changes where it likes, and sends. It goes from
 * operations@ with the statement attached as a PDF, as a quote does (ADR 0101). Nothing here is kept on the device: that
 * it went is on the statement once the server says so.
 */

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const addressesOf = (typed: string) =>
  typed
    .split(/[,\s;]+/)
    .map((s) => s.trim())
    .filter(Boolean)

export function SendDamage({ projectId, onSent, onCancel }: { projectId: string; onSent: (emailed: DamageEmailed) => void; onCancel: () => void }) {
  const [again, setAgain] = useState(0)
  const loaded = useAsked(true, `${projectId}-${again}`, () => getJson<DamageEmailPrefill>(`/api/jobs/${encodeURIComponent(projectId)}/damage/email`), again)
  return (
    <div className="compose" role="group" aria-label="Email the statement">
      {loaded.state === 'loading' ? (
        <p className="hint">Getting the client's details…</p>
      ) : loaded.state === 'ready' ? (
        <Compose projectId={projectId} start={loaded.data} onSent={onSent} onCancel={onCancel} />
      ) : (
        <>
          <p className="warn-line">
            {loaded.state === 'gone' ? loaded.error : 'The server can’t be reached, so the email can’t be put together. Try again with signal.'}
          </p>
          <div className="actions">
            <button type="button" onClick={() => setAgain((n) => n + 1)}>
              Try again
            </button>
            <button type="button" className="link quiet" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}

type Field = 'to' | 'subject'

function Compose({
  projectId,
  start,
  onSent,
  onCancel,
}: {
  projectId: string
  start: DamageEmailPrefill
  onSent: (emailed: DamageEmailed) => void
  onCancel: () => void
}) {
  const [to, setTo] = useState(start.to.join(', '))
  const [subject, setSubject] = useState(start.subject)
  const [message, setMessage] = useState(start.message)
  const [copy, setCopy] = useState(true)
  const [touched, setTouched] = useState<Set<Field>>(new Set())
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // This box's one press of Send: pressed again after a lost signal, it goes once.
  const key = useRef(newId())
  const ids = { to: useId(), subject: useId(), message: useId(), copy: useId() }

  const addresses = addressesOf(to)
  const wrong = addresses.find((a) => !ADDRESS.test(a))
  const faults: Partial<Record<Field, string>> = {
    to: !addresses.length
      ? 'Say who it goes to.'
      : wrong
        ? `“${wrong}” doesn’t look like an email address.`
        : addresses.length > QUOTE_EMAIL_LIMITS.to
          ? `Up to ${QUOTE_EMAIL_LIMITS.to} addresses, please.`
          : undefined,
    subject: subject.trim() ? undefined : 'A subject is needed.',
  }
  // A fault shows once its field is left, or once Send is pressed (design system rule 18): never while it's being typed.
  const shown = (f: Field) => (touched.has(f) || tried ? faults[f] : undefined)
  const touch = (f: Field) => setTouched((was) => new Set(was).add(f))
  const problem = faults.to ?? faults.subject

  const send = async () => {
    if (busy) return
    setTried(true)
    if (problem || !start.canSend) return
    setError('')
    setBusy(true)
    // What's changed on this device goes first, so the statement the server draws has it all.
    if (client.pendingCount) await client.sync().catch(() => undefined)
    if (client.pendingCount) {
      setError('Changes made on this device haven’t reached the server yet, so the statement would go without them. Send it once it says Up to date.')
      return setBusy(false)
    }
    try {
      const { emailed } = await post<{ emailed: DamageEmailed }>(
        `/api/jobs/${encodeURIComponent(projectId)}/damage/email`,
        { to: addresses, subject: subject.trim(), message, key: key.current, ...(start.me ? { copy } : {}) },
        60_000,
      )
      syncSoon()
      void import('../notices.ts').then(({ showToast }) =>
        showToast({
          id: `damage-sent-${key.current}`,
          title: `Statement sent to ${emailed.to.length === 1 ? emailed.to[0] : `${emailed.to.length} people`}`,
          body: `From ${start.from ?? 'operations@'}.`,
        }),
      )
      onSent(emailed)
    } catch (err) {
      setError(
        err instanceof NoAnswer
          ? 'No answer from the server, so it can’t say whether the statement went. Press Send again once you have signal: it only goes once.'
          : (err as Error).message,
      )
    } finally {
      setBusy(false)
    }
  }
  const fault = (f: Field, id: string) => {
    const why = shown(f)
    return why ? (
      <small className="line-problem" id={`${id}-problem`} role="alert">
        {why}
      </small>
    ) : null
  }
  const bad = (f: Field, id: string) => (shown(f) ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-problem` } : {})

  return (
    <div role="form" aria-label="Email the statement">
      {!start.canSend && start.why && (
        <p className="warn-line">
          {start.why}
          {/Admin/.test(start.why) && (
            <>
              {' '}
              <a href="#admin/connections">Admin › Connections</a>
            </>
          )}
        </p>
      )}
      <p className="hint compose-from">
        From {start.from ?? 'the operations mailbox'}, with <b>{start.fileName}</b> attached.{' '}
        <a href={serverUrl(`/api/jobs/${encodeURIComponent(projectId)}/damage.pdf`)} target="_blank" rel="noopener" onClick={lookInApp(serverUrl(`/api/jobs/${encodeURIComponent(projectId)}/damage.pdf`), start.fileName)}>
          Look at the PDF
        </a>
      </p>
      <label className="field" htmlFor={ids.to}>
        To
      </label>
      <input
        id={ids.to}
        value={to}
        onChange={(e) => setTo(e.target.value)}
        onBlur={() => touch('to')}
        inputMode="email"
        autoComplete="off"
        placeholder="name@client.ie, another@client.ie"
        readOnly={busy}
        {...bad('to', ids.to)}
      />
      {fault('to', ids.to)}
      <label className="field" htmlFor={ids.subject}>
        Subject
      </label>
      <input
        id={ids.subject}
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        onBlur={() => touch('subject')}
        maxLength={QUOTE_EMAIL_LIMITS.subject}
        readOnly={busy}
        {...bad('subject', ids.subject)}
      />
      {fault('subject', ids.subject)}
      <label className="field" htmlFor={ids.message}>
        Message
      </label>
      <textarea id={ids.message} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={QUOTE_EMAIL_LIMITS.message} rows={9} readOnly={busy} />
      {start.me && (
        <label className="tick" htmlFor={ids.copy}>
          <input id={ids.copy} type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} disabled={busy} /> Send me a copy ({start.me})
        </label>
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="primary" aria-busy={busy || undefined} disabled={!start.canSend} onClick={() => void send()}>
          {busy ? (
            'Sending…'
          ) : (
            <>
              <Icon name="send" /> Send
            </>
          )}
        </button>
        <button type="button" className="link quiet" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {busy ? 'Sending…' : ''}
      </p>
    </div>
  )
}
