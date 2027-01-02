import { ownWorkOnly, attachmentTitleInSentence, PLAN_3D, type View } from '@sh/shared'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { keepFile } from '../files.ts'
import { lazyPart } from '../lazyPart.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { JOBS, VENUES } from '../Up.tsx'
import { useLate } from '../useLate.ts'
import { Page } from './common.tsx'
import { jobLayoutIn } from './jobLayout.ts'
import { planBytes, planFile } from './plans.ts'
import { PlanVersions } from './PlanVersions.tsx'
import { thisDevice } from '../thisDevice.ts'

/** The building in 3D (ADR 0311), its code fetched the first time one is looked at. */
const Venue3D = lazyPart(() => import('./Venue3D.tsx'))

/** Where a venue's 3D plan is looked at: `#jobs/venues/<venue>/plan/<its id>`, and from a job, with that job laid out in it, `…/job/<the job's id>`. */
export const planHref = (venueId: string, planId: string, jobId?: string) => `#jobs/venues/${encodeURIComponent(venueId)}/plan/${encodeURIComponent(planId)}${jobId ? `/job/${encodeURIComponent(jobId)}` : ''}`

/**
 * One 3D plan on a page of its own (design review, 27 December 2026, step 4). It used to open under its line in Documents, between
 * the other documents: the building, its marks, its looks and its earlier files then sat inside a list of files, and the list had to
 * be scrolled past to reach any of them. Here the plan has the page, and the way up goes back to where it was opened from.
 */
export function VenuePlanScreen({ view, venueId, id, jobId }: { view: View; venueId: string; id: string; jobId?: string }) {
  const venue = view.jobs.venues.find((v) => v.id === venueId)
  const doc = venue && view.attachments.of('venue', venue.id).find((d) => d.id === id && d.kind === PLAN_3D)
  const job = jobId ? view.jobs.jobs.find((j) => j.id === jobId) : undefined
  const { can, role } = useAccess()
  const mayChange = can('jobs')
  // Crew look at a plan and what's marked on it (ADR 0330); its file is for whoever keeps plans right and uses them in the other apps.
  const lookOnly = ownWorkOnly(role) || role === 'freelancer'
  const { run, error } = useAct()
  const [seen, setSeen] = useState<{ at: string; file: ArrayBuffer }>()
  const [getting, setGetting] = useState(false)
  const late = useLate(getting)
  const at = JSON.stringify(doc?.file)
  const has = !!doc?.file
  const get = useCallback(async () => {
    if (!doc?.file) return
    setGetting(true)
    const got = await run(async () => setSeen({ at, file: await planBytes(doc) }))
    // The file it was is gone, so what's left of it isn't shown.
    if (!got) setSeen(undefined)
    setGetting(false)
    // Its file's stamp says when it's another file.
  }, [run, at, doc?.id])
  // Got as the page opens, and again when a new file takes its place.
  useEffect(() => {
    if (has && seen?.at !== at) void get()
  }, [has, at, get])
  const marks = view.venueMarks.of(id)
  const sights = view.venueSights.of(id)
  // Kept until something in the app changes, so a letter typed in a form doesn't draw it all again.
  const layout = useMemo(() => (doc && job ? jobLayoutIn(view, job, doc.id, mayChange) : undefined), [doc, job, view, mayChange])
  const back = job ? { href: `#jobs/${encodeURIComponent(job.id)}/pack`, label: job.name } : venue ? { href: `#jobs/venues/${encodeURIComponent(venue.id)}/documents`, label: venue.name } : undefined
  const up = { steps: job ? [JOBS, ...(back ? [back] : [])] : [JOBS, VENUES, ...(back ? [back] : [])], here: doc?.title }
  if (!venue || !doc)
    return (
      <Page view={view} title="3D plan" className="crew jobs" up={up}>
        <section className="card">
          <p className="empty">This plan isn't on this device. It may still be on its way: check again once it says “Up to date”.</p>
        </section>
      </Page>
    )
  const what = `${venue.name}'s ${attachmentTitleInSentence(doc.title)}`
  return (
    <Page view={view} title="3D plan" className="crew jobs" up={up} heading={doc.title} badge={<Pending pending={doc.pending} />} sub={job ? `${venue.name} · laid out for ${job.name}` : venue.name}>
      <section className="card plan-page" aria-label="3D plan">
        {!seen && !error && <p className="hint">{late || !has ? (has ? 'Getting it…' : 'Its file is still on its way.') : ''}</p>}
        {seen && (
          <Venue3D
            file={seen.file}
            updated={doc.file!.at}
            name={venue.name}
            planId={doc.id}
            marks={marks}
            sights={sights}
            mayMark={mayChange}
            lookOnly={lookOnly}
            layout={layout}
            waiting={<p className="hint">Drawing it in 3D…</p>}
            missing={<p className="hint">The 3D drawing comes with signal: it hasn't been opened on {thisDevice()} before.</p>}
          />
        )}
        <Refusal error={error} />
        {error && !getting && (
          <div className="actions">
            <button type="button" onClick={() => void get()}>
              Try again
            </button>
          </div>
        )}
        {!lookOnly && has && (
          <div className="actions">
            <button type="button" onClick={() => void run(async () => keepFile(await planFile(doc, venue.name)))} aria-label={`Download the file of ${what}`}>
              Download the file
            </button>
          </div>
        )}
        {mayChange && <PlanVersions doc={doc} what={what} />}
        {job && (
          <p className="hint venue-plan-where">
            Kept on <a href={`#jobs/venues/${encodeURIComponent(venue.id)}/documents`}>{venue.name}'s page</a>, where it's changed.
          </p>
        )}
      </section>
    </Page>
  )
}
