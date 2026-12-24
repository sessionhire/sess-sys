import { reportShotPath } from '@sh/shared'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './Icon.tsx'

/** A report's screenshots (ADR 0319): small ones in a row, each opening whole over the page with those either side. */
const base = import.meta.env.VITE_API_BASE ?? ''

export function ReportShots({ report, shots, from }: { report: string; shots: readonly string[]; from: string }) {
  const [open, setOpen] = useState<number>()
  const src = (shot: string) => `${base}${reportShotPath(report, shot)}`
  if (!shots.length) return null
  return (
    <>
      <ul className="report-shots" aria-label={`Screenshots from ${from}`}>
        {shots.map((shot, i) => (
          <li key={shot}>
            <button type="button" onClick={() => setOpen(i)} aria-label={`Open screenshot ${i + 1} of ${shots.length}`}>
              <img src={src(shot)} alt="" loading="lazy" decoding="async" />
            </button>
          </li>
        ))}
      </ul>
      {open !== undefined && <Viewer srcs={shots.map(src)} at={open} from={from} onPick={setOpen} onClose={() => setOpen(undefined)} />}
    </>
  )
}

function Viewer({ srcs, at, from, onPick, onClose }: { srcs: readonly string[]; at: number; from: string; onPick: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [missing, setMissing] = useState<number>()
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  const step = (by: number) => {
    if (srcs[at + by]) onPick(at + by)
  }
  const key = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === 'ArrowLeft') step(-1)
    if (e.key === 'ArrowRight') step(1)
  }
  return (
    <dialog className="photo-viewer" ref={ref} aria-label={`Screenshot ${at + 1} of ${srcs.length} from ${from}`} onClose={onClose} onKeyDown={key}>
      <div className="photo-viewer-bar">
        <span>
          {at + 1} of {srcs.length}
        </span>
        {srcs.length > 1 && (
          <>
            <button type="button" onClick={() => step(-1)} disabled={at === 0} aria-label="The screenshot before">
              <Icon name="back" />
            </button>
            <button type="button" onClick={() => step(1)} disabled={at === srcs.length - 1} aria-label="The next screenshot">
              <Icon name="next" />
            </button>
          </>
        )}
        <button type="button" onClick={() => ref.current?.close()}>
          <Icon name="close" />
          Close
        </button>
      </div>
      <div className="photo-viewer-picture">
        {missing === at ? <p className="hint">This screenshot couldn’t be opened. It needs signal, or it may not be in the storage any more.</p> : <img key={at} src={srcs[at]} alt={`Screenshot ${at + 1} from ${from}`} onError={() => setMissing(at)} />}
      </div>
    </dialog>
  )
}
