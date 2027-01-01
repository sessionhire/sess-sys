import type { VenueCorrection } from '@sh/shared'
import { numberTyped } from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { refusal } from '../crew/Documents.tsx'
import { client } from '../sync.ts'
import type { VenueDef } from '../venue/types'

const base = import.meta.env.VITE_API_BASE ?? ''

/** A plan's settings put right (ADR 0334), against the file they were read from; the building itself stays as it was drawn. */
async function saveSettings(planId: string, updated: string, def: VenueDef, change: Partial<VenueDef>) {
  const { id, metresPerUnit, origin, zUp, layers } = { ...def, ...change }
  const body: VenueCorrection = { updated, venue: { id, metresPerUnit, origin, zUp, layers } }
  let res: Response
  try {
    res = await fetch(`${base}/api/attachments/${encodeURIComponent(planId)}/settings?client=${encodeURIComponent(client.clientId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    })
  } catch {
    throw new Error('Not saved: putting a plan right needs signal. Try again when you have it.')
  }
  if (!res.ok) throw await refusal(res)
}

const metres = (n: number) => `${n.toFixed(2)} m`

/**
 * The plan's size from one thing somebody has really measured (ADR 0334): measure it in the drawing, type what the tape
 * said, and the whole building follows, with everything marked on it. A model lying on its side is stood up here too.
 */
export function PlanSize({ def, updated, planId, length }: { def: VenueDef; updated: string; planId: string; length: number | null }) {
  const { run, error, refuse } = useAct()
  const [real, setReal] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (change: Partial<VenueDef>) => {
    setBusy(true)
    if (await run(() => saveSettings(planId, updated, def, change))) setReal('')
    setBusy(false)
  }
  const typed = numberTyped(real)
  const by = length && typed > 0 ? typed / length : undefined
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!by) return refuse('Type how long it really is, in metres: 12.4.')
    const metresPerUnit = def.metresPerUnit * by
    if (!(metresPerUnit >= 1e-6 && metresPerUnit <= 1e4)) return refuse("That can't be right for this plan. Check what you measured, and that it's in metres.")
    void save({ metresPerUnit })
  }
  return (
    <div className="plan-size">
      {length ? (
        <form className="grid-form" onSubmit={submit} aria-label="Set the plan's size">
          <label>
            {metres(length)} on the plan is really, in metres <input inputMode="decimal" value={real} onChange={(e) => setReal(e.target.value)} autoComplete="off" />
            <small>
              {by && Math.abs(by - 1) >= 0.005
                ? `The whole plan becomes ${by > 1 ? `${by >= 10 ? Math.round(by) : by.toFixed(2)} times bigger` : `${1 / by >= 10 ? Math.round(1 / by) : (1 / by).toFixed(2)} times smaller`}, with what's marked on it.`
                : 'From a tape or a laser on site, along the floor. The longer it is, the closer the rest will be.'}
            </small>
          </label>
          <button type="submit" disabled={busy} aria-busy={busy}>
            Set the plan's size
          </button>
        </form>
      ) : (
        <p className="hint">Wrong size? Press Measure and take something whose real length you know, along the floor. Then say what it is.</p>
      )}
      {def.kind === 'model' && (
        <div className="actions">
          <button type="button" className="link quiet" disabled={busy} onClick={() => void save({ zUp: !def.zUp })}>
            On its side? Stand it up
          </button>
        </div>
      )}
      <Refusal error={error} />
    </div>
  )
}
