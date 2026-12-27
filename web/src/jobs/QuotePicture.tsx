import { clientTurns, PICTURE_WORDS, pictureHeading, pictureStands, type ClientTurns, type JobView, type QuoteView, type View } from '@sh/shared'
import { useId, useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { Icon } from '../Icon.tsx'
import { dropQuotePicture, letClientTurn, useQuotePicture } from './quotePicture.ts'
import { plansOf } from './ScreenRoomSheet.tsx'

/** The picture of a quote's LED screens in the venue, as the client sees it (ADR 0326). */
export function QuotePictureFigure({ q }: { q: Pick<QuoteView, 'id' | 'picture'> }) {
  const { src, failed } = useQuotePicture(q)
  const p = q.picture
  if (!p) return null
  return (
    <figure className="quote-picture">
      {src ? <img src={src} width={p.width} height={p.height} alt={`${pictureHeading(p)}, drawn in 3D`} /> : <p className="hint">{failed ? 'The picture shows with signal. The client gets it all the same.' : 'Getting the picture…'}</p>}
      <figcaption>
        <b>{pictureHeading(p)}</b>
        <span className="hint">{PICTURE_WORDS}</span>
      </figcaption>
    </figure>
  )
}

const TURNS: [ClientTurns, string, string][] = [
  ['room', 'The room and the screens', 'They get the walls and the stage, or a whole 3D model if that’s what the venue has. Nothing marked on it, and nothing else in the job’s layout.'],
  ['screens', 'Just the screens', 'They get the screens and a person for size, with nothing of the venue.'],
  ['nothing', 'Nothing, only the picture', 'They get the picture and can’t turn it.'],
]

/**
 * What the client can turn in 3D on their link (ADR 0336). It can be changed on a version that has gone: it's who sees the
 * venue, not what was quoted. A picture from before this has nothing to turn, so on a draft it says to take it again.
 */
export function ClientTurnsField({ q, gone = false }: { q: Pick<QuoteView, 'id' | 'picture'>; gone?: boolean }) {
  const id = useId()
  const { run, error } = useAct()
  const [picked, setPicked] = useState<ClientTurns>()
  const p = q.picture
  if (!p) return null
  if (p.screens?.length !== p.places.length) return gone ? null : <p className="hint">Change the picture and put it on again to let the client turn it in 3D.</p>
  const now = picked ?? clientTurns(p)
  const pick = async (turns: ClientTurns) => {
    setPicked(turns)
    await run(() => letClientTurn(q.id, turns))
    setPicked(undefined)
  }
  return (
    <div className="quote-turns">
      <label htmlFor={id}>What the client can turn in 3D on their link</label>
      <select id={id} value={now} aria-describedby={`${id}-hint`} disabled={!!picked} onChange={(e) => void pick(e.target.value as ClientTurns)}>
        {TURNS.map(([key, words]) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </select>
      <p className="hint" id={`${id}-hint`}>
        {TURNS.find(([key]) => key === now)![2]}
        {now !== 'nothing' && ' They can also stand the screens in their own room with their phone’s camera.'}
      </p>
      <Refusal error={error} />
    </div>
  )
}

/**
 * The picture on a draft's Client side: as the client sees it, with what changes it; why it isn't shown, once its screens or the
 * venue have changed; or the way to put one on, where the venue has a plan to put it in.
 */
export function DraftPicture({ q, job, view, onOpen }: { q: QuoteView; job: JobView; view: View; onOpen: () => void }) {
  const { run, error } = useAct()
  const [busy, setBusy] = useState(false)
  const screens = q.lines.some((l) => l.screen)
  if (!q.picture) {
    if (!screens || !plansOf(view, job.venue?.id).length) return null
    return (
      <div className="quote-picture-ask">
        <p className="hint">Show the client their screen where it will stand, on the PDF and their link.</p>
        <button type="button" onClick={onOpen}>
          <Icon name="image" />
          Add a picture of it in the venue
        </button>
      </div>
    )
  }
  const stands = pictureStands(q, job.venue?.id)
  const remove = async () => {
    setBusy(true)
    await run(() => dropQuotePicture(q.id))
    setBusy(false)
  }
  return (
    <div className="quote-picture-ask">
      {stands ? (
        <>
          <QuotePictureFigure q={q} />
          <ClientTurnsField q={q} />
        </>
      ) : (
        <p className="warn-line">The picture of {pictureHeading(q.picture).replace(/^The/, 'the')} isn’t shown to the client: {q.picture.venueId === job.venue?.id ? 'the screens on the quote have changed' : 'the job isn’t there any more'}.</p>
      )}
      <div className="actions">
        {screens && (
          <button type="button" onClick={onOpen}>
            {stands ? 'Change the picture' : 'Take it again'}
          </button>
        )}
        <button type="button" className="link quiet" disabled={busy} onClick={() => void remove()}>
          Remove it
        </button>
      </div>
      <Refusal error={error} />
    </div>
  )
}
