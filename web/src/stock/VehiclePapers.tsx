import {
  checkLabel,
  checkOf,
  checkOfDocument,
  checkState,
  dayLabel,
  fileLabel,
  FILE_HEAD_BYTES,
  FILE_TOO_BIG,
  FILES_WAIT_LINK,
  fileTypeOf,
  irishToday,
  linkHost,
  LOGO_SVG,
  MAX_FILE_BYTES,
  newId,
  plural,
  qrCode,
  showsInVehicle,
  toCheck,
  VEHICLE_DOCUMENT_KINDS,
  vehicleDocumentDetails,
  vehicleDocumentLabel,
  vehicleDocumentTitle,
  vehicleFaultReport,
  vehicleName,
  type VehicleDocumentDetails,
  type VehicleDocumentKind,
  type VehicleDocumentView,
  type VehicleFaultView,
  type VehiclePage,
  type VehicleView,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { ACCEPT, keptFile, refusal, useDocumentStorage } from '../crew/Documents.tsx'
import { DocumentViewer } from '../DocumentViewer.tsx'
import { Empty } from '../Empty.tsx'
import { Fold } from '../Fold.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import { usePrintSheet } from '../printing.ts'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useLate } from '../useLate.ts'
import { useToday, useView } from '../view.ts'

/**
 * A vehicle's documents, its faults and the QR code to put in it (ADR
 * 0353). The code opens the vehicle's own page on the web, where whoever
 * has it opens what's shown in the vehicle, sends photos of new documents
 * and logs a fault; what they send lands here, to be checked and filed.
 * Details, links and faults work with no signal; a file goes straight to
 * the server, as a certificate's does.
 */

const base = import.meta.env.VITE_API_BASE ?? ''

const on = (iso: string, today: string) => dayLabel(irishToday(new Date(iso)), today)

/** A file put on a document, with its details, as the request's whole body, refused here first by the server's own rules. */
async function sendFile(d: VehicleDocumentDetails, file: File, seen: number) {
  if (file.size > MAX_FILE_BYTES) throw new Error(FILE_TOO_BIG)
  const found = fileTypeOf(new Uint8Array(await file.slice(0, FILE_HEAD_BYTES).arrayBuffer()))
  if ('refused' in found) throw new Error(found.refused)
  const q = new URLSearchParams({
    client: client.clientId,
    seen: String(seen),
    vehicleId: d.vehicleId,
    kind: d.kind,
    title: d.title,
    link: d.link ?? '',
    shown: d.shown ? 'yes' : 'no',
    runsOut: d.runsOut ?? '',
  })
  let res: Response
  try {
    res = await fetch(`${base}/api/vehicle-documents/${encodeURIComponent(d.id)}/file?${q}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
      signal: AbortSignal.timeout(120_000),
    })
  } catch {
    throw new Error('Not sent: a file needs signal. What you filled in is kept here, so send it again when you have signal.')
  }
  if (!res.ok) throw await refusal(res)
}

/** Its documents: the ones sent from its page first, to check, then the rest as they're offered. */
export function VehicleDocuments({ v }: { v: VehicleView }) {
  const storage = useDocumentStorage()
  const mayChange = useAccess().can('stock')
  const [changing, setChanging] = useState<string>()
  const docs = [...v.documents.filter(toCheck), ...v.documents.filter((d) => !toCheck(d))]
  return (
    <section className="card plain documents" aria-label="Documents">
      <Heading icon="document">Documents</Heading>
      {docs.length === 0 && <Empty>{mayChange ? 'None yet: its insurance certificate, its CVRT, its tax and its service records.' : 'None shown in this vehicle yet.'}</Empty>}
      {docs.map((d) =>
        changing === d.id && mayChange ? (
          <div key={d.id} className="doc-card">
            <DocumentForm v={v} doc={d} onDone={() => setChanging(undefined)} />
          </div>
        ) : (
          <DocumentLine key={d.id} v={v} d={d} onChange={mayChange ? () => setChanging(d.id) : undefined} />
        )
      )}
      {storage && !storage.files && mayChange && <p className="hint">{FILES_WAIT_LINK}</p>}
      {mayChange && !v.archived && (
        <Fold label="Add document">
          <DocumentForm v={v} />
        </Fold>
      )}
    </section>
  )
}

function DocumentLine({ v, d, onChange }: { v: VehicleView; d: VehicleDocumentView; onChange?: () => void }) {
  const today = useToday()
  const { run, error } = useAct()
  const [removing, setRemoving] = useState(false)
  const [open, setOpen] = useState(false)
  const label = vehicleDocumentLabel(d.kind, v.kind)
  const waiting = toCheck(d)
  const what = `${v.name}'s ${d.title}`
  return (
    <article className="row doc doc-card">
      <span className="doc-mark" aria-hidden="true">
        <Icon name={d.file ? (d.file.type === 'pdf' ? 'document' : 'image') : 'link'} />
      </span>
      <div className="doc-what">
        <b>{d.title}</b>
        <p>
          {[
            label !== d.title && label !== 'Something else' && !d.title.startsWith(label) && label,
            d.sender ? `sent by ${d.sender}, ${on(d.addedAt, today)}` : `added ${on(d.addedAt, today)}`,
            d.file && fileLabel(d.file),
            d.link && `link to ${linkHost(d.link)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {(waiting || d.shown || d.pending) && (
          <span className="doc-tags">
            {waiting && <span className="pill pending warn">To check</span>}
            {d.shown && <span className="pill">Shown in the vehicle</span>}
            <Pending pending={d.pending} />
          </span>
        )}
      </div>
      {!removing && onChange && (
        <More
          iconOnly
          label={`More for ${what}`}
          items={[!waiting && { key: 'change', label: 'Change', onChoose: onChange }, { key: 'remove', label: 'Remove', loss: true, onChoose: () => setRemoving(true) }]}
        />
      )}
      <div className="actions">
        {d.file && (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open ${what}`}>
            Open
          </button>
        )}
        {d.link && (
          <a className="button" href={d.link} target="_blank" rel="noreferrer noopener" aria-label={`Open the link to ${what}`}>
            {d.file ? 'Link' : 'Open'}
          </a>
        )}
        {waiting && onChange && (
          <button type="button" className="primary" onClick={onChange} aria-label={`File ${what}`}>
            File it
          </button>
        )}
      </div>
      {open && (
        <DocumentViewer
          of={vehicleName(v)}
          title={d.title}
          about={[d.sender && `Sent by ${d.sender}`, d.file && fileLabel(d.file)]}
          load={() => keptFile('vehicle-documents', d, vehicleName(v))}
          onClose={() => setOpen(false)}
        />
      )}
      {removing && (
        <Confirm
          question={`Remove ${what}?${d.file ? ' Its file is deleted too.' : ''}`}
          yes="Remove it"
          loss
          onYes={() => {
            setRemoving(false)
            void run(() => client.mutate('vehicleDocument.remove', { id: d.id }))
          }}
          onNo={() => setRemoving(false)}
        />
      )}
      <Refusal error={error} />
    </article>
  )
}

/**
 * Adding a document, changing one, or filing one sent from the vehicle's page, which is what checks it. What kind it is
 * says the rest: its title, whether it's kept in the vehicle, and, for a check, the day the check moves on to.
 */
function DocumentForm({ v, doc, onDone }: { v: VehicleView; doc?: VehicleDocumentView; onDone?: () => void }) {
  const storage = useDocumentStorage()
  const today = useToday()
  const filing = !!doc && toCheck(doc)
  const blank = { kind: 'insurance' as VehicleDocumentKind, title: vehicleDocumentTitle('insurance', v.kind), link: '', shown: true }
  const { f, setF, overtaken, seen, reset } = useBoxes(
    'vehicleDocument.save',
    doc ? { kind: doc.kind, title: doc.title, link: doc.link ?? '', shown: filing ? showsInVehicle(doc.kind) : doc.shown } : blank,
    { says: { kind: (k) => vehicleDocumentLabel(k, v.kind), shown: (s) => (s ? 'shown in the vehicle' : 'not shown in the vehicle') } }
  )
  const [runsOut, setRunsOut] = useState('')
  const [swap, setSwap] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [added, setAdded] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const { run, error, refuse } = useAct()
  const check = checkOfDocument(f.kind)
  const now = check && checkOf(v, check)
  // The ones this takes the place of: last year's insurance still on the page is the wrong thing to hand a guard.
  const before = showsInVehicle(f.kind) && f.shown ? v.documents.filter((d) => d.kind === f.kind && d.id !== doc?.id && d.shown && !toCheck(d)) : []
  const setKind = (kind: VehicleDocumentKind) =>
    setF((was) => ({
      ...was,
      kind,
      title: !was.title.trim() || was.title === (vehicleDocumentTitle(was.kind, v.kind) || 'Document') ? vehicleDocumentTitle(kind, v.kind) : was.title,
      shown: showsInVehicle(kind),
    }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = vehicleDocumentDetails.safeParse({
      id: doc?.id ?? newId(),
      vehicleId: v.id,
      kind: f.kind,
      title: f.title.trim(),
      link: f.link.trim() || null,
      shown: f.shown,
      ...(check && runsOut ? { runsOut } : {}),
    })
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Check the details and try again.')
    if (!file && !parsed.data.link && !doc?.file) return refuse(storage?.files === false ? 'Add the link to it: files wait on the storage being set up.' : 'Add the link to it, or choose its file.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    setBusy(true)
    const taken = await run(async () => {
      if (file) await sendFile(parsed.data, file, seen)
      else await client.mutate('vehicleDocument.save', parsed.data, seen)
      if (swap) for (const d of before) await client.mutate('vehicleDocument.save', { id: d.id, vehicleId: d.vehicleId, kind: d.kind, title: d.title, link: d.link, shown: false })
    })
    setBusy(false)
    if (!taken) return
    if (doc) return onDone?.()
    setAdded(parsed.data.title)
    reset()
    setRunsOut('')
    setFile(null)
    if (picker.current) picker.current.value = ''
  }
  return (
    <form className="grid-form doc-form" onSubmit={submit} aria-label={doc ? `${filing ? 'File' : 'Change'} ${doc.title}` : `Add a document for ${v.name}`}>
      <label>
        What is it
        <select value={f.kind} onChange={(e) => setKind(e.target.value as VehicleDocumentKind)}>
          {VEHICLE_DOCUMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {vehicleDocumentLabel(k, v.kind)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Title <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={100} placeholder={f.kind === 'other' ? 'e.g. Tail lift certificate' : undefined} />
      </label>
      {check && now && (
        <label>
          {check === 'service' ? 'Next service due' : 'Runs out'} <input type="date" value={runsOut} onChange={(e) => setRunsOut(e.target.value)} />
          <small>
            Moves its {checkLabel(check, v.kind)} check on. Now: {checkState(now, check, today).text.replace(/^./, (c) => c.toLowerCase())}.
          </small>
        </label>
      )}
      <label className="tick wide">
        <input type="checkbox" checked={f.shown} onChange={(e) => setF({ ...f, shown: e.target.checked })} />
        <span>
          Show it in the vehicle
          <small>On the page its QR code opens, for whoever has the vehicle. Leave a receipt with prices off.</small>
        </span>
      </label>
      {before.length > 0 && (
        <label className="tick wide">
          <input type="checkbox" checked={swap} onChange={(e) => setSwap(e.target.checked)} />
          <span>
            Take the one before it off that page
            <small>It stays here.</small>
          </span>
        </label>
      )}
      {storage?.files !== false && !filing && (
        <label className="wide">
          {doc?.file ? 'A new file, to replace the one it has' : 'The file'}
          <input ref={picker} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <small>A PDF, or a photo of it, up to 10 MB. Sending a file needs signal.</small>
        </label>
      )}
      {!filing && (
        <label className="wide">
          {storage?.files === false ? 'Link' : 'Or a link'} <input type="url" inputMode="url" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://… where it's kept" />
        </label>
      )}
      <Refusal error={error} className="wide" />
      <button type="submit" className={doc ? 'primary' : 'wide'} disabled={busy} aria-busy={busy}>
        {late && file ? 'Sending…' : filing ? 'File it' : doc ? 'Save document' : 'Add document'}
      </button>
      {onDone && (
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      )}
      <div aria-live="polite" className="wide">
        {added && <p className="added">Added {added}.</p>}
      </div>
    </form>
  )
}

/** What's wrong with it: what's open, logging one, and what was fixed. */
export function VehicleFaults({ v }: { v: VehicleView }) {
  const access = useAccess()
  const open = v.faults.filter((f) => !f.closedAt)
  const fixed = v.faults.filter((f) => f.closedAt)
  return (
    <section className="card" aria-label="Faults">
      <Heading icon="repair">Faults</Heading>
      {open.length === 0 && <p className="empty">Nothing wrong with it that anyone has said.</p>}
      {open.map((f) => (
        <FaultLine key={f.id} v={v} f={f} mayClose={access.can('stock')} />
      ))}
      {access.can('fault') && !v.archived && (
        <Fold label="Log a fault">
          <FaultForm v={v} />
        </Fold>
      )}
      {fixed.length > 0 && (
        <details>
          <summary>Fixed ({fixed.length})</summary>
          {fixed.map((f) => (
            <FaultLine key={f.id} v={v} f={f} mayClose={access.can('stock')} />
          ))}
        </details>
      )}
    </section>
  )
}

function FaultLine({ v, f, mayClose }: { v: VehicleView; f: VehicleFaultView; mayClose: boolean }) {
  const today = useToday()
  const { run, error } = useAct()
  const [fixing, setFixing] = useState(false)
  const [repair, setRepair] = useState('')
  const [open, setOpen] = useState(false)
  const close = (closed: boolean) => run(() => client.mutate('vehicleFault.close', { id: f.id, closed, repair: closed ? repair.trim() : '' })).then((ok) => ok && setFixing(false))
  return (
    <article className="van-line van-fault">
      <div>
        <b>{f.note}</b> <Pending pending={f.pending} />
        <p>
          {[f.reporter, on(f.at, today), f.closedAt && `fixed ${on(f.closedAt, today)}`].filter(Boolean).join(' · ')}
        </p>
        {f.closedAt && f.repair && <p>{f.repair}</p>}
      </div>
      {!f.closedAt && !f.safe && <p className="van-state bad">Not safe to drive. Take it off the road until it's fixed.</p>}
      {fixing ? (
        <form
          className="grid-form"
          aria-label={`Fixed: ${f.note}`}
          onSubmit={(e) => {
            e.preventDefault()
            void close(true)
          }}
        >
          <label className="wide">
            What was done <input value={repair} maxLength={1500} onChange={(e) => setRepair(e.target.value)} placeholder="e.g. New bulb, Kelly's garage" autoFocus />
          </label>
          <div className="actions wide">
            <button type="submit" className="primary">
              Mark as fixed
            </button>
            <button type="button" className="link quiet" onClick={() => setFixing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        (f.file || mayClose) && (
          <div className="actions">
            {f.file && (
              <button type="button" onClick={() => setOpen(true)} aria-label={`See the photos of ${f.note}`}>
                Photos
              </button>
            )}
            {mayClose &&
              (f.closedAt ? (
                <button type="button" className="link" onClick={() => void close(false)} aria-label={`Open again: ${f.note}`}>
                  Not fixed
                </button>
              ) : (
                <button type="button" onClick={() => setFixing(true)} aria-label={`Fixed: ${f.note}`}>
                  Fixed…
                </button>
              ))}
          </div>
        )
      )}
      {open && (
        <DocumentViewer
          of={vehicleName(v)}
          title="Photos of a fault"
          about={[f.note]}
          load={() => keptFile('vehicle-faults', { id: f.id, title: 'Photos of a fault', file: f.file }, vehicleName(v))}
          onClose={() => setOpen(false)}
        />
      )}
      <Refusal error={error} />
    </article>
  )
}

function FaultForm({ v }: { v: VehicleView }) {
  const view = useView()
  const { personId } = useAccess()
  const me = personId ? view.crew.people.find((p) => p.id === personId)?.name : undefined
  const [note, setNote] = useState('')
  const [safe, setSafe] = useState<boolean>()
  const [added, setAdded] = useState(false)
  const { run, error, refuse } = useAct()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (safe === undefined) return refuse("Say whether it's safe to drive.")
    const parsed = vehicleFaultReport.safeParse({ id: newId(), vehicleId: v.id, note, safe, reporter: me ?? '' })
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Say what is wrong.')
    if (!(await run(() => client.mutate('vehicleFault.report', parsed.data)))) return
    setNote('')
    setSafe(undefined)
    setAdded(true)
  }
  return (
    <form className="grid-form" onSubmit={submit} aria-label={`Log a fault on ${v.name}`}>
      <label className="wide">
        What's wrong <textarea rows={2} maxLength={1500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Brake light out, back left" />
      </label>
      <fieldset className="wide van-safe">
        <legend>Is it safe to drive?</legend>
        {[true, false].map((s) => (
          <label key={String(s)} className="tick">
            <input type="radio" name={`safe-${v.id}`} checked={safe === s} onChange={() => setSafe(s)} />
            {s ? 'Yes' : 'No'}
          </label>
        ))}
      </fieldset>
      <Refusal error={error} className="wide" />
      <button type="submit" className="wide">
        Log the fault
      </button>
      <div aria-live="polite" className="wide">
        {added && <p className="added">Logged.</p>}
      </div>
    </form>
  )
}

/** The address of each vehicle's page, from the server when it's wanted: an address anyone could open isn't kept on devices. */
function useVehiclePages() {
  const [pages, setPages] = useState<VehiclePage[]>()
  const [failed, setFailed] = useState('')
  const ask = async (path: string, init?: RequestInit) => {
    let res: Response
    try {
      res = await fetch(`${base}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000), ...init })
    } catch {
      throw new Error('The QR codes need signal. Open this again when you have it.')
    }
    if (!res.ok) throw await refusal(res)
    setPages(((await res.json()) as { pages: VehiclePage[] }).pages)
    setFailed('')
  }
  useEffect(() => {
    void ask('/api/vehicle-pages').catch((err: Error) => setFailed(err.message))
  }, [])
  return { pages, failed, renew: (id: string) => ask(`/api/vehicles/${encodeURIComponent(id)}/new-page`, { method: 'POST' }) }
}

function Qr({ url, label }: { url: string; label: string }) {
  const { size, path } = useMemo(() => qrCode(url), [url])
  const quiet = 4
  const side = size + quiet * 2
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="vehicle-qr" viewBox={`${-quiet} ${-quiet} ${side} ${side}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect x={-quiet} y={-quiet} width={side} height={side} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}

/** What's printed: a card for each, four to an A4 page, to cut out and stick inside the vehicle. */
function CodeSheet({ cards }: { cards: { v: VehicleView; url: string }[] }) {
  return createPortal(
    <div className="print-sheet vehicle-codes">
      <style>{'@page { size: A4; margin: 10mm; }'}</style>
      {cards.map(({ v, url }) => (
        <section key={v.id} className="vehicle-code">
          <span className="logo" dangerouslySetInnerHTML={{ __html: LOGO_SVG }} />
          <h1>{v.name}</h1>
          {v.registration && <p className="reg">{v.registration}</p>}
          <Qr url={url} label={`QR code for ${v.name}`} />
          <p className="say">Scan me</p>
          <ul>
            <li>Open its documents</li>
            <li>Send in a receipt or certificate</li>
            <li>Log a fault</li>
          </ul>
        </section>
      ))}
    </div>,
    document.body
  )
}

const CANNOT = "This copy of the app can't print. Open Session Hire in a browser to print it."

/** The code to put in this vehicle: its picture, printing it, the page it opens, and a new one when it has got out. */
export function VehicleCode({ v }: { v: VehicleView }) {
  const mayChange = useAccess().can('stock')
  return mayChange && !v.archived ? <CodeCard v={v} /> : null
}

function CodeCard({ v }: { v: VehicleView }) {
  const { pages, failed, renew } = useVehiclePages()
  const { printing, press } = usePrintSheet()
  const { run, error, refuse } = useAct()
  const [asking, setAsking] = useState(false)
  const [renewed, setRenewed] = useState(false)
  const url = pages?.find((p) => p.vehicleId === v.id)?.url
  return (
    <section className="card" aria-label="QR code for the vehicle">
      <Heading icon="code">QR code for the vehicle</Heading>
      <p className="hint">Print it and put it inside. Anyone who scans it can open the documents shown in the vehicle, send in new ones and log a fault, with no sign-in.</p>
      {url ? (
        <div className="vehicle-code-card">
          <Qr url={url} label={`QR code that opens ${v.name}'s page`} />
          <div className="actions">
            <button type="button" onClick={() => void press().then((ok) => !ok && refuse(CANNOT))}>
              Print it
            </button>
            <a className="button" href={url} target="_blank" rel="noreferrer noopener">
              Open its page
            </a>
            {!asking && <More items={[{ key: 'new', label: 'Make a new code', loss: true, onChoose: () => setAsking(true) }]} />}
          </div>
        </div>
      ) : (
        <p className="hint">
          {failed || (pages ? 'Its code comes once the vehicle has reached the server.' : 'Getting its code.')}
        </p>
      )}
      {asking && (
        <Confirm
          question={`Make a new code for ${v.name}? The one printed in it stops working, so print the new one and swap it.`}
          yes="Make a new code"
          no="Keep this one"
          loss
          onYes={() => {
            setAsking(false)
            void run(() => renew(v.id)).then((ok) => setRenewed(ok))
          }}
          onNo={() => setAsking(false)}
        />
      )}
      <div aria-live="polite">{renewed && <p className="added">New code made. Print it and swap it for the old one.</p>}</div>
      <Refusal error={error} />
      {printing && url && <CodeSheet cards={[{ v, url }]} />}
    </section>
  )
}

/** Every vehicle's code in one print, from the list. */
export function PrintVehicleCodes({ vehicles }: { vehicles: readonly VehicleView[] }) {
  const { pages, failed } = useVehiclePages()
  const { printing, press } = usePrintSheet()
  const { error, refuse } = useAct()
  const cards = vehicles.flatMap((v) => {
    const url = pages?.find((p) => p.vehicleId === v.id)?.url
    return url ? [{ v, url }] : []
  })
  return (
    <div className="print-codes">
      <button type="button" onClick={() => (cards.length ? void press().then((ok) => !ok && refuse(CANNOT)) : refuse(failed || 'Getting the codes. Press it again in a moment.'))}>
        Print {cards.length > 1 ? `all ${plural(cards.length, 'QR code')}` : 'the QR code'}
      </button>
      <small>One to put inside each vehicle, which opens its documents and logs a fault.</small>
      <Refusal error={error} />
      {printing && <CodeSheet cards={cards} />}
    </div>
  )
}
