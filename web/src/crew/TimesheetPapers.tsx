import {
  euro,
  FILE_HEAD_BYTES,
  FILE_TOO_BIG,
  fileLabel,
  fileTypeOf,
  invoiceAgainst,
  invoiceLine,
  invoiceOf,
  irishDay,
  dayLabel,
  MAX_FILE_BYTES,
  newId,
  noPaperReason,
  PAPERS_WAIT,
  parseEuro,
  receiptsOf,
  timesheetPaperDetails,
  type TimesheetPaper,
  type TimesheetPaperDetails,
  type TimesheetPaperKind,
  type TimesheetRow,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { DocumentViewer } from '../DocumentViewer.tsx'
import { Fold } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { client } from '../sync.ts'
import { useLate } from '../useLate.ts'
import { ACCEPT, keptFile, refusal, useDocumentStorage } from './Documents.tsx'

/**
 * The receipts behind a timesheet's extras and the freelancer's invoice for
 * it (ADR 0390), for whoever approves and pays it. They send them from their
 * own link; the office adds one that came some other way. A file goes
 * straight to the server, as a certificate's does, so it needs signal.
 */

const base = import.meta.env.VITE_API_BASE ?? ''

const nameOf = (p: TimesheetPaper, i: number) => (p.kind === 'invoice' ? `Invoice${p.number ? ` ${p.number}` : ''}` : `Receipt ${i + 1}`)

async function sendPaper(details: TimesheetPaperDetails, file: File) {
  if (file.size > MAX_FILE_BYTES) throw new Error(FILE_TOO_BIG)
  const found = fileTypeOf(new Uint8Array(await file.slice(0, FILE_HEAD_BYTES).arrayBuffer()))
  if ('refused' in found) throw new Error(found.refused)
  const q = new URLSearchParams({
    client: client.clientId,
    offerId: details.offerId,
    kind: details.kind,
    number: details.number,
    cents: details.cents === null ? '' : String(details.cents),
  })
  let res: Response
  try {
    res = await fetch(`${base}/api/timesheet-papers/${encodeURIComponent(details.id)}/file?${q}`, {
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

/** On a timesheet's own page: what came with it, and adding one. */
export function TimesheetPapers({ r, paid }: { r: TimesheetRow; paid: boolean }) {
  const storage = useDocumentStorage()
  const t = r.timesheet
  if (!t || r.amountsHidden) return null
  const invoice = invoiceOf(t)
  const receipts = receiptsOf(t)
  const may = (['receipt', 'invoice'] as const).filter((k) => noPaperReason(k, t, paid) === null)
  return (
    <section className="card documents" aria-label="Receipts and invoice">
      <Heading icon="document">Receipts and invoice</Heading>
      {invoice && <InvoiceLine r={r} paid={paid} />}
      {invoice && <PaperRow r={r} p={invoice} name={nameOf(invoice, 0)} paid={paid} />}
      {receipts.map((p, i) => (
        <PaperRow key={p.id} r={r} p={p} name={nameOf(p, i)} paid={paid} />
      ))}
      {!invoice && !receipts.length && (
        <p className="hint">Nothing sent with it yet. They can add both from their own link: receipts now, and the invoice once this is approved.</p>
      )}
      {storage?.files === false ? (
        <p className="hint">{PAPERS_WAIT}</p>
      ) : (
        may.length > 0 && (
          <Fold label={may.length === 2 ? 'Add a receipt or an invoice' : may[0] === 'receipt' ? 'Add a receipt' : 'Add an invoice'}>
            <PaperForm offerId={t.id} kinds={may} replaces={!!invoice} />
          </Fold>
        )
      )}
    </section>
  )
}

function PaperRow({ r, p, name, paid }: { r: TimesheetRow; p: TimesheetPaper; name: string; paid: boolean }) {
  const { run, error } = useAct()
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const whose = r.person?.name ?? 'Someone'
  const came = `${p.via === 'link' ? 'Sent on their link' : 'Added by the office'} ${dayLabel(irishDay(p.at))}`
  return (
    <div className="row doc">
      <div>
        <b>{name}</b>
        <p>{`${fileLabel(p)} · ${came}`}</p>
      </div>
      <div className="actions">
        <button type="button" onClick={() => setOpen(true)} aria-label={`Open ${name}`}>
          Open
        </button>
        {!paid && !removing && (
          <button type="button" className="link quiet" onClick={() => setRemoving(true)} aria-label={`Remove ${name}`}>
            Remove
          </button>
        )}
      </div>
      {open && <Viewer r={r} p={p} name={name} about={[came, fileLabel(p)]} onClose={() => setOpen(false)} />}
      {removing && (
        <Confirm
          question={`Remove ${name} from ${whose}? Its file is deleted too.`}
          yes="Remove it"
          loss
          onYes={() => {
            setRemoving(false)
            void run(() => client.mutate('timesheet.paperRemove', { id: r.offer.id, paper: p.id }))
          }}
          onNo={() => setRemoving(false)}
        />
      )}
      <Refusal error={error} />
    </div>
  )
}

function Viewer({ r, p, name, about, onClose }: { r: TimesheetRow; p: TimesheetPaper; name: string; about: string[]; onClose: () => void }) {
  const whose = r.person?.name ?? 'Someone'
  return (
    <DocumentViewer
      of={whose}
      title={`${name}, ${r.call.project}`}
      about={about}
      load={() => keptFile('timesheet-papers', { id: p.id, title: `${name}, ${r.call.project}`, file: p }, whose)}
      onClose={onClose}
    />
  )
}

/**
 * Where the invoice stands, for whoever pays it: what it's for against what was approved, in amber when the two differ,
 * which is the one to ring about. Paid with none is said plainly: accounts still need it.
 */
export function InvoiceLine({ r, paid, open = false }: { r: TimesheetRow; paid: boolean; open?: boolean }) {
  const [viewing, setViewing] = useState(false)
  const t = r.timesheet
  if (!t || r.amountsHidden) return null
  const invoice = invoiceOf(t)
  if (!invoice) return <p className="hint pay-line">{paid ? 'Paid with no invoice here' : 'No invoice yet'}</p>
  const approved = t.status === 'approved'
  const line = approved ? invoiceLine(t) : `${nameOf(invoice, 0)} for ${euro(invoice.cents ?? 0)}: what was approved is being checked again`
  const differs = !approved || !!invoiceAgainst(t)?.over
  return (
    <>
      <p className={`${differs ? 'warn-line' : 'hint'} pay-line`}>
        {open ? (
          <button type="button" className="link" onClick={() => setViewing(true)}>
            {line}
          </button>
        ) : (
          line
        )}
      </p>
      {viewing && <Viewer r={r} p={invoice} name={nameOf(invoice, 0)} about={[line ?? '', fileLabel(invoice)]} onClose={() => setViewing(false)} />}
    </>
  )
}

function PaperForm({ offerId, kinds, replaces }: { offerId: string; kinds: readonly TimesheetPaperKind[]; replaces: boolean }) {
  const [picked, setKind] = useState<TimesheetPaperKind>(kinds.at(-1)!)
  const kind = kinds.includes(picked) ? picked : kinds[0]!
  const [number, setNumber] = useState('')
  const [total, setTotal] = useState('')
  const [file, setFile] = useState<File | null>(null)
  // A new picker each time one is added, which is how a browser empties it.
  const [round, setRound] = useState(0)
  // The same id until it's taken, so a send whose answer was lost doesn't put the paper there twice.
  const [id, setId] = useState(newId)
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [added, setAdded] = useState('')
  const { run, error, refuse } = useAct()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const typed = parseEuro(total)
    if (kind === 'invoice' && !typed.cents) return refuse(typed.reason ?? 'Put in what the invoice comes to before VAT, in euro.')
    if (!file) return refuse('Choose its file first.')
    const details = timesheetPaperDetails.safeParse({
      id,
      offerId,
      kind,
      number: kind === 'invoice' ? number.trim() : '',
      cents: kind === 'invoice' ? (typed.cents ?? null) : null,
    })
    if (!details.success) return refuse(details.error.issues[0]?.message ?? 'Check the details and try again.')
    setBusy(true)
    const taken = await run(() => sendPaper(details.data, file))
    setBusy(false)
    if (!taken) return
    setAdded(kind === 'invoice' ? 'Invoice added.' : 'Receipt added.')
    setNumber('')
    setTotal('')
    setFile(null)
    setId(newId())
    setRound((n) => n + 1)
  }
  return (
    <form className="grid-form doc-form" onSubmit={submit} aria-label="Add a receipt or an invoice">
      {kinds.length > 1 && (
        <label className="wide">
          What is it
          <select value={kind} onChange={(e) => setKind(e.target.value as TimesheetPaperKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k === 'invoice' ? 'Their invoice' : 'A receipt'}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === 'invoice' && (
        <>
          <label>
            Invoice number <input value={number} onChange={(e) => setNumber(e.target.value)} maxLength={60} autoComplete="off" />
          </label>
          <label>
            Total before VAT € <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} autoComplete="off" />
          </label>
        </>
      )}
      <label className="wide">
        The file
        <input key={round} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <small>
          A PDF, or a photo of it, up to 10 MB. Sending a file needs signal.{kind === 'invoice' && replaces && ' It takes the place of the one there.'}
        </small>
      </label>
      <Refusal error={error} className="wide" />
      <button type="submit" className="wide" disabled={busy} aria-busy={busy}>
        {late ? 'Sending…' : kind === 'invoice' ? 'Add invoice' : 'Add receipt'}
      </button>
      <div aria-live="polite" className="wide">
        {added && <p className="added">{added}</p>}
      </div>
    </form>
  )
}
