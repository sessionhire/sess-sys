import { fullDate, irishDay, dateOfBirthShown, type IdentityDetails, type IdentityDetailsShown, type IdentityField, type PersonView } from '@sh/shared'
import { useId, useState, type FormEvent } from 'react'
import { Refusal } from '../act.tsx'
import { markSignedOut } from '../auth.ts'
import { Heading } from '../Icon.tsx'
import { getJson, useAsked } from '../jobs/rms.ts'
import { useAccess } from '../role.ts'

const base = import.meta.env.VITE_API_BASE ?? ''

/**
 * Someone's date of birth and passport number (ADR 0228), for travel and insurance: kept as their payment details are
 * (ADR 0193), locked on the server, for directors and the office only, masked until a director shows them in full.
 */

const LABELS: Record<IdentityField, string> = { dateOfBirth: 'Date of birth', passport: 'Passport number' }
const FIELDS = Object.keys(LABELS) as IdentityField[]
const NONE: IdentityDetails = { dateOfBirth: '', passport: '' }

export function IdentityCard({ person }: { person: PersonView }) {
  const access = useAccess()
  const money = access.can('money')
  const seesFull = !access.role || access.role === 'director'
  const [full, setFull] = useState(false)
  const [editing, setEditing] = useState(false)
  const [again, setAgain] = useState(0)
  const loaded = useAsked<IdentityDetailsShown>(money, `${person.id}:${full}`, () => getJson(`/api/people/${encodeURIComponent(person.id)}/identity${full ? '?full=1' : ''}`), again)
  if (!money) return null
  const shown = loaded.state === 'ready' ? loaded.data : null
  const done = () => {
    setEditing(false)
    setFull(false)
    setAgain((n) => n + 1)
  }
  return (
    <section className="card payment-card" aria-label="Passport and date of birth">
      <Heading icon="locked">Passport and date of birth</Heading>
      <p className="hint">
        {seesFull ? 'Only directors and the office see these, and only directors in full.' : 'You see these masked; only a director sees them in full.'} They’re kept locked on the server, not on
        this device.
      </p>
      {loaded.state === 'loading' && <p className="hint">Asking the server…</p>}
      {loaded.state === 'offline' && <p className="hint">These need signal: they aren’t kept on this device. Try again once it’s back.</p>}
      {loaded.state === 'gone' && <Refusal error={loaded.error} />}
      {shown && editing ? (
        shown.full || !shown.kept || !seesFull ? (
          <IdentityForm person={person} was={seesFull ? shown.details : NONE} changedAt={shown.changedAt ?? null} afresh={!seesFull && shown.kept} onDone={done} onCancel={done} />
        ) : (
          <p className="hint">Asking the server…</p>
        )
      ) : shown ? (
        <>
          {shown.kept ? (
            <dl className="facts">
              {FIELDS.filter((f) => shown.details[f]).map((f) => (
                <div key={f}>
                  <dt>{LABELS[f]}</dt>
                  <dd>{f === 'dateOfBirth' && shown.full ? dateOfBirthShown(shown.details.dateOfBirth) : shown.details[f]}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="empty">None yet.</p>
          )}
          {shown.kept && shown.changedAt && (
            <p className="hint">
              Given or changed {fullDate(irishDay(shown.changedAt))}
              {shown.changedBy ? ` by ${shown.changedBy}` : ''}.
            </p>
          )}
          <div className="actions">
            {shown.kept && seesFull && (
              <button type="button" onClick={() => setFull(!shown.full)} aria-pressed={shown.full}>
                {shown.full ? 'Hide' : 'Show in full'}
              </button>
            )}
            <button type="button" onClick={() => (setFull(seesFull), setEditing(true))}>
              {shown.kept ? 'Change' : 'Add passport and date of birth'}
            </button>
          </div>
        </>
      ) : null}
    </section>
  )
}

function IdentityForm(p: { person: PersonView; was: IdentityDetails; changedAt: string | null; afresh?: boolean; onDone: () => void; onCancel: () => void }) {
  const { person, was, afresh, onDone, onCancel } = p
  const id = useId()
  const [f, setF] = useState<IdentityDetails>({ ...was, dateOfBirth: was.dateOfBirth ? dateOfBirthShown(was.dateOfBirth) : '' })
  // When they had last changed as this opened, as for their payment details (ADR 0304).
  const [changedAt, setChangedAt] = useState(p.changedAt)
  const [errors, setErrors] = useState<Partial<Record<IdentityField, string>>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (afresh && Object.values(f).every((v) => !v.trim())) return setError('Type them first. Only a director can take them off.')
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`${base}/api/people/${encodeURIComponent(person.id)}/identity`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...f, was: changedAt }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      })
      if (res.status === 401) markSignedOut()
      const body = (await res.json().catch(() => ({}))) as IdentityDetailsShown & { error?: string; errors?: Partial<Record<IdentityField, string>> }
      if (!res.ok) {
        setErrors(body.errors ?? {})
        setError(body.errors ? '' : (body.error ?? `The server answered ${res.status}.`))
        if (res.status === 409) setChangedAt(body.changedAt ?? null)
        return
      }
      onDone()
    } catch {
      setError('They weren’t saved: there’s no signal. Try again once it’s back.')
    } finally {
      setBusy(false)
    }
  }
  const field = (k: IdentityField, placeholder: string) => (
    <label key={k}>
      {LABELS[k]}
      <input
        value={f[k]}
        onChange={(e) => setF((before) => ({ ...before, [k]: e.target.value }))}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={errors[k] ? `${id}-${k}` : undefined}
      />
      {errors[k] && (
        <span className="alert" id={`${id}-${k}`}>
          {errors[k]}
        </span>
      )}
    </label>
  )
  return (
    <form className="grid-form" onSubmit={(e) => void save(e)} aria-label={`Passport and date of birth for ${person.name}`}>
      {field('dateOfBirth', '18/08/1998')}
      {field('passport', 'PA1234567')}
      <p className="hint wide">{afresh ? 'Type them both as they are now: what you save replaces what’s kept.' : 'Clear them both and save to take them off.'}</p>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary" aria-busy={busy || undefined} disabled={busy}>
          Save
        </button>
        <button type="button" className="link quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
