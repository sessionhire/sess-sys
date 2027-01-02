import {
  dayDateLabel,
  CERTIFICATE_SOON_DAYS,
  certificateFollows,
  certificateOf,
  dayLabel,
  daysBetween,
  DOCUMENT_KIND_LABELS,
  DOCUMENT_KINDS,
  DOCUMENT_TITLES,
  documentDetails,
  documentFileName,
  FILE_HEAD_BYTES,
  FILE_TOO_BIG,
  FILE_TYPES,
  DOCUMENT_ACCEPT,
  fileLabel,
  FILES_WAIT,
  fileTypeOf,
  MAX_FILE_BYTES,
  newId,
  titleInSentence,
  type DocumentDetails,
  type DocumentKind,
  type DocumentStorage,
  type DocumentView,
  type FileType,
  type PersonView,
} from '@sh/shared'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { markSignedOut } from '../auth.ts'
import { DocumentViewer } from '../DocumentViewer.tsx'
import { Fold } from '../Fold.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import { useAccess } from '../role.ts'
import { ask } from '../server.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday, useView } from '../view.ts'
import { useLate } from '../useLate.ts'

/**
 * A person's documents on the Crew tab (ADR 0029): on their card, each
 * with when it runs out, its file to open, Change and Remove, and the form
 * to add one; and in "Answers to check", one sent from their link for the
 * office to check. The device holds the details; a file goes to the server
 * and comes back from it, so it needs signal.
 */

const base = import.meta.env.VITE_API_BASE ?? ''

/** What the file field takes: the types by name too, for phones that pick by them. */
export const ACCEPT = DOCUMENT_ACCEPT

/** "Fri 23 Oct 2026": a document's day wants its year. */
const dateLabel = (d: string) => dayDateLabel(d)

/** Whether the server can keep files, asked once while the app is open; unknown with no signal. */
let known: DocumentStorage | undefined
let asking: Promise<DocumentStorage | undefined> | undefined
export function useDocumentStorage(): DocumentStorage | undefined {
  const [storage, setStorage] = useState(known)
  useEffect(() => {
    if (known) return
    asking ??= ask<DocumentStorage>('/api/documents/storage')
      .then((s) => (known = s))
      .catch(() => undefined)
      .finally(() => (asking = undefined))
    let live = true
    void asking.then((s) => live && setStorage(s))
    return () => {
      live = false
    }
  }, [])
  return storage
}

/** A failed answer from the server, in its words, or in general ones. */
export async function refusal(res: Response): Promise<Error> {
  if (res.status === 401) {
    markSignedOut()
    return new Error('Signed out.')
  }
  if (res.status === 413) return new Error(FILE_TOO_BIG)
  const { error } = (await res.json().catch(() => ({}))) as { error?: string }
  return new Error(error ?? `The server answered ${res.status}. Try again in a minute.`)
}

/**
 * A file put on a document, with its details, as the request's whole body.
 * Checked here first by the same rules as the server's, its size and its
 * first bytes, so a refusal is said in place with nothing sent.
 */
async function sendFile(details: DocumentDetails, file: File, seen: number) {
  if (file.size > MAX_FILE_BYTES) throw new Error(FILE_TOO_BIG)
  const found = fileTypeOf(new Uint8Array(await file.slice(0, FILE_HEAD_BYTES).arrayBuffer()))
  if ('refused' in found) throw new Error(found.refused)
  const q = new URLSearchParams({ client: client.clientId, personId: details.personId, kind: details.kind, title: details.title, expires: details.expires ?? '', seen: String(seen) })
  let res: Response
  try {
    res = await fetch(`${base}/api/documents/${encodeURIComponent(details.id)}/file?${q}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
      signal: AbortSignal.timeout(120_000),
    })
  } catch {
    // Said as what's kept and what to do, not as a fault (rule 8): the form keeps everything, file and all.
    throw new Error('Not sent: a file needs signal. What you filled in is kept here, so send it again when you have signal.')
  }
  if (!res.ok) throw await refusal(res)
}

/** Where a file is kept: on a person's document, on a venue's, client's or job's, on an item's certificate, or with a vehicle or a timesheet. */
type KeptFrom = 'documents' | 'attachments' | 'item-certificates' | 'vehicle-documents' | 'vehicle-faults' | 'timesheet-papers'

/** A kept file, from the server. */
export async function fetchKept(from: KeptFrom, id: string): Promise<Blob> {
  let res: Response
  try {
    res = await fetch(`${base}/api/${from}/${encodeURIComponent(id)}/file`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
  } catch {
    throw new Error("Couldn't reach the server. A file opens with signal: try again when you have it.")
  }
  if (!res.ok) throw await refusal(res)
  return res.blob()
}

/** The same as a file, named for whose and what it is. */
export async function keptFile(from: KeptFrom, doc: { id: string; title: string; file: { type: FileType } | null }, whose: string): Promise<File> {
  if (!doc.file) throw new Error("There's no file for this document yet.")
  return new File([await fetchKept(from, doc.id)], documentFileName(whose, doc.title, doc.file.type), { type: FILE_TYPES[doc.file.type].mime })
}

/** "Runs out Fri 23 Oct 2026", "Ran out …", or "No expiry", in the tone the certificates use. */
function runsOutLine(runsOut: string | null, today: string): { text: string; tone: '' | 'warn' | 'bad' } {
  if (!runsOut) return { text: 'No expiry', tone: '' }
  if (runsOut < today) return { text: `Ran out ${dateLabel(runsOut)}`, tone: 'bad' }
  return { text: `Runs out ${dateLabel(runsOut)}`, tone: daysBetween(today, runsOut) <= CERTIFICATE_SOON_DAYS ? 'warn' : '' }
}

/** Their documents, on the person's card. */
export function Documents({ person }: { person: PersonView }) {
  const view = useView()
  const storage = useDocumentStorage()
  const docs = view.documents.of(person.id)
  const [changing, setChanging] = useState<string | undefined>()
  // Adding, changing and removing them is crew's (audit finding 9); anyone can open one.
  const mayChange = useAccess().can('crew')
  const hidden = (view.reading.documents ?? 'all') !== 'all' && person.id !== view.reading.personId
  return (
    <section className="card plain documents" role="group" aria-label={`Documents: ${person.name}`}>
      <Heading icon="document">Documents</Heading>
      {/* Other people's documents aren't sent to staff crew or freelancers (ADR 0062): said, so they aren't taken for none. */}
      {hidden ? (
        <p className="hint">Your role doesn't see {person.name}'s documents. The office, directors and heads of department do.</p>
      ) : (
        docs.length === 0 && <p className="hint">None yet: their insurance, and a photo of each certificate's card.</p>
      )}
      {docs.map((d) =>
        changing === d.id && mayChange ? (
          <div key={d.id} className="doc-card">
            <DocumentForm person={person} doc={d} onDone={() => setChanging(undefined)} />
          </div>
        ) : (
          <DocumentLine key={d.id} doc={d} onChange={mayChange ? () => setChanging(d.id) : undefined} />
        )
      )}
      {storage && !storage.files && <p className="hint">{FILES_WAIT}</p>}
      {!person.archived && mayChange && (
        <Fold label="Add document">
          <DocumentForm person={person} />
        </Fold>
      )}
    </section>
  )
}

/** One document: what it is, when it runs out, its file, and Open, Change and Remove; without `onChange`, Open alone. */
function DocumentLine({ doc, onChange }: { doc: DocumentView; onChange?: () => void }) {
  const today = useToday()
  const { run, error } = useAct()
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const when = runsOutLine(doc.runsOut, today)
  const name = doc.person?.name ?? 'Someone'
  const what = `${name}'s ${titleInSentence(doc.title)}`
  // A card of its own, as a venue's documents are (Colly, 27 December 2026): what it is and whether it has run out across the top,
  // Change and Remove under the three dots, and Open at the bottom right.
  return (
    <article className="row doc doc-card">
      <span className="doc-mark" aria-hidden="true">
        <Icon name={doc.file && doc.file.type !== 'pdf' ? 'image' : 'document'} />
      </span>
      <div className="doc-what">
        <b>{doc.title}</b>
        <p>
          {[!when.tone && when.text, doc.file ? fileLabel(doc.file) : 'no file yet', !doc.checkedAt && 'sent from their link, waiting for you to check'].filter(Boolean).join(' · ')}
        </p>
        {(when.tone || doc.pending) && (
          <span className="doc-tags">
            {when.tone && <span className={`pill ${when.tone === 'bad' ? 'bad' : 'pending'} ${when.tone}`}>{when.text}</span>}
            <Pending pending={doc.pending} />
          </span>
        )}
      </div>
      {!removing && onChange && (
        <More
          iconOnly
          label={`More for ${what}`}
          items={[!!doc.checkedAt && { key: 'change', label: 'Change', onChoose: onChange }, { key: 'remove', label: 'Remove', loss: true, onChoose: () => setRemoving(true) }]}
        />
      )}
      <div className="actions">
        {doc.file && (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open ${what}`}>
            Open
          </button>
        )}
      </div>
      {open && <DocumentViewer of={name} title={doc.title} about={[when.text, doc.file && fileLabel(doc.file)]} load={() => keptFile('documents', doc, name)} onClose={() => setOpen(false)} />}
      {removing && (
        <Confirm
          question={`Remove ${name}'s ${titleInSentence(doc.title)}?${doc.file ? ' Its file is deleted too.' : ''}`}
          yes="Remove it"
          loss
          onYes={() => {
            setRemoving(false)
            void run(() => client.mutate('document.remove', { id: doc.id }))
          }}
          onNo={() => setRemoving(false)}
        />
      )}
      <Refusal error={error} />
    </article>
  )
}

/**
 * Adding a document, or changing one: what it is, its title, when it runs
 * out, and a file. With no file it goes through the outbox like any change;
 * with one it goes straight to the server. A certificate's card starts at
 * the certificate's own day and says what saving it does to it.
 */
function DocumentForm({ person, doc, onDone }: { person: PersonView; doc?: DocumentView; onDone?: () => void }) {
  const storage = useDocumentStorage()
  const certDay = (kind: DocumentKind) => {
    const cert = certificateOf(kind)
    return cert ? (person.certificates[cert]?.expires ?? '') : ''
  }
  const blank = { kind: 'insurance' as DocumentKind, title: DOCUMENT_TITLES.insurance, expires: '' }
  const { f, setF, overtaken, seen, reset } = useBoxes('document.save', doc ? { kind: doc.kind, title: doc.title, expires: doc.runsOut ?? '' } : blank, {
    says: { kind: (k) => DOCUMENT_KIND_LABELS[k] },
  })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [added, setAdded] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const { run, error, refuse } = useAct()
  // A new kind brings its own title, unless one has been typed, and a certificate's card its certificate's day.
  const setKind = (kind: DocumentKind) =>
    setF((was) => ({
      kind,
      title: !was.title.trim() || was.title === DOCUMENT_TITLES[was.kind] ? DOCUMENT_TITLES[kind] : was.title,
      expires: certificateOf(kind) ? certDay(kind) : certificateOf(was.kind) ? '' : was.expires,
    }))
  const cert = certificateOf(f.kind)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = documentDetails.safeParse({ id: doc?.id ?? newId(), personId: person.id, kind: f.kind, title: f.title.trim(), expires: f.expires || null })
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Check the details and try again.')
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    setBusy(true)
    const taken = await run(() => (file ? sendFile(parsed.data, file, seen) : client.mutate('document.save', parsed.data, seen)))
    setBusy(false)
    if (!taken) return
    if (doc) return onDone?.()
    setAdded(parsed.data.title)
    reset()
    setFile(null)
    if (picker.current) picker.current.value = ''
  }
  return (
    <form className="grid-form doc-form" onSubmit={submit} aria-label={doc ? `Change ${doc.title}` : `Add a document for ${person.name}`}>
      <label>
        What is it
        <select value={f.kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
          {DOCUMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {DOCUMENT_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Runs out <input type="date" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} />
      </label>
      <label className="wide">
        Title <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Public liability insurance" maxLength={100} />
      </label>
      {cert && <p className="hint wide">Saving it {certificateFollows(person, cert, f.expires || null)}: the certificate on their card holds the date.</p>}
      {storage?.files !== false && (
        <label className="wide">
          {doc?.file ? 'A new file, to replace the one it has' : 'The file'}
          <input ref={picker} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <small>A PDF, or a photo (JPEG, PNG, WebP or HEIC), up to 10 MB. Sending a file needs signal.</small>
        </label>
      )}
      <Refusal error={error} className="wide" />
      <button type="submit" className={doc ? 'primary' : 'wide'} disabled={busy} aria-busy={busy}>
        {late && file ? 'Sending…' : doc ? 'Save' : 'Add document'}
      </button>
      {doc && (
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      )}
      {/* Read out as it changes, as it's there from the form's opening. */}
      <div aria-live="polite" className="wide">
        {added && <p className="added">Added {added}.</p>}
      </div>
    </form>
  )
}

/**
 * One sent from their link, in "Answers to check": what it is and when it
 * runs out, Open, the day to correct, Checked, and Not right. For a
 * certificate's card it says what checking it does to the certificate.
 */
export function DocumentToCheck({ doc }: { doc: DocumentView }) {
  const { run, error, refuse } = useAct()
  const { f, set, overtaken, seen } = useBoxes('document.check', { expires: doc.expires ?? '' })
  const { expires } = f
  const [open, setOpen] = useState(false)
  const [wrong, setWrong] = useState(false)
  const cert = certificateOf(doc.kind)
  const name = doc.person?.name ?? 'Someone'
  const what = titleInSentence(doc.title)
  const saysRunsOut = doc.expires ? `Runs out ${dateLabel(doc.expires)}, they say` : 'No expiry given'
  // Checking it is crew's (audit finding 9): anyone else can open it, and the rest isn't drawn.
  const mayCheck = useAccess().can('crew')
  const check = () => {
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() => client.mutate('document.check', { id: doc.id, expires: expires || null }, seen))
  }
  return (
    <div className="row doc-check">
      <div>
        <b>{name}</b> sent {doc.renews ? 'a renewed' : 'a new'} {what}
        <p>
          {[saysRunsOut, doc.file && fileLabel(doc.file)].filter(Boolean).join(' · ')}
          {cert && doc.person && (
            <>
              <br />
              Checking it {certificateFollows(doc.person, cert, expires || null)}.
            </>
          )}
        </p>
      </div>
      <div className="actions">
        {doc.file && (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open the ${what} ${name} sent`}>
            Open
          </button>
        )}
        {mayCheck && (
          <>
            <label className="field">
              Runs out <input type="date" value={expires} onChange={(e) => set({ expires: e.target.value })} aria-label={`Runs out: the ${what} ${name} sent`} />
            </label>
            {/* Plain like Open and Not right beside it, not the red fill, which is for the one next thing (UX sweep, 6 November 2026, move 1).
                Not quiet: with no edge among edged buttons, the past-tense word read as the answer's state rather than as something to press. */}
            <button type="button" onClick={check} aria-label={`Checked: the ${what} ${name} sent`}>
              Checked
            </button>
          </>
        )}
        {mayCheck && !wrong && (
          <button type="button" onClick={() => setWrong(true)} aria-label={`Not right: the ${what} ${name} sent`}>
            Not right
          </button>
        )}
      </div>
      {open && <DocumentViewer of={name} title={doc.title} about={[saysRunsOut, doc.file && fileLabel(doc.file)]} load={() => keptFile('documents', doc, name)} onClose={() => setOpen(false)} />}
      {wrong && mayCheck && (
        <Confirm
          question={`Remove the ${what} ${name} sent? Its file is deleted, and they aren't told: ask them for the right one yourself.`}
          yes="Remove it"
          loss
          onYes={() => {
            setWrong(false)
            void run(() => client.mutate('document.remove', { id: doc.id }))
          }}
          onNo={() => setWrong(false)}
        />
      )}
      <Refusal error={error} />
    </div>
  )
}
