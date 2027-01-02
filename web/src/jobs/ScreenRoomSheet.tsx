import { clientTurns, PLAN_3D, screensMark, venueLabel, type AttachmentView, type ClientTurns, type JobView, type QuoteView, type ScreenAt, type View } from '@sh/shared'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { planBytes } from './plans.ts'
import { Icon } from '../Icon.tsx'
import { lazyPart } from '../lazyPart.tsx'
import type { LineDraft } from './lineDraft.ts'
import { sendQuotePicture, TURNS_SAID } from './quotePicture.ts'
import type { RoomScreen } from './ScreenInRoom.tsx'
import { useVeil } from '../veil.ts'
import { thisDevice } from '../thisDevice.ts'

/**
 * A quote's LED screens in the venue's 3D plan (ADR 0326), in the design system's sheet over the quote, as the screen builder
 * is (ScreenSheet.tsx). It gets the plan from the venue's documents, says what to do where there's none, and puts the picture
 * on the draft. The 3D part comes down the first time it's opened.
 */

const ScreenInRoom = lazyPart(() => import('./ScreenInRoom.tsx'))

/** Where each quote's screens were left, for as long as the app is open: by quote, and which screens they were. */
const left = new Map<string, ScreenAt[]>()

/** A quote's screens as they stand in the room, one for each there are, and which line each is from. */
export function screensOf(lines: readonly LineDraft[], view: View): (RoomScreen & { line: string })[] {
  return lines.flatMap((l) => {
    const panel = l.screen && view.warehouse.models.find((m) => m.id === l.screen!.panel)?.panel
    if (!l.screen || !panel) return []
    const { cols, rows, stands } = l.screen
    const one = { line: l.id, size: { w: (cols * panel.widthMm) / 1000, h: (rows * panel.heightMm) / 1000 }, stands, cols, rows }
    return Array.from({ length: Math.max(1, Math.round(Number(l.qty)) || 1) }, () => one)
  })
}

/** The venue's 3D plans. */
export const plansOf = (view: View, venueId: string | undefined): AttachmentView[] => (venueId ? view.attachments.of('venue', venueId).filter((d) => d.kind === PLAN_3D && d.file) : [])

/** The quote's screens as the server will mark them: a draft's numbers are typed. */
export const markOf = (lines: readonly LineDraft[]) => screensMark(lines.map((l) => ({ qty: Number(l.qty), ...(l.screen ? { screen: l.screen } : {}) })))

export function ScreenRoomSheet({ q, job, view, lines, line, onClose }: { q: QuoteView; job: JobView; view: View; lines: readonly LineDraft[]; line: string | undefined; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  // Leaving the quote's page takes the sheet with it.
  useEffect(() => {
    const away = () => ref.current?.close()
    addEventListener('hashchange', away)
    return () => removeEventListener('hashchange', away)
  }, [])
  const shut = () => ref.current?.close()
  // A press on the veil closes it, as the screen builder's sheet beside it does (veil.ts): where the screens were put is
  // kept for the next time it's opened, so nothing is lost by it.
  const veil = useVeil(ref)

  const venue = job.venue
  const plans = plansOf(view, venue?.id)
  const mark = markOf(lines)
  // As it was when the sheet opened: another device's change to the quote doesn't take the drawing down.
  const screens = useMemo(() => screensOf(lines, view), [mark])
  const [planId, setPlanId] = useState(() => (plans.some((p) => p.id === q.picture?.plan) ? q.picture!.plan : plans[0]?.id))
  const plan = plans.find((p) => p.id === planId) ?? plans[0]
  const [got, setGot] = useState<{ id: string; file: ArrayBuffer }>()
  const { run, error } = useAct()
  const get = () =>
    void run(async () => {
      if (plan) setGot({ id: plan.id, file: await planBytes(plan) })
    })
  useEffect(get, [plan?.id])
  const key = `${q.id} ${plan?.id} ${mark}`
  const places = left.get(key) ?? (q.picture && q.picture.plan === plan?.id && q.picture.mark === mark ? q.picture.places : undefined)

  // A drawing shows walls and a stage and no more, so the client gets the room; a model or a scan can show anything, so that's for the office to say (ADR 0336).
  const turnsFor = (kind: 'plan' | 'model'): ClientTurns => (q.picture?.screens && q.picture.plan === plan?.id ? clientTurns(q.picture) : kind === 'plan' ? 'room' : 'screens')

  const body = () => {
    if (!venue || !plan)
      return (
        <div className="in-room-none">
          <p>
            <b>{venue ? `${venueLabel(venue)} has no 3D plan yet.` : 'This job has no venue yet.'}</b>
          </p>
          <p className="hint">
            {venue
              ? 'Add a floor plan as a DWG or DXF, or a 3D model as a GLB, to the venue’s documents. Then the screen can be placed in it, checked against the walls and the stage, and shown to the client.'
              : 'Pick one on the job’s page. Then its LED screen can be placed in the venue’s 3D plan.'}
          </p>
          <div className="actions">
            <a className="button primary" href={venue ? `#jobs/venues/${encodeURIComponent(venue.id)}/documents` : `#jobs/${encodeURIComponent(job.id)}`}>
              {venue ? 'Go to the venue’s documents' : 'Go to the job'}
            </a>
          </div>
        </div>
      )
    if (!screens.length) return <p className="hint">This screen’s panel has no size on its product, so it can’t be drawn. Open the screen’s line to give it.</p>
    if (error)
      return (
        <>
          <Refusal error={error} />
          <div className="actions">
            <button type="button" onClick={get}>
              Try again
            </button>
          </div>
        </>
      )
    if (got?.id !== plan.id) return <p className="hint">Getting the venue’s plan…</p>
    return (
      <ScreenInRoom
        key={key}
        plan={got.file}
        venue={venue.name}
        words={job.name}
        screens={screens}
        first={Math.max(0, screens.findIndex((s) => s.line === line))}
        places={places}
        onPlaces={(ps) => left.set(key, ps)}
        turnsSaid={(kind) => TURNS_SAID[turnsFor(kind)]}
        onPicture={async (jpeg, ps, kind) => {
          const drawn = screens.map((s) => ({ ...s.size, cols: s.cols, rows: s.rows, hung: s.stands === 'hung' }))
          await sendQuotePicture(q.id, { plan: plan.id, mark, places: ps, screens: drawn, turns: turnsFor(kind) }, jpeg)
          shut()
          void import('../notices.ts').then(({ showToast }) => showToast({ id: `picture-${q.id}-${Date.now()}`, title: 'The picture is on the quote', body: 'The client sees it under the totals: look at the Client side.' }))
        }}
        again={!!q.picture}
        waiting={<p className="hint">Drawing it in 3D…</p>}
        missing={<p className="hint">The 3D drawing comes with signal: it hasn’t been opened on {thisDevice()} before.</p>}
      />
    )
  }
  return (
    <dialog className="product-sheet screen-sheet" ref={ref} aria-labelledby={id} onClose={onClose} {...veil}>
      <div className="product-sheet-bar screen-sheet-bar">
        <h2 id={id}>{screens.length > 1 ? 'The LED screens' : 'The LED screen'} in the venue</h2>
        <button type="button" onClick={shut}>
          <Icon name="close" />
          Close
        </button>
      </div>
      <div className="screen-sheet-body in-room-body">
        {plans.length > 1 && (
          <label className="screen-field in-room-plan">
            Plan
            <select value={plan?.id} onChange={(e) => setPlanId(e.target.value)}>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {body()}
      </div>
    </dialog>
  )
}
