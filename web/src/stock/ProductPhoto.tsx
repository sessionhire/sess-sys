import { mayChangeProductPhoto, PHOTOS_WAIT, PRODUCT_PHOTO_SIDE, PRODUCT_PHOTOS_MOST, productMorePhotoPath, type ModelView } from '@sh/shared'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { refusal, useDocumentStorage } from '../crew/Documents.tsx'
import { Icon } from '../Icon.tsx'
import { useMoreEdges } from '../more.tsx'
import { shrinkPhoto } from '../photo-file.ts'
import { productPhotoOf } from '../Picture.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { useLate } from '../useLate.ts'

/**
 * A product's photos on its page (ADRs 0083, 0233): a row across the top of
 * its Details, the cover first, marked, then the others in the order they
 * went up. Where there are more than the width holds, the row scrolls
 * sideways, with the fade on the edge that has more; it never scrolls up
 * and down, so a thumb moving down the page moves the page. Opening one
 * shows it whole, with the ones either side, and whoever changes stock can
 * make it the cover or take it off. The cover is the photo shown
 * everywhere else: the stock lists, kit lines, and its panel in a rack.
 *
 * Each is made small here before it's sent, keeping its shape, as the best
 * photo for a rack is often of its wide front panel. They go straight to
 * the server, so they need signal, as a person's photo does.
 */

const base = import.meta.env.VITE_API_BASE ?? ''

/** One of the product's photos as the row and the viewer show it: the cover, or one of the others by its id. */
interface Shown {
  key: string
  src: string
  /** The other photo's id; none for the cover. */
  id?: string
}

async function call(path: string, init: RequestInit) {
  let res: Response
  try {
    res = await fetch(`${base}${path}?${new URLSearchParams({ client: client.clientId })}`, { ...init, signal: AbortSignal.timeout(120_000) })
  } catch {
    throw new Error('Not changed: a photo needs signal. Try again when you have it.')
  }
  if (!res.ok) throw await refusal(res)
}

const modelPath = (m: ModelView) => `/api/models/${encodeURIComponent(m.id)}`

/** The product's photos in their order: the cover, then the others. */
export function photosOf(m: ModelView): Shown[] {
  const cover = productPhotoOf(m)
  return [
    ...(cover ? [{ key: 'cover', src: cover }] : []),
    ...(m.morePhotos ?? []).map((p) => ({ key: p.id, id: p.id, src: `${base}${productMorePhotoPath(m.id, p.id, p.at)}` })),
  ]
}

export function ProductPhoto({ m }: { m: ModelView }) {
  const access = useAccess()
  const storage = useDocumentStorage()
  const picker = useRef<HTMLInputElement>(null)
  const row = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState<{ done: number; of: number } | undefined>()
  const late = useLate(!!at)
  const [open, setOpen] = useState<string | undefined>()
  const { run, error } = useAct()
  const photos = photosOf(m)
  const may = mayChangeProductPhoto(access.role) && !(storage && !storage.files)
  const room = PRODUCT_PHOTOS_MOST - photos.length
  useMoreEdges(row, photos.length)

  const send = async (files: File[]) => {
    if (picker.current) picker.current.value = ''
    if (!files.length || at) return
    const picked = files.slice(0, Math.max(0, room))
    setAt({ done: 0, of: picked.length })
    await run(async () => {
      for (const [i, file] of picked.entries()) {
        setAt({ done: i, of: picked.length })
        await call(`${modelPath(m)}/photos`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: await shrinkPhoto(file, { side: PRODUCT_PHOTO_SIDE, square: false }),
        })
      }
      if (files.length > picked.length)
        throw new Error(
          `A product holds ${PRODUCT_PHOTOS_MOST} photos at most, so ${files.length - picked.length === 1 ? 'one wasn’t added' : `${files.length - picked.length} weren’t added`}.`,
        )
    })
    setAt(undefined)
  }
  if (!photos.length && !may) return storage && !storage.files && access.can('settings') ? <p className="hint">{PHOTOS_WAIT}</p> : null

  return (
    <div className="product-photo">
      <ul className="product-photos more-edges" ref={row} aria-label={`Photos of ${m.name}`}>
        {photos.map((p, i) => (
          <li key={p.key}>
            <button type="button" onClick={() => setOpen(p.key)} aria-label={`Open photo ${i + 1} of ${photos.length}${i === 0 ? ', the cover' : ''}`}>
              <img src={p.src} alt="" loading="lazy" decoding="async" />
            </button>
            {i === 0 && photos.length > 1 && (
              <span className="cover-tag" aria-hidden="true">
                <Icon name="favourite" />
                Cover
              </span>
            )}
          </li>
        ))}
        {may && room > 0 && (
          <li className="add-tile">
            {/* The tile is the file field's label, so it opens the phone's camera or photos as any file field does. */}
            <label className="button" aria-busy={!!at || undefined} aria-disabled={!!at || undefined}>
              <Icon name="camera" />
              {at && late ? `Sending ${Math.min(at.done + 1, at.of)} of ${at.of}…` : 'Add photos'}
              <input
                ref={picker}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                disabled={!!at}
                onChange={(e) => void send([...(e.target.files ?? [])])}
              />
            </label>
          </li>
        )}
      </ul>
      {!photos.length && may && (
        <p className="hint">
          {m.rackMount
            ? 'A photo of its front panel, square on, shows on it in the rack designer. Add more from other sides.'
            : 'Photos of it, so crew know it when they see it. The first is its cover.'}
        </p>
      )}
      {photos.length > 1 && may && <p className="hint">The cover shows wherever {m.name} is listed. Open another photo to make it the cover.</p>}
      <Refusal error={error} />
      {open && <ProductPhotoViewer m={m} photos={photos} openKey={open} onPick={setOpen} onClose={() => setOpen(undefined)} may={may} />}
    </div>
  )
}

/**
 * One of a product's photos whole, over the page, with the ones either side (the arrow keys too), and for whoever changes stock, Make it
 * the cover and Take photo off. Escape, or Close, puts it away.
 */
function ProductPhotoViewer({
  m,
  photos,
  openKey,
  onPick,
  onClose,
  may,
}: {
  m: ModelView
  photos: Shown[]
  openKey: string
  onPick: (key: string) => void
  onClose: () => void
  may: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const { run, error } = useAct()
  // Made the cover, it's at the front under a new key: follow it there.
  const [follow, setFollow] = useState(false)
  const was = useRef(0)
  const i = photos.findIndex((x) => x.key === openKey)
  if (i >= 0) was.current = i
  // Gone from where it was, here or on another device: the cover it was made, else the one now in its place, else the one before. The
  // dialog stays drawn meanwhile, as drawing it afresh would leave it shut.
  const p = photos[i] ?? (follow ? photos[0] : photos[Math.min(was.current, photos.length - 1)])
  const at = p ? photos.indexOf(p) : -1

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  useEffect(() => setRemoving(false), [openKey])
  useEffect(() => {
    if (i >= 0) return
    setFollow(false)
    if (p) onPick(p.key)
    else ref.current?.close()
  }, [i, p, onPick])

  const step = (by: number) => {
    const next = photos[at + by]
    if (next) onPick(next.key)
  }
  const key = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === 'ArrowLeft') step(-1)
    if (e.key === 'ArrowRight') step(1)
  }
  const cover = async () => {
    if (busy || !p?.id) return
    setBusy(true)
    setFollow(true)
    const ok = await run(() => call(`${modelPath(m)}/photos/${encodeURIComponent(p.id!)}/cover`, { method: 'POST' }))
    if (!ok) setFollow(false)
    setBusy(false)
  }
  const isCover = !p?.id

  return (
    <dialog
      className="photo-viewer"
      ref={ref}
      aria-label={`Photo ${at + 1} of ${photos.length} of ${m.name}${isCover ? ', the cover' : ''}`}
      onClose={onClose}
      onKeyDown={key}
    >
      <div className="photo-viewer-bar">
        <span>
          {at + 1} of {photos.length}
          {isCover && photos.length > 1 ? ' · Cover' : ''}
        </span>
        <button type="button" onClick={() => step(-1)} disabled={at <= 0} aria-label="The photo before">
          <Icon name="back" />
        </button>
        <button type="button" onClick={() => step(1)} disabled={at >= photos.length - 1} aria-label="The next photo">
          <Icon name="next" />
        </button>
        <button type="button" onClick={() => ref.current?.close()}>
          <Icon name="close" />
          Close
        </button>
      </div>
      {p && (
        <div className="photo-viewer-picture">
          <img key={p.key} src={p.src} alt={`${m.name}, photo ${at + 1}`} />
        </div>
      )}
      {may && p && (
        <div className="photo-viewer-about">
          {isCover && photos.length > 1 && <p className="hint">This is the cover: it shows wherever {m.name} is listed.</p>}
          {removing ? (
            <Confirm
              question={
                isCover
                  ? photos.length > 1
                    ? `Take the cover photo of ${m.name} off? It's deleted, and the next photo becomes the cover.`
                    : `Take the photo of ${m.name} off? It's deleted, and its icon comes back.`
                  : `Take this photo of ${m.name} off? It's deleted from the app for everyone.`
              }
              yes="Take it off"
              loss
              onYes={() => {
                setRemoving(false)
                void run(() => call(isCover ? `${modelPath(m)}/photo` : `${modelPath(m)}/photos/${encodeURIComponent(p.id!)}`, { method: 'DELETE' }))
              }}
              onNo={() => setRemoving(false)}
            />
          ) : (
            <div className="actions">
              {!isCover && (
                <button type="button" className="primary" aria-busy={busy || undefined} onClick={() => void cover()}>
                  <Icon name="favourite" />
                  {late ? 'Making it the cover…' : 'Make it the cover'}
                </button>
              )}
              <button type="button" className="link danger" onClick={() => setRemoving(true)} disabled={busy}>
                Take photo off
              </button>
            </div>
          )}
          <Refusal error={error} />
        </div>
      )}
    </dialog>
  )
}
