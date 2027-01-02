import {
  addArgsOf,
  alikeProducts,
  blankDraft,
  CATEGORY_IDEAS,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  draftOf,
  fillOf,
  fillWords,
  MOST_PRODUCT_PHOTOS,
  MOST_READ_PHOTOS,
  newId,
  productNameKey,
  PRODUCT_PHOTO_SIDE,
  READ_PHOTO_SIDE,
  type Department,
  type ModelView,
  type ProductDraft,
  type ProductRead,
  type ProductReading,
  type ProductReadStatus,
  type PhotoBox,
  type PhotoItem,
  type View,
  numberTyped,
} from '@sh/shared'
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { act, Refusal, useAct } from '../act.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { getJson, postJson, useAsked } from '../jobs/rms.ts'
import { shrinkPhoto } from '../photo-file.ts'
import { productPhotoOf, Thumb } from '../Picture.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { useWebcam, Webcam } from './Webcam.tsx'
import { StockViews } from '../Views.tsx'
import { TrackingChoice } from './common.tsx'
import { departmentIcon } from './kitIcon.ts'
import { glideTo } from '../glide.ts'
import { thisDevice } from '../thisDevice.ts'

/**
 * Stock › Add products (ADR 0203): many new products, quickly, by anyone.
 * Each item is photographed (and its maker's label, when it has one) and
 * joins a line of items; Claude reads each one and looks it up on the web
 * while the next is photographed, and the first one read opens for a person
 * to check: what it is, whether it's on the list already, and what Claude
 * found. Adding it gives it the photo too. Nothing is counted here: that's
 * the stocktake's, with the labels (ADRs 0175-0178).
 *
 * A photo with several things in it (a shelf, a case opened up) comes back
 * as each kind of item in it (ADR 0219), each with its own part of the photo,
 * listed together: each is to be added, is one already on the list, or is
 * left out, chosen on its row, and one button does them all. Kit already on
 * the list is only confirmed, with how many were seen; it's counted at the
 * stocktake, as everything is.
 *
 * The line lives on this device while the app is open, so stepping to a
 * product's page and back keeps it; the photos never wait anywhere else.
 */

/** Long enough for Claude to read the photos and make a few searches. */
const READ_WAITS_MS = 150_000

type Status = 'reading' | 'ready' | 'failed' | 'by-hand'

interface Photo {
  /** What's shown on the device. */
  url: string
  /** Sent to be read: made small, as base64. */
  data: string
  /** The product's own photo, smaller again, for the first of an item's photos. */
  own: Blob
}

interface Item {
  key: string
  photos: Photo[]
  typed: string
  status: Status
  reading?: ProductReading
  cents?: number
  error?: string
  draft: ProductDraft
  /** The draft as it was last filled in (from what was typed, or by Claude), so what the person changed since is told apart. */
  base: ProductDraft
  /** Products already on the list it might be. */
  alike: string[]
  /** Found in a photo with other things (ADR 0219): that photo's key, how many of it show, and what's to be done with it. */
  group?: string
  seen?: number
  choice?: Choice
  /** Why it wasn't added with the others. */
  problem?: string
}

/** What's to be done with an item found among others: add it, it's this product already on the list, or leave it out. */
type Choice = { to: 'add' } | { to: 'skip' } | { to: 'same'; id: string }

interface Added {
  key: string
  id: string
  name: string
  /** Its photos that couldn't be sent with it (ADR 0233), to try again. */
  photoLeft?: Blob[]
  photoProblem?: string
  /** It was on the list already, and this is the one. */
  already?: boolean
  /** How many of it a photo showed. */
  seen?: number
  /** What the photo filled in on it, being on the list already (ADR 0219), in words. */
  filled?: string[]
}

// --- The line of items, kept while the app is open ---------------------------------

let line: { items: Item[]; added: Added[]; open: string | null; whole: Record<string, string> } = { items: [], added: [], open: null, whole: {} }
const listeners = new Set<() => void>()
const change = (next: Partial<typeof line>) => {
  line = { ...line, ...next }
  for (const l of listeners) l()
}
const update = (key: string, patch: Partial<Item>) => change({ items: line.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) })
const useLine = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => line
  )

const base64Of = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader()
    r.onload = () => done(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => fail(new Error(`That photo couldn’t be read on ${thisDevice()}. Take it again.`))
    r.readAsDataURL(blob)
  })

async function photoOf(file: File): Promise<Photo> {
  const read = await shrinkPhoto(file, { side: READ_PHOTO_SIDE, square: false })
  const own = await shrinkPhoto(file, { side: PRODUCT_PHOTO_SIDE, square: false })
  return { url: URL.createObjectURL(read), data: await base64Of(read), own }
}

/** The part of a photo something is in, with a little room round it, as a photo of its own; undefined when it can't be cut. */
async function cropOf(photo: Photo, box: PhotoBox): Promise<Photo | undefined> {
  const img = new Image()
  img.src = photo.url
  await img.decode()
  const [w, h] = [img.naturalWidth, img.naturalHeight]
  const room = 0.03
  const x = Math.max(0, box.left - room) * w
  const y = Math.max(0, box.top - room) * h
  const cw = Math.min(1, box.right + room) * w - x
  const ch = Math.min(1, box.bottom + room) * h - y
  if (cw < 32 || ch < 32) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(cw)
  canvas.height = Math.round(ch)
  const g = canvas.getContext('2d')
  if (!g) return undefined
  g.drawImage(img, x, y, cw, ch, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  if (!blob) return undefined
  return { url: URL.createObjectURL(blob), data: await base64Of(blob), own: blob }
}

/**
 * A photo read as several things (ADR 0219): the item becomes one item for each, in its place in the line, each with its part of
 * the photo, ready to check. One Claude said is already on the list is set as that one; one it couldn't tell is left out.
 */
async function split(item: Item, found: PhotoItem[], cents: number, view: View) {
  const parts = await Promise.all(
    found.map(async (r, n): Promise<Item> => {
      const crop = r.box && item.photos[0] ? await cropOf(item.photos[0], r.box).catch(() => undefined) : undefined
      const draft = draftOf(r, view.warehouse.categories)
      const alike = alikeProducts(view.warehouse.models, { name: r.name, maker: r.maker, model: r.model, sameAs: r.sameAs, lengthM: r.lengthM }).map((m) => m.id)
      const named = r.sameAs.trim().toLowerCase()
      const same = named ? view.warehouse.models.find((m) => alike.includes(m.id) && m.name.trim().toLowerCase() === named) : undefined
      const choice: Choice = same ? { to: 'same', id: same.id } : r.known && draft.name ? { to: 'add' } : { to: 'skip' }
      return {
        key: `${item.key}-${n}`,
        photos: crop ? [crop] : [],
        typed: '',
        status: 'ready',
        reading: r,
        // What it cost is said once, on the first.
        cents: n === 0 ? cents : 0,
        draft,
        base: draft,
        alike,
        group: item.key,
        seen: r.seen,
        choice,
      }
    })
  )
  const at = line.items.findIndex((i) => i.key === item.key)
  if (at < 0) return
  const items = [...line.items.slice(0, at), ...parts, ...line.items.slice(at + 1)]
  change({ items, whole: { ...line.whole, [item.key]: item.photos[0]?.url ?? '' }, open: line.open === item.key ? null : line.open })
}

/**
 * For a product already on the list (ADR 0219): what this item's form would fill in that it has nothing for, and its photo when it
 * has none, with the words for both. Nothing it already has is changed.
 */
function fillFor(m: ModelView, item: Item) {
  const made = addArgsOf(item.draft, m.id)
  const fill = made.reason === undefined ? fillOf(m, made.args) : {}
  const photos = productPhotoOf(m) ? [] : item.photos.map((p) => p.own)
  return { fill, photos, words: [...fillWords(fill), ...(photos.length ? [photos.length === 1 ? 'a photo' : `${photos.length} photos`] : [])] }
}

/** It's this one on the list: fills in what it was missing, puts its photo up when it had none, and says what's done. */
async function confirmSame(m: ModelView, item: Item): Promise<Added> {
  const { fill, photos, words } = fillFor(m, item)
  if (Object.keys(fill).length) await act(() => client.mutate('model.fill', { id: m.id, ...fill }))
  const added: Added = { key: item.key, id: m.id, name: m.name, already: true, seen: item.seen, filled: words }
  if (photos.length) void sendPhotos(added, photos)
  return added
}

/** Sends an item to be read, and fills in its form from what comes back, keeping anything typed into it meanwhile. */
async function read(key: string, view: View) {
  const item = line.items.find((i) => i.key === key)
  if (!item) return
  update(key, { status: 'reading', error: undefined })
  const l = await postJson<ProductRead>('/api/products/read', { photos: item.photos.map((p) => ({ type: 'image/jpeg', data: p.data })), typed: item.typed }, READ_WAITS_MS)
  const now = line.items.find((i) => i.key === key)
  if (!now) return
  if (l.state !== 'ready') {
    update(key, { status: 'failed', error: l.state === 'gone' ? l.error : 'Claude didn’t answer in time, or there’s no signal. Try again, or fill it in yourself.' })
    return
  }
  // Several things in one photo, read as each (ADR 0219); an item already split, or read before and looked at again, stays one.
  if (!now.group && !now.reading && l.data.items?.length > 1) return void split(now, l.data.items, l.data.cents, view)
  const r = l.data.reading
  const filled = draftOf(r, view.warehouse.categories)
  // What someone changed in the form while it was being read stays as they changed it.
  const base = now.base as unknown as Record<string, unknown>
  const typed = Object.fromEntries(Object.entries(now.draft).filter(([k, v]) => v !== base[k]))
  const alike = alikeProducts(view.warehouse.models, { name: r.name, maker: r.maker, model: r.model, sameAs: r.sameAs, lengthM: r.lengthM }).map((m) => m.id)
  update(key, { status: 'ready', reading: r, cents: l.data.cents, draft: { ...filled, ...typed }, base: filled, alike })
  if (!line.open) change({ open: key })
}

export function AddProductsScreen({ view }: { view: View }) {
  const access = useAccess()
  const { items, added, open } = useLine()
  const status = useAsked(true, 'product-read', () => getJson<ProductReadStatus>('/api/products/read'))
  const reads = status.state === 'ready' && status.data.ok
  const why = status.state === 'ready' ? status.data.why : status.state === 'gone' ? status.error : status.state === 'offline' ? 'Reading photos needs signal.' : undefined
  const [department, setDepartment] = useState<Department>('audio')
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  // On a laptop or desktop, its webcam: the photos of one item taken so far, sent together by Look this item up.
  const webcam = useWebcam()
  const [camOn, setCamOn] = useState(false)
  const [shots, setShots] = useState<{ file: File; url: string }[]>([])
  const dropShots = () => {
    shots.forEach((s) => URL.revokeObjectURL(s.url))
    setShots([])
  }
  const shotsNow = useRef(shots)
  shotsNow.current = shots
  useEffect(() => () => shotsNow.current.forEach((s) => URL.revokeObjectURL(s.url)), [])

  const start = async (files: File[], what = '') => {
    setProblem('')
    let photos: Photo[] = []
    try {
      photos = await Promise.all(files.slice(0, MOST_PRODUCT_PHOTOS).map(photoOf))
    } catch (err) {
      setProblem(err instanceof Error ? err.message : `That photo couldn’t be read on ${thisDevice()}. Take it again.`)
      return
    }
    const key = newId()
    const item: Item = { key, photos, typed: what, status: reads ? 'reading' : 'by-hand', draft: { ...blankDraft(department), name: what }, base: { ...blankDraft(department), name: what }, alike: [] }
    change({ items: [...line.items, item], open: reads ? line.open : (line.open ?? key) })
    if (reads) void read(key, view)
  }

  const waiting = items.filter((i) => i.status === 'reading').length
  const toCheck = view.warehouse.models.filter((m) => m.toCheck && !m.mistake)

  return (
    <div className="app warehouse add-products">
      <Top view={view} title="Stock" views={<StockViews view={view} current="add" />} heading="Add products" />

      <section className="card">
        <Heading icon="camera">Photograph an item</Heading>
        <p>
          A photo of an item, and of its maker's label if it has one; or of a shelf or an open case, and each thing in it is listed. {reads ? 'Claude reads it and looks it up while you photograph the next.' : ''} Nothing
          is counted here: that's done with the labels, at the stocktake.
        </p>
        {!reads && why && <p className="hint">Photos can't be read just now: {why} You can still add products here, and fill them in yourself.</p>}
        {webcam && camOn ? (
          <>
            <Webcam
              onTake={(file) => setShots((now) => [...now, { file, url: URL.createObjectURL(file) }])}
              onClose={() => {
                setCamOn(false)
                if (shots.length) {
                  void start(shots.map((s) => s.file))
                  dropShots()
                }
              }}
              canTake={shots.length < MOST_PRODUCT_PHOTOS}
              takeIsMain={!shots.length}
              status={
                shots.length === 0
                  ? "Hold the item up to the camera and take a photo, then one of its maker's label if it has one."
                  : shots.length < MOST_PRODUCT_PHOTOS
                    ? `${shots.length === 1 ? 'One photo' : 'Two photos'} of this item. Take its label too, or ${reads ? 'look it up' : 'fill it in'}.`
                    : `Three photos is the most for one item: ${reads ? 'look it up' : 'fill it in'}.`
              }
            >
              <button
                type="button"
                className={shots.length ? 'primary' : undefined}
                disabled={!shots.length}
                onClick={() => {
                  void start(shots.map((s) => s.file))
                  dropShots()
                }}
              >
                {reads ? 'Look this item up' : 'Fill this item in'}
              </button>
            </Webcam>
            {shots.length > 0 && (
              <ul className="add-shots" aria-label="Photos of this item">
                {shots.map((s, n) => (
                  <li key={s.url}>
                    <img src={s.url} alt={n === 0 ? 'The item' : 'Another photo of it'} />
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Take out photo ${n + 1}`}
                      onClick={() => {
                        URL.revokeObjectURL(s.url)
                        setShots(shots.filter((x) => x !== s))
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="add-photo">
            {webcam && (
              <button type="button" className="primary" onClick={() => setCamOn(true)}>
                <Icon name="camera" />
                Use the webcam
              </button>
            )}
            {/* The button is the file field's label, so on a phone it opens the camera as any file field does; on a laptop, the files. */}
            <label className={webcam ? 'button' : 'button primary'}>
              <Icon name={webcam ? 'upload' : 'camera'} />
              {webcam ? 'Upload photos' : 'Photograph an item'}
              <input
                ref={picker}
                type="file"
                accept="image/*"
                capture={webcam ? undefined : 'environment'}
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])]
                  e.target.value = ''
                  if (files.length) void start(files)
                }}
              />
            </label>
          </div>
        )}
        <form
          className="grid-form typed-item"
          onSubmit={(e) => {
            e.preventDefault()
            const what = typed.trim()
            if (what.length < 2) return setProblem('Type what it is: its maker and model, or what it says on it.')
            setTyped('')
            void start([], what)
          }}
        >
          <label className="wide">
            Or type what it is <span className="optional">(no photo to hand)</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. Shure SM58, or what's printed on it" maxLength={300} />
          </label>
          <label>
            Department, to start with
            <select value={department} onChange={(e) => setDepartment(e.target.value as Department)}>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {DEPARTMENT_LABELS[d]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="wide">
            {reads ? 'Look it up' : 'Fill it in'}
          </button>
        </form>
        <Refusal error={problem} />
      </section>

      {items.length > 0 && (
        <section className="card">
          <h2>
            To check ({items.length})
          </h2>
          {waiting > 0 && <p className="hint">{waiting === 1 ? 'Claude is reading one.' : `Claude is reading ${waiting}.`} Carry on photographing: each opens here once it's read.</p>}
          <ul className="add-line">
            {items.map((i, n) =>
              i.group ? (
                items.findIndex((x) => x.group === i.group) === n && (
                  <li key={i.group}>
                    <FoundTogether view={view} group={i.group} items={items.filter((x) => x.group === i.group)} open={open} />
                  </li>
                )
              ) : (
              <li key={i.key}>
                {open === i.key ? (
                  <CheckItem view={view} item={i} />
                ) : (
                  <button type="button" className="add-row" onClick={() => change({ open: i.key })} aria-expanded={false}>
                    <Thumb icon={departmentIcon(i.draft.department)} src={i.photos[0]?.url} />
                    <span>
                      <b>{i.draft.name || i.typed || 'An item'}</b>
                      <small>{i.status === 'reading' ? (i.reading ? 'Looking again with the new photos…' : 'Being read…') : i.status === 'failed' ? 'Couldn’t be read: open it to try again' : 'Ready to check'}</small>
                    </span>
                  </button>
                )}
              </li>
              )
            )}
          </ul>
        </section>
      )}

      {added.length > 0 && <AddedList view={view} added={added} />}

      {access.can('stock') && toCheck.length > 0 && <ToCheck models={toCheck} />}
    </div>
  )
}

/** One item, opened to check: its photos, what Claude made of it, what it might already be, and the form. */
function CheckItem({ view, item }: { view: View; item: Item }) {
  const w = view.warehouse
  const f = item.draft
  const set = (patch: Partial<ProductDraft>) => {
    update(item.key, { draft: { ...f, ...patch } })
    if (patch.name !== undefined || patch.length !== undefined) setClash(null)
  }
  const { run, error, refuse } = useAct()
  const more = useRef<HTMLInputElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const webcam = useWebcam()
  const [camOn, setCamOn] = useState(false)
  // What Claude's reading found, and what the name as it is now finds (ADR 0203): a name typed or changed can be one on the list.
  const typedLength = numberTyped(f.length)
  const byName = f.name.trim().length >= 3 ? alikeProducts(w.models, { name: f.name, lengthM: f.length.trim() && Number.isFinite(typedLength) ? typedLength : null }) : []
  const alike = [...new Set([...byName.slice(0, 2).map((m) => m.id), ...item.alike, ...byName.map((m) => m.id)])]
    .map((id) => w.models.find((m) => m.id === id))
    .filter((m): m is ModelView => !!m && !m.mistake)
    .slice(0, 5)
  // A product on the list with the name given, when Add product was refused for it: offered right there, to choose.
  const [clash, setClash] = useState<string | null>(null)
  const clashing = clash ? w.models.find((m) => m.id === clash && !m.mistake) : undefined
  const r = item.reading
  useEffect(() => {
    if (top.current) glideTo(top.current, { block: 'nearest' })
  }, [])

  const next = (left: Item[]) => left.find((i) => i.status === 'ready')?.key ?? left.find((i) => i.status !== 'reading')?.key ?? null
  const done = (also?: Added) => {
    const left = line.items.filter((i) => i.key !== item.key)
    // One of several found in a photo goes back to their list, rather than opening another.
    change({ items: left, added: also ? [also, ...line.added] : line.added, open: item.group ? null : next(left) })
  }

  const addPhoto = async (files: File[]) => {
    try {
      const photos = await Promise.all(files.slice(0, MOST_READ_PHOTOS - item.photos.length).map(photoOf))
      update(item.key, { photos: [...item.photos, ...photos] })
      void read(item.key, view)
    } catch (err) {
      refuse(err instanceof Error ? err.message : `That photo couldn’t be read on ${thisDevice()}. Take it again.`)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setClash(null)
    const id = newId()
    const made = addArgsOf(f, id)
    if (made.reason !== undefined) return refuse(made.reason)
    const { args } = made
    // A name and a length make a product (ADR 0202): "XLR" 10 m long is "XLR 10m".
    const taken = w.models.find((m) => !m.mistake && productNameKey(m) === productNameKey(args))
    if (taken) return setClash(taken.id)
    const ok = await run(() => client.mutate('model.add', args))
    if (!ok) return
    const added: Added = { key: item.key, id, name: args.name }
    done(added)
    // Every photo of it goes on it, the first as its cover (ADR 0233).
    const photos = item.photos.map((p) => p.own)
    if (photos.length) void sendPhotos(added, photos)
  }

  const sure = r ? (r.sure === 'sure' ? 'Claude is sure of this.' : r.sure === 'likely' ? 'Claude thinks this is likely: check it.' : 'This is Claude’s guess: check it closely.') : ''
  return (
    <div className="check-item" ref={top}>
      <div className="add-photos">
        {item.photos.map((p, n) => (
          <img key={n} src={p.url} alt={n === 0 ? 'The item' : 'Another photo of it'} />
        ))}
        {item.photos.length < MOST_READ_PHOTOS && webcam && !camOn && (
          <button type="button" onClick={() => setCamOn(true)}>
            <Icon name="camera" />
            {item.photos.length ? 'Take more photos' : 'Use the webcam'}
          </button>
        )}
        {item.photos.length < MOST_READ_PHOTOS && (
          <label className="button">
            <Icon name={webcam ? 'upload' : 'camera'} />
            {webcam ? (item.photos.length ? 'Upload more photos' : 'Upload a photo') : item.photos.length ? 'Add more photos' : 'Add a photo'}
            <input
              ref={more}
              type="file"
              accept="image/*"
              capture={webcam ? undefined : 'environment'}
              multiple
              className="sr-only"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                if (files.length) void addPhoto(files)
              }}
            />
          </label>
        )}
      </div>

      {webcam && camOn && (
        <Webcam
          onTake={(file) => {
            setCamOn(false)
            void addPhoto([file])
          }}
          onClose={() => setCamOn(false)}
          status={item.photos.length ? "Another side of it, or its maker's label or serial plate." : 'Hold the item up to the camera.'}
        />
      )}

      {item.status === 'reading' && (
        <p className="hint looking" role="status">
          <span className="picker-spinner" aria-hidden="true" />
          <span>
            {item.reading
              ? `Claude is looking again, with all ${item.photos.length} photos, and searching on from what they show.`
              : 'Claude is reading this one and looking it up.'}{' '}
            You can fill it in meanwhile.
          </span>
        </p>
      )}
      {item.status === 'failed' && (
        <div className="alert" role="alert">
          <p>{item.error}</p>
          <button type="button" onClick={() => void read(item.key, view)}>
            Try again
          </button>
        </div>
      )}
      {r && (
        <div className="by-claude">
          <p>
            <b>Suggested by Claude.</b> {sure} {r.said}
            {r.photoToTake && <> A photo of {r.photoToTake} would help.</>}
          </p>
          {r.sources.some((s) => s.url) && (
            <ul className="sources">
              {r.sources
                .filter((s) => s.url)
                .map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer noopener">
                      {s.title || new URL(s.url).hostname} <Icon name="external" />
                    </a>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      {alike.length > 0 && (
        <div className="alike" role="group" aria-label="Already on the stock list?">
          <h3>Already on the stock list?</h3>
          <p className="hint">If it's one of these, it doesn't need adding again: anything it's missing is filled in from here.</p>
          <ul>
            {alike.map((m) => (
              <li key={m.id}>
                <Thumb icon={departmentIcon(m.department)} src={productPhotoOf(m)} />
                <span>
                  <a href={`#stock/product/${m.id}`}>
                    {m.name}
                    {m.lengthM ? ` (${m.lengthM} m)` : ''}
                  </a>
                  <small>
                    {DEPARTMENT_LABELS[m.department]}
                    {m.category ? `, ${m.category}` : ''}
                  </small>
                  {fillFor(m, item).words.length > 0 && <small>Fills in what it's missing: {inWords(fillFor(m, item).words)}.</small>}
                </span>
                <button type="button" onClick={() => void run(async () => done(await confirmSame(m, item)))}>
                  It's this one
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="grid-form" onSubmit={(e) => void submit(e)}>
        <label className="wide">
          Name <span className="hint">Maker and model, such as Shure SM58. A cable's length goes in Length, not here.</span>
          <input value={f.name} onChange={(e) => set({ name: e.target.value })} required />
        </label>
        <label className="wide">
          Other names <span className="optional">(optional)</span>
          <span className="hint">What crew call it, separated by commas, such as 58.</span>
          <input value={f.otherNames} onChange={(e) => set({ otherNames: e.target.value })} />
        </label>
        <label>
          Department
          <select value={f.department} onChange={(e) => set({ department: e.target.value as Department })}>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {DEPARTMENT_LABELS[d]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category <input list="add-category-names" value={f.category} onChange={(e) => set({ category: e.target.value })} placeholder="e.g. Microphones" />
        </label>
        <TrackingChoice tracking={f.tracking} isCase={f.isCase} onChange={(t) => set(t)} />
        <label>
          Length, in metres <span className="optional">(cables)</span>
          <input inputMode="decimal" value={f.length} onChange={(e) => set({ length: e.target.value })} />
        </label>
        <label>
          Value of one, in euro <span className="optional">(optional)</span>
          <input inputMode="decimal" value={f.value} onChange={(e) => set({ value: e.target.value })} />
        </label>
        <label>
          Weight, in kg <span className="optional">(optional)</span>
          <input inputMode="decimal" value={f.weight} onChange={(e) => set({ weight: e.target.value })} />
        </label>
        <label>
          Power, in watts <span className="optional">(optional)</span>
          <input inputMode="numeric" value={f.power} onChange={(e) => set({ power: e.target.value })} />
        </label>
        <label className="tick wide">
          <input type="checkbox" checked={f.rackMount} onChange={(e) => set({ rackMount: e.target.checked })} />
          Goes on a rack's rails
        </label>
        {f.rackMount && (
          <>
            <label>
              Rack units high
              <input inputMode="numeric" value={f.units} onChange={(e) => set({ units: e.target.value })} />
            </label>
            <label>
              Depth, in mm
              <input inputMode="numeric" value={f.depth} onChange={(e) => set({ depth: e.target.value })} />
            </label>
          </>
        )}
        <label className="tick wide">
          <input type="checkbox" checked={f.pat} onChange={(e) => set({ pat: e.target.checked })} />
          Runs off the mains, so it's PAT tested every year
        </label>
        <label className="wide">
          Notes <span className="optional">(optional)</span>
          <textarea value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
        </label>
        <Refusal error={error} className="wide" />
        {clashing && (
          <div className="alike wide same-name" role="alert">
            <h3>That name is on the stock list already</h3>
            <p className="hint">If this is one, it doesn't need adding again. If it's something else, change the name.</p>
            <ul>
              <li>
                <Thumb icon={departmentIcon(clashing.department)} src={productPhotoOf(clashing)} />
                <span>
                  <a href={`#stock/product/${clashing.id}`}>
                    {clashing.name}
                    {clashing.lengthM ? ` (${clashing.lengthM} m)` : ''}
                  </a>
                  <small>
                    {DEPARTMENT_LABELS[clashing.department]}
                    {clashing.category ? `, ${clashing.category}` : ''}
                  </small>
                  {fillFor(clashing, item).words.length > 0 && <small>Fills in what it's missing: {inWords(fillFor(clashing, item).words)}.</small>}
                </span>
                <button type="button" className="primary" onClick={() => void run(async () => done(await confirmSame(clashing, item)))}>
                  It's this one
                </button>
              </li>
            </ul>
          </div>
        )}
        <div className="wide actions">
          <button type="submit" className={clashing ? undefined : 'primary'}>
            Add product
          </button>
          {item.group ? (
            <button type="button" className="link quiet" onClick={() => change({ open: null })}>
              Back to the photo's list
            </button>
          ) : (
            <button type="button" className="link quiet" onClick={() => done()}>
              Skip this one
            </button>
          )}
        </div>
        <datalist id="add-category-names">
          {[...new Set([...w.categories, ...CATEGORY_IDEAS])].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </form>
      {item.cents !== undefined && item.cents > 0 && <p className="hint">Reading this one cost about {item.cents} US cents, counted toward Claude's monthly limit.</p>}
    </div>
  )
}

const inWords = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

const choiceKey = (c: Choice | undefined) => (c?.to === 'same' ? `same:${c.id}` : (c?.to ?? 'add'))
const choiceOf = (key: string): Choice => (key.startsWith('same:') ? { to: 'same', id: key.slice(5) } : key === 'skip' ? { to: 'skip' } : { to: 'add' })

/**
 * Everything found in one photo (ADR 0219): the photo, then a row for each kind of item, choosing what's done with it (add it,
 * it's one already on the list, leave it out), with Check to open its form; one button does them all. One that can't be added as
 * it is stays, with why, for its form.
 */
function FoundTogether({ view, group, items, open }: { view: View; group: string; items: Item[]; open: string | null }) {
  const w = view.warehouse
  const whole = useLine().whole[group]
  const [busy, setBusy] = useState(false)
  const toAdd = items.filter((i) => i.choice?.to === 'add').length
  const same = items.filter((i) => i.choice?.to === 'same').length
  const skip = items.filter((i) => i.choice?.to === 'skip').length

  const doAll = async () => {
    setBusy(true)
    const names = new Set<string>()
    for (const i of items) {
      const now = line.items.find((x) => x.key === i.key)
      if (!now) continue
      const c = now.choice ?? { to: 'add' }
      const leave = (also?: Added) => change({ items: line.items.filter((x) => x.key !== now.key), added: also ? [also, ...line.added] : line.added })
      if (c.to === 'skip') {
        leave()
        continue
      }
      if (c.to === 'same') {
        const m = w.models.find((x) => x.id === c.id)
        if (!m) {
          update(now.key, { problem: 'That product isn’t on the list any more: choose another, or add it.' })
          continue
        }
        try {
          leave(await confirmSame(m, now))
        } catch (err) {
          update(now.key, { problem: err instanceof Error ? err.message : 'What it was missing wasn’t filled in. Try again.' })
        }
        continue
      }
      const id = newId()
      const made = addArgsOf(now.draft, id)
      if (made.reason !== undefined) {
        update(now.key, { problem: made.reason })
        continue
      }
      const key = productNameKey(made.args)
      const taken = w.models.find((m) => !m.mistake && productNameKey(m) === key)
      if (taken || names.has(key)) {
        update(now.key, {
          problem: taken ? `There's already a product called ${taken.name}${taken.lengthM ? ` (${taken.lengthM} m)` : ''}: choose it above, or check this one and change its name.` : 'Another in this photo has the same name: change one, or leave one out.',
          // So it's there to choose, as "Already on the list".
          ...(taken && !now.alike.includes(taken.id) ? { alike: [taken.id, ...now.alike] } : {}),
        })
        continue
      }
      try {
        await act(() => client.mutate('model.add', made.args))
      } catch (err) {
        update(now.key, { problem: err instanceof Error ? err.message : 'It wasn’t added. Try again.' })
        continue
      }
      names.add(key)
      const added: Added = { key: now.key, id, name: made.args.name }
      leave(added)
      const photos = now.photos.map((p) => p.own)
      if (photos.length) void sendPhotos(added, photos)
    }
    setBusy(false)
  }

  const summary = [
    toAdd && `${toAdd} to add`,
    same && `${same} already on the list`,
    skip && `${skip} left out`,
  ].filter(Boolean)
  return (
    <div className="found-together" role="group" aria-label="Found in one photo">
      <div className="found-head">
        {whole && <img src={whole} alt="The photo" />}
        <div>
          <h3>{items.length === 1 ? 'One more thing in this photo' : `${items.length} things in this photo`}</h3>
          <p className="hint">Choose what to do with each, open one to check it, then do them all at once. Kit already on the list is counted at the stocktake.</p>
        </div>
      </div>
      <ul>
        {items.map((i) =>
          open === i.key ? (
            <li key={i.key} className="found-open">
              <CheckItem view={view} item={i} />
            </li>
          ) : (
            <li key={i.key}>
              <div className="found-row">
                <Thumb icon={departmentIcon(i.draft.department)} src={i.photos[0]?.url} />
                <span>
                  <b>{i.draft.name || 'Something Claude couldn’t tell'}</b>
                  <small>
                    {i.seen && i.seen > 1 ? `${i.seen} seen` : 'One seen'}
                    {i.reading && i.reading.sure !== 'sure' ? (i.reading.sure === 'likely' ? ', likely: check it' : ', a guess: check it') : ''}
                    {i.choice?.to === 'same' && (() => {
                      const m = w.models.find((x) => x.id === (i.choice as { id: string }).id)
                      const words = m ? fillFor(m, i).words : []
                      return words.length ? `. Fills in ${inWords(words)}` : ''
                    })()}
                  </small>
                </span>
                <button type="button" onClick={() => change({ open: i.key })}>
                  Check
                </button>
              </div>
              <label className="found-choice">
                <span className="sr-only">What to do with {i.draft.name || 'this one'}</span>
                <select value={choiceKey(i.choice)} onChange={(e) => update(i.key, { choice: choiceOf(e.target.value), problem: undefined })}>
                  <option value="add">Add it as a new product</option>
                  {i.alike
                    .map((id) => w.models.find((m) => m.id === id))
                    .filter((m): m is ModelView => !!m && !m.mistake)
                    .map((m) => (
                      <option key={m.id} value={`same:${m.id}`}>
                        Already on the list: {m.name}
                        {m.lengthM ? ` (${m.lengthM} m)` : ''}
                      </option>
                    ))}
                  <option value="skip">Leave it out</option>
                </select>
              </label>
              <Refusal error={i.problem ?? ''} />
            </li>
          )
        )}
      </ul>
      <p className="hint" role="status">
        {summary.join(', ')}.
      </p>
      <button type="button" className="primary" aria-busy={busy || undefined} disabled={busy} onClick={() => void doAll()}>
        {toAdd ? `Add ${toAdd === 1 ? 'one new product' : `${toAdd} new products`}` : 'Done with this photo'}
      </button>
    </div>
  )
}

/**
 * Puts an added product's photos up once the server has the product, the first as its cover and the rest after it (ADR 0233); what
 * couldn't be sent is kept to try again.
 */
async function sendPhotos(added: Added, photos: Blob[]) {
  const base = import.meta.env.VITE_API_BASE ?? ''
  const kept = (left: Blob[], problem: string) => change({ added: line.added.map((a) => (a.key === added.key ? { ...a, photoLeft: left, photoProblem: problem } : a)) })
  const clear = () => change({ added: line.added.map((a) => (a.key === added.key ? { ...a, photoLeft: undefined, photoProblem: undefined } : a)) })
  // The product goes to the server first, so its photos have somewhere to go.
  try {
    await client.sync()
  } catch {
    return kept(photos, photos.length === 1 ? 'The photo needs signal.' : 'The photos need signal.')
  }
  for (const [i, photo] of photos.entries()) {
    try {
      const res = await fetch(`${base}/api/models/${encodeURIComponent(added.id)}/photos?${new URLSearchParams({ client: client.clientId })}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: photo,
        signal: AbortSignal.timeout(120_000),
      })
      if (!res.ok) return kept(photos.slice(i), ((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'The photo wasn’t put up.')
    } catch {
      return kept(photos.slice(i), 'The photos need signal.')
    }
  }
  clear()
}

function AddedList({ view, added }: { view: View; added: Added[] }) {
  return (
    <section className="card">
      <h2>Done just now ({added.length})</h2>
      <ul className="job-list">
        {added.map((a) => {
          const m = view.warehouse.models.find((x) => x.id === a.id)
          return (
            <li key={a.key}>
              <div className="add-done">
                <a href={`#stock/product/${a.id}`}>
                  <Icon name="done" className="picker-saved" />
                  {m?.name ?? a.name}
                  {m?.lengthM ? ` (${m.lengthM} m)` : ''}
                </a>
                <small>{a.already ? `Already on the list${a.seen && a.seen > 1 ? `, ${a.seen} seen` : ''}${a.filled?.length ? `; filled in ${inWords(a.filled)}` : ''}` : m?.pending ? 'Added, waiting to sync' : m?.toCheck ? 'Added, for the office to check' : 'Added'}</small>
                {a.photoLeft && (
                  <span className="hint">
                    {a.photoProblem}{' '}
                    <button type="button" className="link" onClick={() => void sendPhotos(a, a.photoLeft!)}>
                      {a.photoLeft.length === 1 ? 'Send the photo again' : `Send the ${a.photoLeft.length} photos again`}
                    </button>
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** For whoever runs the stock: products others added here, to look over and mark as looked over. */
function ToCheck({ models }: { models: ModelView[] }) {
  const { run, error } = useAct()
  return (
    <section className="card">
      <h2>Added by others, to look over ({models.length})</h2>
      <p className="hint">Open each to check it, change what's wrong, then mark it looked over.</p>
      <ul className="job-list">
        {models.map((m) => (
          <li key={m.id} className="to-look-over">
            <a className="job-row" href={`#stock/product/${m.id}`}>
              <Thumb icon={departmentIcon(m.department)} src={productPhotoOf(m)} />
              <div>
                <b>
                  {m.name}
                  {m.lengthM ? ` (${m.lengthM} m)` : ''}
                </b>
                <p>
                  {DEPARTMENT_LABELS[m.department]}
                  {m.category ? `, ${m.category}` : ''}
                </p>
              </div>
            </a>
            <button type="button" onClick={() => void run(() => client.mutate('model.checked', { id: m.id }))}>
              Looks right
            </button>
          </li>
        ))}
      </ul>
      <Refusal error={error} />
    </section>
  )
}
