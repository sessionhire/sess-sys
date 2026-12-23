import { FIXES_SHOWN, hasHelp, manualLink, manualWhere, MOST_SETUP_NOTES, pastFixes, type Model, type View } from '@sh/shared'
import { useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { dayOf } from '../format.ts'
import { Heading, Icon } from '../Icon.tsx'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { numberLabel } from './common.tsx'

/** A product as the card reads it: an item's own product, or the product's page's. */
type Helped = Model & { pending?: boolean }

/**
 * Help on site (ADR 0248): the first card on the page a scan opens, for someone standing in front of kit that won't
 * behave. The product's manual, a press away; its set-up notes, there with no signal; and what went wrong with these
 * before with what fixed it, newest first.
 *
 * On an item's page it's drawn only when there's something to say, so a scan in the warehouse isn't pushed down by an
 * empty card. On the product's page whoever runs the stock always has it, to fill in.
 */
export function HelpCard({ m, view, mayChange = false, itemId }: { m: Helped; view: View; mayChange?: boolean; itemId?: string }) {
  const [editing, setEditing] = useState(false)
  const fixes = pastFixes(view.faults.all, m.id)
  const notes = (m.setupNotes ?? '').trim()
  if (!mayChange && !hasHelp(m, fixes)) return null
  const nothing = !m.manualLink && !notes
  return (
    <section className="card help-card" aria-label="Help on site">
      <Heading icon="info">Help on site</Heading>
      {editing ? (
        <EditHelp m={m} onDone={() => setEditing(false)} />
      ) : (
        <>
          {nothing && mayChange && <p className="hint">No manual or set-up notes yet. Whoever scans one of these on site sees what you put here first.</p>}
          {notes && <p className="setup-notes">{notes}</p>}
          {m.manualLink && (
            <div className="actions">
              {/* An outline, not the filled one: the page's one next thing is its own (ADR 0239). */}
              <a className="button" href={m.manualLink} target="_blank" rel="noreferrer noopener">
                <Icon name="external" />
                Open the manual
              </a>
              <small className="manual-where">Opens {manualWhere(m.manualLink)}. It needs a signal.</small>
            </div>
          )}
          {fixes.length > 0 && <PastFixes m={m} view={view} itemId={itemId} />}
          {mayChange && (
            <div className="actions">
              <button type="button" onClick={() => setEditing(true)}>
                {nothing ? 'Add a manual or notes' : 'Change the help'}
              </button>
              <Pending pending={!!m.pending} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** What went wrong with these before, and what fixed it: the first few, the rest a press away. */
function PastFixes({ m, view, itemId }: { m: Helped; view: View; itemId?: string }) {
  const [all, setAll] = useState(false)
  const fixes = pastFixes(view.faults.all, m.id)
  const shown = all ? fixes : fixes.slice(0, FIXES_SHOWN)
  const which = (assetId: string | null) => {
    if (!assetId) return ''
    if (assetId === itemId) return 'This one'
    const a = view.warehouse.assets.get(assetId)
    return a ? numberLabel(a) : 'Another one'
  }
  return (
    <div className="past-fixes">
      <h3>Gone wrong before</h3>
      <ul>
        {shown.map((f) => (
          <li key={f.id}>
            <b>{f.note}</b>
            <span>Fixed by: {f.repair}</span>
            <small>{[which(f.assetId), dayOf(f.closedAt, true)].filter(Boolean).join(' · ')}</small>
          </li>
        ))}
      </ul>
      {fixes.length > FIXES_SHOWN && !all && (
        <button type="button" className="link quiet" onClick={() => setAll(true)}>
          Show {fixes.length - FIXES_SHOWN} more
        </button>
      )}
    </div>
  )
}

function EditHelp({ m, onDone }: { m: Helped; onDone: () => void }) {
  const { f, set, overtaken, seen } = useBoxes('model.update', { link: m.manualLink ?? '', notes: m.setupNotes ?? '' }, { as: { link: 'manualLink', notes: 'setupNotes' } })
  const { link, notes } = f
  const { run, error, refuse } = useAct()
  const save = (e: FormEvent) => {
    e.preventDefault()
    const typed = link.trim()
    // "shure.com/sm58" is meant as a web address: given its https:// rather than turned away.
    const address = typed && !/^https?:\/\//i.test(typed) ? `https://${typed}` : typed
    const parsed = manualLink.safeParse(address)
    if (!parsed.success) return refuse("That link doesn't look right. Copy the manual's whole address, starting https://.")
    const setupNotes = notes.trim()
    if (setupNotes.length > MOST_SETUP_NOTES) return refuse(`The set-up notes can be up to ${MOST_SETUP_NOTES.toLocaleString('en-IE')} letters.`)
    const changes = { ...(parsed.data !== (m.manualLink ?? '') ? { manualLink: parsed.data } : {}), ...(setupNotes !== (m.setupNotes ?? '') ? { setupNotes } : {}) }
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (Object.keys(changes).length === 0) return onDone()
    void run(() => client.mutate('model.update', { id: m.id, ...changes }, seen)).then((ok) => ok && onDone())
  }
  return (
    <form className="grid-form" onSubmit={save} noValidate aria-label={`Help on site for ${m.name}`}>
      <label className="wide">
        Set-up notes
        <textarea rows={5} value={notes} onChange={(e) => set({ notes: e.target.value })} aria-describedby="setup-notes-hint" />
        <small id="setup-notes-hint">How to rig, patch and start it, and what to check first when it won't work. Kept on the phone, so it's there with no signal.</small>
      </label>
      <label className="wide">
        Link to its manual
        <input type="url" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" aria-describedby="manual-link-hint" />
        <small id="manual-link-hint">The maker's page or PDF. Blank for none.</small>
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save help
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
