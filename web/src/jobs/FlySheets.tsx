import {
  asIssued,
  boxSaid,
  contentOf,
  copied,
  hangInWords,
  issuedRows,
  limitFaults,
  makerSaid,
  MOST_FLY_POINTS,
  MOST_FLY_SHEETS,
  MOST_IN_AN_ARRAY,
  namesInWords,
  neededToIssue,
  newestPlot,
  newId,
  notGiven,
  notOpened,
  numberTyped,
  otherSide,
  flyReaders,
  PA_BOX_KEYS,
  PA_BOXES,
  paBoxesIn,
  plotAdded,
  plural,
  rowsOf,
  shownName,
  ticksThatCount,
  toTick,
  type AttachmentView,
  type CommandInput,
  type FlyContent,
  type FlySheetView,
  type JobView,
  type PaBoxKey,
  type View,
} from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Empty } from '../Empty.tsx'
import { Heading } from '../Icon.tsx'
import { LeftTyped } from '../LeftTyped.tsx'
import { usePrintSheet } from '../printing.ts'
import { useAccess } from '../role.ts'
import { Pending, StatusPill } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { hasKept } from '../typed.ts'
import { UnitBox } from '../UnitBox.tsx'
import { FlyLines, FlyPaper, FlyRead, issuedSaid } from './FlyRows.tsx'

/**
 * A job's fly sheets (ADR 0390): one a PA hang, typed in from the design, checked against it by whoever issues it with
 * their name, and then on the call sheet of everyone booked. Nothing on one is worked out here, and what wasn't given is
 * said as not given.
 *
 * Shown where there's a sheet, or something to make one from: line array boxes on the kit, or a rigging plot. `reading` is
 * the call sheet's page, where they're read and ticked and not made.
 */
export function FlySheetsCard({ view, job, reading = false }: { view: View; job: JobView; reading?: boolean }) {
  const may = useAccess().can('jobs') && !reading
  const sheets = view.flySheets.of(job.id).filter((s) => may || s.issued)
  const kit = paBoxesIn((view.kit.byJob.get(job.id) ?? []).map((l) => ({ name: shownName(l.model) ?? '', qty: l.qty })))
  const plot = newestPlot(view.attachments.of('job', job.id))
  const [adding, setAdding] = useState<{ id: string; from?: FlyContent } | undefined>(() => (may && hasKept(formKey(job.id)) ? { id: newId() } : undefined))
  const [paper, setPaper] = useState('')
  const { printing, press } = usePrintSheet()
  if (!sheets.length && !(may && (kit.length || plot))) return null
  const onPaper = printing && sheets.find((s) => s.id === paper)
  const start = (): FlyContent => ({ name: '', design: plot ? `${plot.plot.title}, ${plotAdded(plot.plot)}` : '', ...boxesFrom(kit[0]), frame: '', frameAngle: null, top: null, bottom: null, weightKg: null, points: [], note: '' })
  return (
    <section className="card fly-sheets" aria-label="Fly sheets">
      <Heading icon="rigging">Fly sheets</Heading>
      <p className="hint">
        {may
          ? 'For the crew who fly the PA: each box from the top down with its angle, typed in from the design. Once issued, a sheet is on the call sheet of everyone who has said yes to a call on this job, and is kept on their phones for no signal.'
          : 'Each PA hang from the top down, as it was checked and issued. Tick a line as it is done, and everyone on the hang sees it.'}
      </p>
      {sheets.map((s) => (
        <SheetRow
          key={s.id}
          view={view}
          job={job}
          sheet={s}
          may={may}
          plot={plot}
          onCopy={sheets.length < MOST_FLY_SHEETS ? () => setAdding({ id: newId(), from: copied(contentOf(s), otherSide(s.name)) }) : undefined}
          onPrint={() => {
            setPaper(s.id)
            void press()
          }}
        />
      ))}
      {!sheets.length && !adding && <Empty>{`No fly sheets yet.${plot ? '' : ' Put the rigging plot on the job first, and type it in from that.'}`}</Empty>}
      {adding ? (
        <FlyForm key={adding.id} jobId={job.id} id={adding.id} was={adding.from ?? start()} copy={!!adding.from} onDone={() => setAdding(undefined)} />
      ) : (
        may &&
        sheets.length < MOST_FLY_SHEETS && (
          <div className="actions">
            <button type="button" onClick={() => setAdding({ id: newId() })}>
              Add a fly sheet
            </button>
          </div>
        )
      )}
      {onPaper && createPortal(<FlyPaper view={view} job={job.name} sheet={onPaper} />, document.body)}
    </section>
  )
}

const formKey = (jobId: string) => `fly-new ${jobId}`

/** The family on the kit, one box of it: how many go in this hang is the design's to say. */
const boxesFrom = (kit: { box: PaBoxKey } | undefined): Pick<FlyContent, 'box' | 'boxes' | 'splays'> => {
  const box = kit?.box ?? 'J'
  return { box, boxes: [PA_BOXES[box].versions[0].name], splays: [] }
}

function SheetRow({
  view,
  job,
  sheet: s,
  may,
  plot,
  onCopy,
  onPrint,
}: {
  view: View
  job: JobView
  sheet: FlySheetView
  may: boolean
  plot: { plot: AttachmentView; at: string } | undefined
  onCopy: (() => void) | undefined
  onPrint: () => void
}) {
  const [doing, setDoing] = useState<'changing' | 'issuing' | 'removing' | undefined>(() => (may && hasKept(`fly ${s.id}`) ? 'changing' : undefined))
  const [open, setOpen] = useState(false)
  const { run, error } = useAct()
  const upToDate = asIssued(s)
  const issue = s.issued
  const unread = may ? notOpened(s, flyReaders(job.calls)).flatMap((id) => view.crew.people.find((p) => p.id === id)?.name ?? []) : []
  const newer = may && issue && plot && plot.at > issue.at ? plotAdded(plot.plot) : undefined
  return (
    <div className="row fly-sheet">
      <div>
        <b>{s.name}</b>
        <p>{hangInWords(s)}</p>
        {issue && <p>{issuedSaid(view, issue)}</p>}
        {issue && <p role="status">{`${ticksThatCount(issue, s.ticks).size} of ${toTick(issue)} done`}</p>}
        {unread.length > 0 && <p>{`Not opened by ${namesInWords(unread)} yet.`}</p>}
      </div>
      {s.pending ? <Pending pending /> : may && !upToDate && <StatusPill tone="pending">{issue ? 'Changes not issued' : 'Not issued'}</StatusPill>}
      {newer && !doing && <p className="warn-line">{`A rigging plot was ${newer}, after this was issued. Check this sheet still says what the design does.`}</p>}
      {!doing && (
        <div className="actions">
          {may && !upToDate && (
            <button type="button" className="primary" onClick={() => setDoing('issuing')}>
              {`Check and issue${issue ? ` version ${issue.version + 1}` : ''}`}
            </button>
          )}
          {issue && (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={`${open ? 'Close' : 'Open'} ${s.name}`}>
              {open ? 'Close' : 'Open'}
            </button>
          )}
          {issue && (
            <button type="button" onClick={onPrint} aria-label={`Print ${s.name}`}>
              Print
            </button>
          )}
          {may && (
            <>
              <button type="button" className="link quiet" onClick={() => setDoing('changing')} aria-label={`Change ${s.name}`}>
                Change
              </button>
              {onCopy && (
                <button type="button" className="link quiet" onClick={onCopy} aria-label={`Copy ${s.name} for the other side`}>
                  Copy for the other side
                </button>
              )}
              <button type="button" className="link quiet" onClick={() => setDoing('removing')} aria-label={`Remove ${s.name}`}>
                Remove
              </button>
            </>
          )}
        </div>
      )}
      <Refusal error={error} />
      {doing === 'removing' && (
        <Confirm
          question={issue ? `Take ${s.name} down? It goes from everyone's call sheet and phone, with its ticks.` : `Remove ${s.name}? Nobody but the office has seen it.`}
          yes="Remove it"
          loss
          onYes={() => {
            setDoing(undefined)
            void run(() => client.mutate('flySheet.remove', { id: s.id }))
          }}
          onNo={() => setDoing(undefined)}
        />
      )}
      {doing === 'changing' && <FlyForm jobId={job.id} id={s.id} was={contentOf(s)} saved onDone={() => setDoing(undefined)} />}
      {doing === 'issuing' && <Issue view={view} sheet={s} onDone={() => setDoing(undefined)} onChange={() => setDoing('changing')} />}
      {open && !doing && <FlyRead view={view} sheet={s} />}
    </div>
  )
}

/**
 * Every line as the crew will read it, to be held against the design, and then the name that goes on it. What's missing is
 * said before the button rather than after it.
 */
function Issue({ view, sheet: s, onDone, onChange }: { view: View; sheet: FlySheetView; onDone: () => void; onChange: () => void }) {
  const { personId } = useAccess()
  const [checked, setChecked] = useState(false)
  const [by, setBy] = useState(personId ?? '')
  const [busy, setBusy] = useState(false)
  // What's on the screen is what's being checked: changed from another device meanwhile, it's refused and drawn again.
  const [rev] = useState(s.rev)
  const { run, error, refuse } = useAct()
  const missing = neededToIssue(s)
  const gaps = notGiven(s)
  const { version, rows, changes } = issuedRows(s, s.issued)
  const office = view.crew.people.filter((p) => p.kind === 'staff' && !p.archived)
  const issue = async (e: FormEvent) => {
    e.preventDefault()
    if (!by) return refuse('Say who is issuing it: the crew see the name.')
    if (!checked) return refuse('Check every number against the design, then tick that you have.')
    setBusy(true)
    const gone = await run(() => client.mutate('flySheet.issue', { id: s.id, rev, checked: true, by }))
    setBusy(false)
    if (gone) onDone()
  }
  return (
    <form className="grid-form wide fly-issue" aria-label={`Check and issue ${s.name}`} onSubmit={(e) => void issue(e)}>
      <p className="wide">{s.design ? `Hold each line against the design it was typed from: ${s.design}.` : 'Hold each line against the design it was typed from.'}</p>
      <div className="wide">
        <FlyLines rows={s.issued ? rows : rowsOf(s)} />
      </div>
      {s.note && <p className="wide lines">{s.note}</p>}
      {changes.length > 0 && (
        <div className="wide">
          <b>{`What version ${version} changes`}</b>
          <ul>
            {changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {gaps.length > 0 && <p className="wide warn-line">{`The crew will read “Not given” for ${namesInWords(gaps)}.`}</p>}
      {missing.length > 0 ? (
        <p className="wide warn-line">{`It can't be issued without ${missing.join(' and ')}.`}</p>
      ) : (
        <>
          {!personId && (
            <label className="wide">
              Issued by
              <select value={by} onChange={(e) => setBy(e.target.value)}>
                <option value="">Choose</option>
                {office.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="wide tick">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span>
              I've checked every number against the design
              <small>Your name goes on it. It's on everyone's call sheet at once, and nothing is sent to them.</small>
            </span>
          </label>
        </>
      )}
      <Refusal error={error} className="wide" />
      <div className="wide actions">
        {missing.length > 0 ? (
          <button type="button" className="primary" onClick={onChange}>
            Change it
          </button>
        ) : (
          <button type="submit" className="primary" disabled={busy} aria-busy={busy}>
            {`Issue version ${version}`}
          </button>
        )}
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** The form's boxes, as text. */
interface Boxes {
  name: string
  design: string
  box: PaBoxKey
  boxes: string[]
  splays: (number | null)[]
  frame: string
  frameAngle: string
  frameWay: 'down' | 'up'
  top: string
  bottom: string
  weightKg: string
  points: { name: string; loadKg: string }[]
  note: string
}
const shown = (n: number | null) => (n === null ? '' : String(n))
const typed = (s: string) => (s.trim() ? numberTyped(s) : null)
const toBoxes = (s: FlyContent): Boxes => ({
  ...s,
  frameAngle: s.frameAngle === null ? '' : String(Math.abs(s.frameAngle)),
  frameWay: (s.frameAngle ?? 0) < 0 ? 'up' : 'down',
  top: shown(s.top),
  bottom: shown(s.bottom),
  weightKg: shown(s.weightKg),
  points: s.points.map((p) => ({ name: p.name, loadKg: shown(p.loadKg) })),
})

/** Typed in from the top down, as the design lists it. An angle left at Choose stays unsaid until someone reads it off the design. */
function FlyForm({ jobId, id, was, saved = false, copy = false, onDone }: { jobId: string; id: string; was: FlyContent; saved?: boolean; copy?: boolean; onDone: () => void }) {
  const { f, set, overtaken, seen, back, reset } = useBoxes<Boxes>('flySheet.save', toBoxes(was), { as: { frameWay: 'frameAngle' } }, saved ? `fly ${id}` : copy ? undefined : formKey(jobId))
  const { run, error, refuse } = useAct()
  const [busy, setBusy] = useState(false)
  const box = PA_BOXES[f.box]
  const count = f.boxes.length
  const resize = (key: PaBoxKey, n: number) => {
    const same = key === f.box
    const names = PA_BOXES[key].versions
    set({
      box: key,
      boxes: Array.from({ length: n }, (_, i) => (same && f.boxes[i]) || (same && f.boxes.at(-1)) || names[0].name),
      splays: PA_BOXES[key].angles ? Array.from({ length: n - 1 }, (_, i) => (same ? (f.splays[i] ?? null) : null)) : [],
    })
  }
  const over = limitFaults({ box: f.box, boxes: f.boxes, splays: [], tilt: 0 }, true)
  const close = () => {
    reset()
    onDone()
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const clash = saved ? overtaken() : ''
    if (clash) return refuse(clash)
    const angle = typed(f.frameAngle)
    const sheet: CommandInput<'flySheet.save'> = {
      id,
      jobId,
      name: f.name,
      design: f.design,
      box: f.box,
      boxes: f.boxes,
      splays: f.splays,
      frame: f.frame,
      frameAngle: angle === null ? null : f.frameWay === 'up' ? -angle || 0 : angle,
      top: typed(f.top),
      bottom: typed(f.bottom),
      weightKg: typed(f.weightKg),
      // A line added and left empty isn't a point.
      points: f.points.filter((p) => p.name.trim() || p.loadKg.trim()).map((p) => ({ name: p.name, loadKg: typed(p.loadKg) })),
      note: f.note,
    }
    setBusy(true)
    const gone = await run(() => client.mutate('flySheet.save', sheet, saved ? seen : undefined))
    setBusy(false)
    if (gone) close()
  }
  const number = (label: string, unit: string, key: 'top' | 'bottom' | 'weightKg', said: string) => (
    <label>
      {label}
      <UnitBox unit={unit}>
        <input inputMode="decimal" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} aria-label={said} autoComplete="off" />
      </UnitBox>
    </label>
  )
  return (
    <form className="grid-form wide fly-form" aria-label={saved ? `Change ${was.name}` : 'Add a fly sheet'} onSubmit={(e) => void save(e)}>
      <LeftTyped back={back} onStartAgain={reset} />
      <label className="wide">
        Which hang <input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="e.g. Main left" autoComplete="off" />
      </label>
      <label className="wide">
        The design it is from <input value={f.design} onChange={(e) => set({ design: e.target.value })} maxLength={200} placeholder="e.g. Rigging plot v3, 30 December" autoComplete="off" />
        <small>So the crew can tell which version of the design this is. Type every number below from it.</small>
      </label>
      <label>
        Boxes are
        <select value={f.box} onChange={(e) => resize(e.target.value as PaBoxKey, count)}>
          {PA_BOX_KEYS.map((k) => (
            <option key={k} value={k}>{`${makerSaid(k)} ${PA_BOXES[k].name}`}</option>
          ))}
        </select>
      </label>
      <label>
        How many
        <select value={count} onChange={(e) => resize(f.box, Number(e.target.value))}>
          {Array.from({ length: MOST_IN_AN_ARRAY }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      {over.map((x) => (
        <p key={x} className="wide warn-line">
          {x}
        </p>
      ))}
      <label className="wide">
        Frame, and how it's set <input value={f.frame} onChange={(e) => set({ frame: e.target.value })} maxLength={120} placeholder={`e.g. ${box.frame?.name ?? 'the frame'}, hole 7`} autoComplete="off" />
      </label>
      <label>
        Frame angle
        <UnitBox unit="°">
          <input inputMode="decimal" value={f.frameAngle} onChange={(e) => set({ frameAngle: e.target.value })} aria-label="Frame angle, in degrees" autoComplete="off" />
        </UnitBox>
      </label>
      <label>
        Tipped
        <select value={f.frameWay} onChange={(e) => set({ frameWay: e.target.value as Boxes['frameWay'] })}>
          <option value="down">Down at the front</option>
          <option value="up">Up at the front</option>
        </select>
      </label>
      <fieldset className="wide fly-boxes">
        <legend>Each box, from the top down</legend>
        <ol>
          {f.boxes.map((name, i) => (
            <li key={i}>
              <b>{i + 1}</b>
              {box.versions.length > 1 ? (
                <select value={name} onChange={(e) => set({ boxes: f.boxes.map((b, k) => (k === i ? e.target.value : b)) })} aria-label={`Box ${i + 1} is`}>
                  {box.versions.map((v) => (
                    <option key={v.name}>{v.name}</option>
                  ))}
                </select>
              ) : (
                <span>{name}</span>
              )}
              {box.angles &&
                (i === 0 ? (
                  <span className="muted">On the frame</span>
                ) : (
                  <select
                    value={f.splays[i - 1] ?? ''}
                    onChange={(e) => set({ splays: f.splays.map((a, k) => (k === i - 1 ? (e.target.value === '' ? null : Number(e.target.value)) : a)) })}
                    aria-label={`Box ${i + 1}, angle to the box above`}
                  >
                    <option value="">Angle…</option>
                    {box.angles.map((a) => (
                      <option key={a} value={a}>{`${a}°`}</option>
                    ))}
                  </select>
                ))}
            </li>
          ))}
        </ol>
        <small>{box.angles ? "Each angle is the joint to the box above it. None is filled in for you: one not chosen stops the sheet being issued." : `${boxSaid(f.box)} boxes set their own angles, so there are none to type.`}</small>
      </fieldset>
      {number('Top height', 'm', 'top', 'Top height, in metres')}
      {number('Bottom height', 'm', 'bottom', 'Bottom height, in metres')}
      {number('Total weight', 'kg', 'weightKg', 'Total weight, in kg')}
      <fieldset className="wide fly-points">
        <legend>Points it hangs from, with the design's load on each</legend>
        {f.points.map((p, i) => {
          const put = (some: Partial<typeof p>) => set({ points: f.points.map((was, k) => (k === i ? { ...was, ...some } : was)) })
          return (
            <div key={i} className="fly-point">
              <input value={p.name} onChange={(e) => put({ name: e.target.value })} maxLength={40} placeholder="e.g. Front" aria-label={`Point ${i + 1}, its name`} autoComplete="off" />
              <UnitBox unit="kg">
                <input inputMode="decimal" value={p.loadKg} onChange={(e) => put({ loadKg: e.target.value })} aria-label={`Point ${i + 1}, load in kg`} autoComplete="off" />
              </UnitBox>
              <button type="button" className="link quiet" onClick={() => set({ points: f.points.filter((_, k) => k !== i) })} aria-label={`Take out point ${i + 1}`}>
                Remove
              </button>
            </div>
          )
        })}
        {f.points.length < MOST_FLY_POINTS && (
          <div className="actions">
            <button type="button" onClick={() => set({ points: [...f.points, { name: '', loadKg: '' }] })}>
              Add a point
            </button>
          </div>
        )}
      </fieldset>
      <label className="wide">
        Note <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={1000} placeholder="e.g. pull back motor on the bottom box" />
      </label>
      <p className="wide hint">Saving keeps it with the office. The crew see it once it's checked and issued.</p>
      <Refusal error={error} className="wide" />
      <div className="wide actions">
        <button type="submit" className="primary" disabled={busy} aria-busy={busy}>
          {saved ? 'Save changes' : 'Save fly sheet'}
        </button>
        <button type="button" className="link quiet" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
