import { keepFile } from '../files.ts'
import { ownWorkOnly,
  ARRAYCALC_ACCEPT,
  ARRAYCALC_VIEWER,
  arrayCalcTypeOf,
  attachmentKindLabel,
  isArrayCalc,
  plotAdded,
  plotToReplace,
  replacedPlots,
  ATTACHMENT_KINDS_OF,
  ATTACHMENT_TITLES,
  attachmentDetails,
  attachmentFileTypeOf,
  attachmentTitleInSentence,
  CREW_BY_DEFAULT,
  documentFileName,
  drawingOf,
  FILE_HEAD_BYTES,
  fileLabel,
  FILES_WAIT_LINK,
  isFolderLink,
  layoutInWords,
  linkLabel,
  marksInWords,
  mostBytesOf,
  newId,
  onPlan,
  LOADS_AS_TYPED,
  PLAN_3D,
  roomsOf,
  spanLabel,
  STOPPED,
  VENUE_MARK_WORDS,
  type AttachmentDetails,
  type AttachmentKind,
  type AttachmentOwner,
  type AttachmentView,
  type JobView,
  TIME_GROUPS,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { ACCEPT, keptFile, refusal, useDocumentStorage } from '../crew/Documents.tsx'
import { DocumentViewer } from '../DocumentViewer.tsx'
import { Empty } from '../Empty.tsx'
import { Fold } from '../Fold.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { useToday, useView } from '../view.ts'
import { JobStatusPill } from './common.tsx'
import { useLate } from '../useLate.ts'
import { Heading, Icon, type IconName } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import { glideTo } from '../glide.ts'
import { keepPictureThumb, useThumb } from '../thumbs.ts'
import { jobLayoutIn, LAID } from './jobLayout.ts'
import { isGlb, planFile, makePlan } from './plans.ts'
import { planHref } from './VenuePlanScreen.tsx'
import { PhoneScan } from './PhoneScan.tsx'
import { dropScan, type UnsentScan } from '../planShelf.ts'
import { LayoutList } from './VenueLayout.tsx'
import { MarkList } from './VenueMarks.tsx'


/**
 * What a venue's page and a client's page share (ADR 0032), and a job's
 * Show pack tab (ADR 0196): the documents kept on it, each a file, a link to where it's shared, or both, and the
 * jobs there or for them. The details and links work with no signal; a
 * file goes to the server and comes back from it, as a person's documents
 * do (ADR 0029).
 */

const base = import.meta.env.VITE_API_BASE ?? ''

/** What the documents are kept on: a venue or a client, by id and name. */
export interface Owner {
  owner: AttachmentOwner
  id: string
  name: string
}

/** What "Crew can see it" means, for a job's and a venue's (ADR 0196). */
const CREW_SEE: Record<Exclude<AttachmentOwner, 'client'>, string> = {
  job: "On the call sheet of everyone who has said yes to a call on this job. Untick for the office's eyes only.",
  venue: "On the call sheet of everyone who has said yes to a call at this venue. Untick for the office's eyes only.",
}

/** And for a venue's 3D plan (ADR 0330). */
const CREW_SEE_PLAN = "In 3D from the call sheet of everyone who has said yes to a call at this venue, with everything marked on it: rigging points and their load limits, power, doors and the load-in. Untick for the office's eyes only."

/** What the empty list suggests, for each. */
const NONE_YET: Record<AttachmentOwner, string> = {
  job: 'None yet: a stage plot, rigging plot, run sheet, rider or site plan, or a link to where they share them. Those for the crew are on their call sheet.',
  venue: "None yet: the venue's tech spec, floor plan, the building in 3D, power and rigging details, or a link to where they share them.",
  client: 'None yet: their contract, purchase orders, a brief or brand guidelines, or a link to where they share them.',
}

/**
 * A file put on a document, with its details, as the request's whole body.
 * Checked here first by the server's own rules, so a refusal is said in
 * place with nothing sent.
 */
async function sendFile(details: AttachmentDetails, picked: File, seen: number, onNotes: (notes: string[]) => void, venue: string) {
  const file = details.kind === PLAN_3D ? await planOf(picked, venue, onNotes) : picked
  const { most, tooBig } = mostBytesOf(details.kind)
  if (file.size > most) throw new Error(tooBig)
  const found = attachmentFileTypeOf(details.kind, new Uint8Array(await file.slice(0, FILE_HEAD_BYTES).arrayBuffer()), { owner: details.owner, name: picked.name })
  if ('refused' in found) throw new Error(details.kind !== PLAN_3D && BUILDING.test(picked.name) ? BUILDING_GOES(details.owner, venue) : found.refused)
  const q = new URLSearchParams({ client: client.clientId, owner: details.owner, ownerId: details.ownerId, kind: details.kind, title: details.title, link: details.link ?? '', crew: details.crew ? '1' : '0', seen: String(seen) })
  // The one kind of file only its name says (ADR 0342).
  if (isArrayCalc(found.type)) q.set('name', `file.${found.type}`)
  let res: Response
  try {
    res = await fetch(`${base}/api/attachments/${encodeURIComponent(details.id)}/file?${q}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
      // A building is up to four times the size of any other file, over a venue's own signal.
      signal: AbortSignal.timeout(details.kind === PLAN_3D ? 300_000 : 120_000),
    })
  } catch {
    throw new Error("Couldn't reach the server. A file needs signal to send: try again when you have it, or keep a link to it meanwhile.")
  }
  if (!res.ok) throw await refusal(res)
  return file
}

/** The doors a room scan measured, marked on its plan (ADR 0325), so nobody measures them again; said to be the phone's, as it isn't a tape. */
async function markDoors(planId: string, plan: File, scan: UnsentScan): Promise<string[]> {
  const doors = scan.doors.filter((d) => d.width >= 0.4 && d.high >= 1 && d.width < 100 && d.high < 100)
  if (!doors.length) return []
  const { readVenue } = await import('../venue/file')
  const def = readVenue(await plan.arrayBuffer())?.def
  if (!def) return []
  const two = (n: number) => Math.round(n * 100) / 100
  for (const [i, d] of doors.entries())
    await client.mutate('venueMark.save', {
      id: newId(), planId, kind: 'door', name: `${VENUE_MARK_WORDS.door.letter}${i + 1}`, points: [onPlan(def, d)], height: null, loadKg: null, source: '', supply: '',
      width: two(d.width), high: two(d.high), note: BY_PHONE, drawing: drawingOf(def),
    })
  return [`${doors.length === 1 ? 'Its door is' : `Its ${doors.length} doors are`} marked on it, as the phone measured ${doors.length === 1 ? 'it' : 'them'}. Check a tight one with a tape.`]
}
const BY_PHONE = 'Measured by the phone as it scanned. Check with a tape if it is tight.'

/** A drawing, a model or a venue file by its name: what a 3D plan is made from, picked where a PDF or a photo is kept. */
const BUILDING = /\.(dwg|dxf|glb|gltf|venue\.json)$/i
const BUILDING_GOES = (owner: AttachmentOwner, name: string) =>
  owner === 'venue'
    ? `That's a drawing or a model of the building. Choose "3D plan" under What is it, then pick it again.`
    : owner === 'job'
      ? "That's a drawing or a model of a building, which is kept on the venue so the next job there has it. Add it from the venue's line on this card; if there isn't one, set the job's venue first."
      : `That's a drawing or a model of a building, which is kept on the venue's page, under Documents, as a 3D plan. ${name} is a client.`

/** Asked for from a job (the venue's id): the venue's page opens its Add a file on a 3D plan, once. */
const PLAN_ASKED = 'sh.addPlan'
const askPlan = (venueId: string) => {
  try {
    sessionStorage.setItem(PLAN_ASKED, venueId)
  } catch {
    // The page still opens on its documents.
  }
}
const planAsked = (venueId: string) => {
  try {
    return sessionStorage.getItem(PLAN_ASKED) === venueId
  } catch {
    return false
  }
}

/**
 * What the file field takes for a 3D plan (ADRs 0311, 0327). A phone is told nothing: it knows few of these by their
 * endings, and greys out the scan someone just made (ADR 0329). One it can't use is refused in words either way.
 */
const PLAN_ACCEPT = matchMedia('(pointer: coarse)').matches ? undefined : '.dwg,.dxf,.glb,.gltf,.json'

/** The venue file for a drawing, a model or a venue file picked, made on this device; what it can't read, it says what to do about. */
async function planOf(picked: File, venue: string, onNotes: (notes: string[]) => void): Promise<File> {
  const { file, notes } = await makePlan(picked, venue)
  const model = isGlb(file)
  // One that can't be drawn is refused now, not when someone goes to look at it.
  if (model) await (await import('../venue/draw')).readModel(file)
  onNotes(notes)
  return new File([file], `plan.${model ? 'glb' : 'venue.json'}`)
}

/**
 * What the file field takes for anything else. A job's takes an ArrayCalc file too (ADR 0342), which makes it a rigging plot; for
 * one of those a phone is told nothing, as it knows neither ending and would grey the file out.
 */
const acceptFor = (owner: AttachmentOwner, kind: AttachmentKind) =>
  owner !== 'job' ? ACCEPT : matchMedia('(pointer: coarse)').matches ? (kind === 'rigging' ? undefined : ACCEPT) : `${ACCEPT},${ARRAYCALC_ACCEPT}`

/** A document just added here: which, what it's called, and anything its file had to say. */
interface Added {
  id: string
  title: string
  notes: string[]
}

/** The mark at the start of a document's line, so a plan, a picture, a file and a link are told apart before a word is read. */
const markOf = (doc: AttachmentView): IconName => (doc.kind === PLAN_3D ? 'venue' : doc.file ? (doc.file.type === 'pdf' || isArrayCalc(doc.file.type) ? 'document' : 'image') : 'link')

/** The documents card on a venue's, client's or job's page; `hint` says where those for the crew go. */
export function Attachments({ owner, hint, venues, job }: { owner: Owner; hint?: string; /** A job's venues, whose 3D plans are shown with its own documents. */ venues?: readonly { id: string; name: string }[]; /** The job itself, laid out in them. */ job?: JobView }) {
  const view = useView()
  const docs = view.attachments.of(owner.owner, owner.id)
  const storage = useDocumentStorage()
  const [changing, setChanging] = useState<string | undefined>()
  // What was just added: its form is put away and the page goes to its line, so it's seen where it now is (design review, 27 December 2026).
  const [added, setAdded] = useState<Added>()
  const [shut, setShut] = useState(0)
  const onAdded = (a: Added) => {
    setAdded(a)
    setShut((n) => n + 1)
  }
  // A rigging plot another has taken the place of (ADR 0342) is out of the crew's way, and kept for the office.
  const replaced = replacedPlots(docs)
  const { role } = useAccess()
  const lookOnly = ownWorkOnly(role) || role === 'freelancer'
  const earlier = lookOnly ? [] : docs.filter((d) => replaced.has(d.id))
  const line = (d: AttachmentView) =>
    changing === d.id && mayChange ? (
      <div key={d.id} className="doc-card">
        <AttachmentForm owner={owner} doc={d} onDone={() => setChanging(undefined)} />
      </div>
    ) : (
      <AttachmentLine key={d.id} owner={owner} doc={d} onChange={mayChange ? () => setChanging(d.id) : undefined} by={replaced.get(d.id)} />
    )
  const list = useRef<HTMLElement>(null)
  const there = !!added && docs.some((d) => d.id === added.id)
  useEffect(() => {
    const line = there && added ? list.current?.querySelector<HTMLElement>(`[data-doc="${CSS.escape(added.id)}"]`) : null
    if (line) glideTo(line, { block: 'nearest', mark: line })
  }, [there, added])
  // Sent here from a job to add this venue's 3D plan: the form is open on it.
  const [plan] = useState(() => owner.owner === 'venue' && planAsked(owner.id))
  // Once: the next visit is only a visit.
  useEffect(() => {
    if (plan) sessionStorage.removeItem(PLAN_ASKED)
  }, [plan])
  // A venue's and a client's documents are the jobs' to change (audit finding 9); anyone can open one.
  const mayChange = useAccess().can('jobs')
  return (
    <section className="card plain documents" aria-label="Documents" ref={list}>
      <Heading icon="document">Documents</Heading>
      {mayChange && (
        // A file and a link are each their own way in, side by side, so a Google Drive folder isn't a field found under a
        // form for a file (Colly, 30 November 2026). Above the list, so they're in one place however long it gets.
        <div className="doc-adds">
          {storage?.files !== false && (
            <Fold label="Add a file" opened={plan ? 1 : undefined} shut={shut}>
              <AttachmentForm owner={owner} as="file" start={plan ? PLAN_3D : undefined} onAdded={onAdded} />
            </Fold>
          )}
          <Fold label="Add a link" shut={shut}>
            <AttachmentForm owner={owner} as="link" onAdded={onAdded} />
          </Fold>
          {/* What was just added, said here once its form has gone, and its line below is gone to. */}
          <div aria-live="polite" className="doc-added">
            {added && <p className="added">Added {added.title}.</p>}
            {added?.notes.map((n) => (
              <p key={n} className="hint">
                {n}
              </p>
            ))}
          </div>
        </div>
      )}
      {hint && docs.length > 0 && <p className="hint">{hint}</p>}
      {docs.length === 0 && <Empty>{NONE_YET[owner.owner]}</Empty>}
      {venues?.map((v) => <VenuePlans key={v.id} venue={v} job={job} mayAdd={mayChange && storage?.files !== false} />)}
      {docs.filter((d) => !replaced.has(d.id)).map(line)}
      {earlier.length > 0 && <Fold label={earlier.length === 1 ? 'An earlier rigging plot' : `${earlier.length} earlier rigging plots`}>{earlier.map(line)}</Fold>}
      {storage && !storage.files && <p className="hint">{FILES_WAIT_LINK}</p>}
    </section>
  )
}

/**
 * A venue's building on a job's documents (Colly, 27 December 2026): it's kept on the venue (ADR 0311), and a job is where
 * people stand when they want it. Seen in 3D here with the job laid out in it; changed, marked and added on the venue's page,
 * which the line leads to. Each room or level is a plan of its own, so with more than one the job says which it's in (ADR 0335).
 */
function VenuePlans({ venue, mayAdd, job }: { venue: { id: string; name: string }; mayAdd: boolean; job: JobView | undefined }) {
  const view = useView()
  const mayChange = useAccess().can('jobs')
  const { run, error } = useAct()
  const plans = view.attachments
    .of('venue', venue.id)
    .filter((d) => d.kind === PLAN_3D)
  const href = `#jobs/venues/${encodeURIComponent(venue.id)}/documents`
  if (plans.length === 0)
    return (
      <div className="row doc doc-card venue-plan">
        <div>
          <b>{venue.name} in 3D</b>
          <p>No 3D plan yet. It's kept on the venue, so every job there has it.</p>
        </div>
        {mayAdd && (
          <div className="actions">
            <a className="button" href={href} onClick={() => askPlan(venue.id)} aria-label={`Add a 3D plan of ${venue.name}, on its page`}>
              Add a 3D plan
            </a>
          </div>
        )}
      </div>
    )
  const inRooms = job ? view.venueLayout.rooms(job.id) : []
  const { rooms, others } = roomsOf(plans, inRooms)
  const said = new Map(inRooms.map((r) => [r.planId, r.id]))
  const line = (d: AttachmentView) => <AttachmentLine key={d.id} owner={{ owner: 'venue', id: venue.id, name: venue.name }} doc={d} of={venue.name} job={job} />
  return (
    <>
      {job && mayChange && plans.length > 1 && (
        <div className="venue-rooms">
          <p id={`rooms-${venue.id}`}>
            <b>Which room is it in?</b> {others.length ? '' : `Crew see all ${plans.length} until you say.`}
          </p>
          <div className="filters" role="group" aria-labelledby={`rooms-${venue.id}`}>
            {plans.map((d) => {
              const on = said.has(d.id)
              const id = said.get(d.id)
              // One with something laid out in it is in, whatever's said: taking that out is what takes the room out.
              const kept = view.venueLayout.of(job.id, d.id).length
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={on}
                  disabled={on && kept > 0}
                  title={on && kept > 0 ? `${layoutInWords(view.venueLayout.of(job.id, d.id))} laid out in it` : undefined}
                  onClick={() => void run(() => (id ? client.mutate('jobRoom.remove', { id, projectId: job.id }) : client.mutate('jobRoom.add', { id: newId(), projectId: job.id, planId: d.id })))}
                >
                  {d.title}
                </button>
              )
            })}
          </div>
          <Refusal error={error} />
        </div>
      )}
      {rooms.map(line)}
      {others.length > 0 && <Fold label={others.length === 1 ? `The venue's other room` : `The venue's ${others.length} other rooms`}>{others.map(line)}</Fold>}
      <p className="hint venue-plan-where">
        Kept on <a href={href}>{venue.name}'s page</a>, where it's changed and marked.
      </p>
    </>
  )
}

/** One document: what it is, its file or where its link goes, and Open, Change and Remove; without `onChange`, Open alone. */
function AttachmentLine({ owner, doc, onChange, of, job, by }: { owner: Owner; doc: AttachmentView; onChange?: () => void; /** Whose it is, said with its title where it's shown among another's documents. */ of?: string; /** The job it's looked at from. */ job?: JobView | undefined; /** The rigging plot that took its place (ADR 0342). */ by?: AttachmentView | undefined }) {
  const today = useToday()
  const { run, error } = useAct()
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const what = `${owner.name}'s ${attachmentTitleInSentence(doc.title)}`
  // A 3D plan is looked at here, under its line (ADR 0311); its file is saved to open elsewhere.
  const plan = doc.kind === PLAN_3D
  // Crew look at a plan and what's marked on it (ADR 0330); its file is for whoever keeps plans right and uses them in the other apps.
  const { role } = useAccess()
  const lookOnly = ownWorkOnly(role) || role === 'freelancer'
  const [open, setOpen] = useState(false)
  const load = async () => {
    if (plan) return planFile(doc, owner.name)
    const file = await keptFile('attachments', doc, owner.name)
    // Opened once, a photo or a drawing has its own small picture on its line from then on.
    if (doc.file) void keepPictureThumb(doc.id, doc.file.at, file)
    return file
  }
  const download = async () => {
    setSaving(true)
    await run(async () => keepFile(await load()))
    setSaving(false)
  }
  const thumb = useThumb(doc.id, doc.file?.at)
  const view = useView()
  const marks = view.venueMarks.of(doc.id)
  const mayLay = useAccess().can('jobs')
  // Kept until something in the app changes, so a letter typed in the form doesn't draw it all again.
  const layout = useMemo(() => (plan && job ? jobLayoutIn(view, job, doc.id, mayLay) : undefined), [plan, job, view, doc.id, mayLay])
  // Opened from a job by someone who lays jobs out, its page is where that's done.
  const laysOut = !!layout && mayLay && !!doc.file
  const arrayCalc = isArrayCalc(doc.file?.type)
  const sees = by ? 'Crew see a newer one' : owner.owner !== 'client' ? (doc.crew ? 'Crew see it' : 'Office only') : undefined
  // Each document is a card of its own (Colly, 27 December 2026): its picture, what it is and who sees it across the top, what's
  // in it under that, and the one thing done with it the card's width, where a thumb finds it.
  return (
    <article className="row doc doc-card" data-doc={doc.id}>
      <span className="doc-mark" aria-hidden="true">
        {thumb ? <img src={thumb} alt="" /> : <Icon name={markOf(doc)} />}
      </span>
      <div className="doc-what">
        <b>{of ? `${of}: ${doc.title}` : doc.title}</b>
        <p>
          {/* Its kind, unless its title already says it. */}
          {[(doc.kind === 'folder' && doc.link) || attachmentKindLabel(doc.kind, doc.owner).toLowerCase() === doc.title.trim().toLowerCase() ? undefined : attachmentKindLabel(doc.kind, doc.owner), doc.file && fileLabel(doc.file), doc.link && linkLabel(doc.link), plotAdded(doc, today)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {(sees || doc.pending) && (
          <span className="doc-tags">
            {sees && <span className="pill confirmed">{sees}</span>}
            <Pending pending={doc.pending} />
          </span>
        )}
      </div>
      {/* What's done to it a few times a year, and what loses it, are one press further (ADR 0239; design review, 27 December 2026).
          A plan's file is downloaded to open elsewhere: "Save file" read as saving work nobody had done. */}
      {!removing && (
        <More
          iconOnly
          label={`More for ${what}`}
          items={[
            onChange && { key: 'change', label: 'Change', onChoose: onChange },
            !!doc.file && plan && !lookOnly && { key: 'download', label: 'Download the file', onChoose: () => void run(async () => keepFile(await load())) },
            onChange && { key: 'remove', label: 'Remove', loss: true, onChoose: () => setRemoving(true) },
          ]}
        />
      )}
      {/* From a job this is where it's laid out, which "See in 3D" didn't say: the words promised a look (audit of 1 January 2027). */}
      {laysOut && layout!.items.length === 0 && <p className="hint">Nothing of {job!.name} is laid out in it yet.</p>}
      {layout && layout.items.length > 0 && (
        <Fold label={LAID(layout.items)}>
          <div className="venue-marks">
            <LayoutList items={layout.items} marks={marks} />
            <p className="hint">{mayLay ? 'Lay it out in 3D to see where each goes, and to add or change them.' : 'See it in 3D for where each goes.'}</p>
          </div>
        </Fold>
      )}
      {/* In words, so it's read with no signal and no 3D (ADR 0325). */}
      {marks.length > 0 && (
        <Fold label={`Marked on it: ${marksInWords(marks)}`}>
          <div className="venue-marks">
            <MarkList marks={marks} forCrew={lookOnly} />
            <p className="hint">{LOADS_AS_TYPED} See it in 3D for where each is{onChange ? ', and to add or change them' : ''}.</p>
          </div>
        </Fold>
      )}
      {arrayCalc && !by && <ViewerHint />}
      <div className="actions">
        {/* A plan has a page of its own (design review, 27 December 2026, step 4): the building, what's marked on it and how it
            looks were a page's worth, opened between two lines of a list. */}
        {doc.file && plan && (
          <a className="button" href={planHref(owner.id, doc.id, job?.id)} aria-label={`See ${what}${laysOut ? `, and lay ${job!.name} out in it` : ''}`}>
            {laysOut ? 'Lay it out in 3D' : 'See in 3D'}
          </a>
        )}
        {/* Only d&b's app opens one (ADR 0342), so it's handed to the phone, or saved on a desk. */}
        {doc.file && arrayCalc && (
          <button type="button" disabled={saving} aria-busy={saving} onClick={() => void download()} aria-label={`Download ${what}, an ArrayCalc file`}>
            Download
          </button>
        )}
        {doc.file && !plan && !arrayCalc && (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open ${what}`}>
            Open
          </button>
        )}
        {doc.link && (
          <a className="button" href={doc.link} target="_blank" rel="noreferrer noopener" aria-label={`Open the link to ${what}`}>
            {doc.file ? 'Link' : 'Open the link'}
          </a>
        )}
      </div>
      {open && <DocumentViewer of={owner.name} title={doc.title} about={[doc.file && fileLabel(doc.file)]} load={load} onClose={() => setOpen(false)} />}
      {removing && (
        <Confirm
          question={`Remove ${what}?${doc.file ? ' Its file is deleted too' : ''}${marks.length ? `, and so is what's marked on it: ${marksInWords(marks)}.` : doc.file ? '.' : ''}`}
          yes="Remove it"
          loss
          onYes={() => {
            setRemoving(false)
            void run(() => client.mutate('attachment.remove', { id: doc.id }))
          }}
          onNo={() => setRemoving(false)}
        />
      )}
      <Refusal error={error} />
    </article>
  )
}

/** What opens an ArrayCalc file (ADR 0342), and where a phone gets it. */
const ViewerHint = () => (
  <p className="hint">
    Opens in {ARRAYCALC_VIEWER.name}, d&amp;b's free app for{' '}
    <a href={ARRAYCALC_VIEWER.iphone} target="_blank" rel="noreferrer noopener">
      iPhone
    </a>{' '}
    and{' '}
    <a href={ARRAYCALC_VIEWER.android} target="_blank" rel="noreferrer noopener">
      Android
    </a>
    . The call sheet tells crew the same.
  </p>
)

/** What a link can be on its way in: anything on the web, Google Drive's files and folders the usual. */
const LINK_HINT: Record<AttachmentOwner, string> = {
  job: "A Google Drive file or folder, a Dropbox, or any web page. Crew open it with their own account, so share it in Drive as Anyone with the link.",
  venue: "A Google Drive file or folder, a Dropbox, or any web page. Crew open it with their own account, so share it in Drive as Anyone with the link.",
  client: 'A Google Drive file or folder, a Dropbox, or any web page.',
}

/**
 * Adding a document, or changing one. Added as a file (`as="file"`): what it is, its title and the file. Added as a link
 * (`as="link"`): the link first, then what it is and its title, a shared folder offered first. Changed: all of it, as a
 * document can have both. A link alone goes through the outbox like any change, so it works with no signal; a file goes
 * straight to the server.
 */
function AttachmentForm({ owner, doc, onDone, as, start, onAdded }: { owner: Owner; doc?: AttachmentView; onDone?: () => void; as?: 'file' | 'link'; /** The kind a new one opens on, where it was asked for by kind. */ start?: AttachmentKind; /** A new one was added: the card says so by its line, and this form is put away. */ onAdded?: (added: Added) => void }) {
  const storage = useDocumentStorage()
  // A 3D plan is only ever a file of its own type, so neither it nor another document turns into the other (ADR 0311).
  const kept = useView().attachments.of(owner.owner, owner.id).filter((d) => d.kind === PLAN_3D && d.id !== doc?.id)
  // One just added here counts as a room before its change is back from the server, so the next isn't given its name.
  const [fresh, setFresh] = useState<{ id: string; title: string }>()
  const back = !!fresh && kept.some((d) => d.id === fresh.id)
  useEffect(() => {
    if (back) setFresh(undefined)
  }, [back])
  const rooms: readonly { id: string; title: string }[] = fresh && !back ? [...kept, fresh] : kept
  const all: readonly AttachmentKind[] = doc?.kind === PLAN_3D ? [PLAN_3D] : isArrayCalc(doc?.file?.type) ? ['rigging'] : ATTACHMENT_KINDS_OF[owner.owner].filter((k) => as === 'file' || k !== PLAN_3D)
  // A file is never a folder; a link is most often one, so it's offered first.
  const kinds: readonly AttachmentKind[] =
    as === 'file' ? all.filter((k) => k !== 'folder') : as === 'link' ? ['folder', ...all.filter((k) => k !== 'folder')] : all
  const first = start && kinds.includes(start) ? start : kinds[0]!
  const showLink = as !== 'file' && doc?.kind !== PLAN_3D
  const showFile = as !== 'link' && storage?.files !== false
  // A venue's second plan is another room or level, which its own name tells apart (ADR 0335).
  const titleOf = (kind: AttachmentKind) => (kind === PLAN_3D && rooms.length ? '' : ATTACHMENT_TITLES[kind])
  const blank = { kind: first, title: titleOf(first), link: '', crew: CREW_BY_DEFAULT[owner.owner] }
  const { f, setF, overtaken, seen, reset } = useBoxes('attachment.save', doc ? { kind: doc.kind, title: doc.title, link: doc.link ?? '', crew: doc.crew } : blank, {
    says: { kind: (k) => attachmentKindLabel(k, owner.owner) },
  })
  const [file, setFile] = useState<File | null>(null)
  const [scan, setScan] = useState<UnsentScan>()
  const useScan = (s: UnsentScan | undefined) => {
    setScan(s)
    setFile(s?.file ?? null)
    if (picker.current) picker.current.value = ''
  }
  const [busy, setBusy] = useState(false)
  const late = useLate(busy)
  const [added, setAdded] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const plan = f.kind === PLAN_3D
  const rigging = owner.owner === 'job' && f.kind === 'rigging'
  const picker = useRef<HTMLInputElement>(null)
  const { run, error, refuse } = useAct()
  // The usual title was filled in while there was no other room; now there is one, so it's to be said.
  const second = plan && !doc && rooms.length > 0
  useEffect(() => {
    if (second) setF((was) => (was.title === ATTACHMENT_TITLES[PLAN_3D] ? { ...was, title: '' } : was))
    // Only as it becomes a second one: what's typed after is theirs.
  }, [second]) // eslint-disable-line react-hooks/exhaustive-deps
  // A new kind brings its own title, unless one has been typed.
  const setKind = (kind: AttachmentKind) => {
    // A PDF picked for one kind is no use as a 3D plan, nor the other way: its field starts afresh, so what was picked goes.
    if ((kind === PLAN_3D) !== plan) {
      setFile(null)
      setScan(undefined)
    }
    setF((was) => ({ ...was, kind, title: !was.title.trim() || was.title === ATTACHMENT_TITLES[was.kind] ? titleOf(kind) : was.title }))
  }
  // A link pasted while the kind and title are still as they started says what it is: a folder's is a shared folder, and
  // a single file's isn't one, so a Drive file isn't kept as a folder by default.
  const setLink = (link: string) =>
    setF((was) => {
      const untouched = !doc && (!was.title.trim() || was.title === ATTACHMENT_TITLES[was.kind])
      if (!untouched || !kinds.includes('folder') || !/^https?:\/\/\S+\.\S+\//.test(link.trim())) return { ...was, link }
      if (isFolderLink(link.trim())) return { ...was, link, kind: 'folder', title: ATTACHMENT_TITLES.folder }
      if (was.kind === 'folder') return { ...was, link, kind: 'other', title: '' }
      return { ...was, link }
    })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (plan && !doc && rooms.length) {
      const name = f.title.trim().toLowerCase()
      if (!name) return refuse(`Say which room or level it is: ${owner.name} has ${rooms.map((r) => r.title).join(', ')} already.`)
      if (rooms.some((r) => r.title.trim().toLowerCase() === name)) return refuse(`${owner.name} has a plan called ${f.title.trim()} already. Call this one something else, or put its file on that one with Change.`)
    }
    const parsed = attachmentDetails.safeParse({ id: doc?.id ?? newId(), owner: owner.owner, ownerId: owner.id, kind: f.kind, title: f.title.trim(), link: f.link.trim() || null, crew: f.crew })
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Check the details and try again.')
    if (!file && !parsed.data.link && !doc?.file)
      return refuse(
        as === 'link'
          ? 'Paste the link to it, starting https://.'
          : as === 'file'
            ? 'Choose its file.'
            : storage?.files === false
              ? 'Add the link to it: files wait on the storage being set up.'
              : 'Add the link to it, or choose its file.'
      )
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    setNotes([])
    setBusy(true)
    let said: string[] = []
    const note = (notes: string[]) => {
      said = notes
      setNotes(notes)
    }
    const taken = await run(async () => {
      if (!file) return client.mutate('attachment.save', parsed.data, seen)
      const sent = await sendFile(parsed.data, file, seen, note, owner.name)
      if (!scan) return
      void dropScan(owner.id)
      // A plan that had a file before has its own marks, which are kept as they are.
      if (!doc) note(await markDoors(parsed.data.id, sent, scan))
    })
    setBusy(false)
    if (!taken) return
    if (doc) return onDone?.()
    if (onAdded) {
      onAdded({ id: parsed.data.id, title: parsed.data.title, notes: said })
      setNotes([])
    } else setAdded(parsed.data.title)
    if (plan) setFresh({ id: parsed.data.id, title: parsed.data.title })
    reset()
    setFile(null)
    setScan(undefined)
    if (picker.current) picker.current.value = ''
  }
  // Said before it's added: the same title takes the place of the one there, and another stage or hang needs its own (ADR 0342).
  const now = useToday()
  const there = useView().attachments.of(owner.owner, owner.id)
  const taken = rigging && f.crew && (file || !doc) ? plotToReplace(there, { id: doc?.id, title: f.title, arrayCalc: !!arrayCalcTypeOf(file?.name) }) : undefined
  const linkField = (
    <label className="wide">
      Link{' '}
      <input type="url" inputMode="url" value={f.link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/…" />
      <small>{as === 'link' ? LINK_HINT[owner.owner] : 'A Google Drive file or folder, a Dropbox or any web page. Works with no signal.'}</small>
    </label>
  )
  return (
    <form
      className="grid-form doc-form"
      onSubmit={submit}
      aria-label={doc ? `Change ${doc.title}` : as === 'link' ? `Add a link for ${owner.name}` : `Add a file for ${owner.name}`}
    >
      {as === 'link' && linkField}
      <label>
        What is it
        <select value={f.kind} onChange={(e) => setKind(e.target.value as AttachmentKind)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {attachmentKindLabel(k, owner.owner)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {plan ? 'Which room or level' : 'Title'} <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={100} placeholder={plan && rooms.length ? 'Balcony' : undefined} />
      </label>
      {showLink && as !== 'link' && linkField}
      {showFile && plan && <PhoneScan venueId={owner.id} using={scan} onScan={useScan} />}
      {showFile && !(plan && scan) && (
        <label className="wide">
          {doc?.file ? 'A new file, to replace the one it has' : as === 'file' ? 'The file' : 'Or the file'}
          <input ref={picker} type="file" key={plan ? 'plan' : 'other'} accept={plan ? PLAN_ACCEPT : acceptFor(owner.owner, f.kind)} onChange={(e) => {
              const picked = e.target.files?.[0] ?? null
              setScan(undefined)
              setFile(picked)
              // An ArrayCalc file is only ever a rigging plot, so picking one says what it is.
              if (owner.owner === 'job' && f.kind !== 'rigging' && arrayCalcTypeOf(picked?.name)) setKind('rigging')
            }} />
          <small>
            {plan
              ? `A floor plan as a DWG or DXF, a model or a phone scan as a GLB, or a venue file saved from Pixel Map Maker or Throw Calc. No drawing? Which way is best says how to scan it.${doc?.file ? ' The file it has now is kept, so you can go back to it.' : ''} Sending a file needs signal.`
              : rigging
                ? 'The PDF, or the file from ArrayCalc (.dbev or .dbpr), up to 10 MB. Add both if you have them: crew read the PDF anywhere, and open the ArrayCalc file in d&b\'s free app. Sending a file needs signal.'
                : `A PDF, or a photo (JPEG, PNG, WebP or HEIC), up to 10 MB. Sending a file needs signal.${owner.owner === 'job' ? " A drawing or a 3D model of the building goes on its venue, as a 3D plan." : ''}`}
          </small>
        </label>
      )}
      {owner.owner !== 'client' && (
        <label className="wide tick">
          <input type="checkbox" checked={f.crew} onChange={(e) => setF({ ...f, crew: e.target.checked })} />
          <span>
            Crew can see it
            <small>{plan ? CREW_SEE_PLAN : CREW_SEE[owner.owner]}</small>
          </span>
        </label>
      )}
      {taken && (
        <p className="hint wide">
          Crew will see this one in place of {taken.title}, {plotAdded(taken, now)}. For another stage or hang, give it its own title.
        </p>
      )}
      <Refusal error={error} className="wide" />
      <button type="submit" className={doc ? 'primary' : 'wide'} disabled={busy} aria-busy={busy}>
        {late && file ? (plan ? 'Making it ready…' : 'Sending…') : doc ? 'Save document' : as === 'link' ? 'Add link' : 'Add file'}
      </button>
      {doc && (
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      )}
      <div aria-live="polite" className="wide">
        {added && <p className="added">Added {added}.</p>}
        {notes.map((n) => (
          <p key={n} className="hint">
            {n}
          </p>
        ))}
      </div>
    </form>
  )
}

/** The jobs at a venue or for a client: coming up first, soonest first, then the rest, newest first, each opening the job. */
export function JobsCard({ jobs, title, client: showClient }: { jobs: readonly JobView[]; title: string; client?: boolean }) {
  const today = useToday()
  // Coming up, then what's been, newest first, then what isn't going ahead; each under its own heading, and a date far from today
  // with its year, so last year's job isn't read as next year's (audit, 5 November 2026, finding 84).
  const ahead = (j: JobView) => !j.span || j.span.end >= today
  const coming = jobs.filter((j) => !STOPPED.includes(j.status) && ahead(j))
  const before = jobs.filter((j) => !ahead(j)).reverse()
  const stopped = jobs.filter((j) => STOPPED.includes(j.status) && ahead(j))
  const groups = (
    [
      [TIME_GROUPS.coming, coming],
      [TIME_GROUPS.past, before],
      [TIME_GROUPS.stopped, stopped],
    ] as const
  ).filter(([, list]) => list.length > 0)
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      {jobs.length === 0 && <Empty>No jobs yet.</Empty>}
      {groups.map(([heading, list]) => (
        <div key={heading} className="job-group">
          {groups.length > 1 && <h3 className="group">{heading}</h3>}
          <ul className="job-list">
            {list.map((j) => (
              <li key={j.id}>
                <a className="job-row" href={`#jobs/${j.id}`}>
                  <div>
                    <b>{j.name}</b>
                    <p>{[showClient ? j.client?.name : j.venue?.name, j.span ? spanLabel(j.span, today) : 'No dates yet'].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="side">
                    <JobStatusPill status={j.status} pending={j.pending} />
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
