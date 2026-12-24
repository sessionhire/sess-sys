import { FILE_TYPES } from '@sh/shared'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Refusal, useAct } from './act.tsx'
import { keepFile } from './files.ts'
import { Icon } from './Icon.tsx'
import { lazyPart } from './lazyPart.tsx'
import { useLate } from './useLate.ts'

/**
 * A document whole, over the page (ADR 0321): a person's, a venue's, a client's, a job's or an item's. Its photo, or every page
 * of its PDF one under the other, with what it's checked against (whose it is, when it runs out) above it. The app draws a PDF itself, as Android's web view can't
 * show one and an iPhone's shows only the first page. Fetched as it's opened and let go as it's closed: nothing of it is kept
 * on the device unless they press Save. Two fingers zoom, or the two buttons. Escape, or Close, puts it away.
 */

const PdfPages = lazyPart(() => import('./PdfPages.tsx'))

const WIDEST = 4
const STEP = 1.5
const NOT_SHOWN = "It can't be shown here. Save it, then open it with another app."

export function DocumentViewer({
  of,
  title,
  about,
  load,
  onClose,
}: {
  /** Whose it is: a person, a venue, a client, a job or an item. */
  of: string
  title: string
  /** What is said of it after whose it is: its day, its file. */
  about: readonly (string | null | undefined | false)[]
  load: () => Promise<File>
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const [file, setFile] = useState<File>()
  const [missing, setMissing] = useState('')
  const [zoom, setZoom] = useZoom(pages)
  const late = useLate(!file && !missing)
  const { run, error } = useAct()
  // The one that was opened: news arriving while it's read never fetches it again.
  const loading = useRef(load)

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  useEffect(() => {
    let live = true
    loading.current().then(
      (f) => live && setFile(f),
      (err: unknown) => live && setMissing(err instanceof Error ? err.message : NOT_SHOWN)
    )
    return () => {
      live = false
    }
  }, [])
  // The phone's own back goes to another screen: the document goes with the one it was over.
  useEffect(() => {
    const away = () => ref.current?.close()
    addEventListener('hashchange', away)
    return () => removeEventListener('hashchange', away)
  }, [])

  return (
    <dialog className="photo-viewer document-viewer" ref={ref} aria-label={`${of}: ${title}`} onClose={onClose}>
      <div className="photo-viewer-bar">
        <span>
          <b>{title}</b>
        </span>
        <button type="button" onClick={() => setZoom(zoom / STEP)} disabled={!file || zoom <= 1} aria-label="Smaller">
          <Icon name="zoom-out" />
        </button>
        <button type="button" onClick={() => setZoom(zoom * STEP)} disabled={!file || zoom >= WIDEST} aria-label="Bigger">
          <Icon name="zoom-in" />
        </button>
        <button type="button" onClick={() => ref.current?.close()} autoFocus>
          <Icon name="close" />
          Close
        </button>
      </div>
      <div className="document-viewer-about">
        <p>{[of, ...about].filter(Boolean).join(' · ')}</p>
        <button type="button" disabled={!file} onClick={() => file && void run(() => keepFile(file))}>
          Save
        </button>
      </div>
      <Refusal error={error} />
      <div className="document-viewer-pages" ref={pages} tabIndex={0} role="group" aria-label={title} style={{ '--zoom': zoom } as CSSProperties}>
        {missing ? (
          <Refusal error={missing} />
        ) : !file ? (
          late && <p className="hint">Opening…</p>
        ) : file.type === FILE_TYPES.pdf.mime ? (
          <PdfPages
            file={file}
            zoom={zoom}
            notShown={NOT_SHOWN}
            waiting={<p className="hint">Opening…</p>}
            missing={<p className="hint">Showing a PDF needs signal the first time. It shows here once the signal is back.</p>}
          />
        ) : (
          <Photo file={file} alt={`${of}'s ${title}`} />
        )}
      </div>
    </dialog>
  )
}

/** A photo, whole on the screen at first. An iPhone's HEIC shows on an iPhone or a Mac; elsewhere it's said, with Save above. */
function Photo({ file, alt }: { file: File; alt: string }) {
  const [src, setSrc] = useState('')
  const [shape, setShape] = useState<number>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  if (failed) return <Refusal error={file.type === FILE_TYPES.heic.mime ? "This is an iPhone's kind of photo (HEIC), which this device's browser can't show. Save it, then open it with another app." : NOT_SHOWN} />
  if (!src) return null
  return (
    <img
      className="document-photo"
      src={src}
      alt={alt}
      style={{ '--shape': shape ?? 1, visibility: shape ? undefined : 'hidden' } as CSSProperties}
      onLoad={(e) => setShape(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1)}
      onError={() => setFailed(true)}
    />
  )
}

/**
 * How big the pages are drawn: 1 fits the screen, up to four times that. The point in the middle of the screen, or between
 * two fingers, stays where it is. The fingers are followed here as the phone apps have no pinch of their own.
 */
function useZoom(pages: { current: HTMLDivElement | null }): [number, (to: number) => void] {
  const [zoom, set] = useState(1)
  const now = useRef(1)
  const to = useRef((next: number, x?: number, y?: number) => {
    const box = pages.current
    // Back to exactly fitting, not a hair over it, after steps in and out.
    const z = next < 1.05 ? 1 : Math.min(WIDEST, next)
    if (!box || z === now.current) return
    const by = z / now.current
    const atX = x ?? box.clientWidth / 2
    const atY = y ?? box.clientHeight / 2
    const left = (box.scrollLeft + atX) * by - atX
    const top = (box.scrollTop + atY) * by - atY
    now.current = z
    set(z)
    requestAnimationFrame(() => box.scrollTo({ left, top, behavior: 'instant' }))
  })
  useEffect(() => {
    const box = pages.current
    if (!box) return
    let from: { apart: number; zoom: number } | undefined
    const two = (e: TouchEvent) => {
      const [a, b] = [e.touches[0]!, e.touches[1]!]
      const r = box.getBoundingClientRect()
      return { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top }
    }
    const start = (e: TouchEvent) => {
      from = e.touches.length === 2 ? { apart: two(e).apart || 1, zoom: now.current } : undefined
    }
    const move = (e: TouchEvent) => {
      if (!from || e.touches.length !== 2) return
      e.preventDefault()
      const { apart, x, y } = two(e)
      to.current((from.zoom * apart) / from.apart, x, y)
    }
    box.addEventListener('touchstart', start, { passive: true })
    box.addEventListener('touchend', start, { passive: true })
    box.addEventListener('touchmove', move, { passive: false })
    return () => {
      box.removeEventListener('touchstart', start)
      box.removeEventListener('touchend', start)
      box.removeEventListener('touchmove', move)
    }
  }, [pages])
  return [zoom, (z) => to.current(z)]
}
