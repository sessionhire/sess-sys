import { useRef, useState } from 'react'
import { firstName, GRADE_LABELS, GRADES_NEEDED, gradeNeededWords, namesInWords, nearRoleBy, roleFit, withSkill, type CrewView, type Grade, type PersonView, type RoleFit } from '@sh/shared'
import { dayOf } from '../format.ts'
import { useAccess } from '../role.ts'
import { useToday } from '../view.ts'
import { GradeBars, jobsAs, skillHref } from './SkillGrades.tsx'

/** Whether this reader is sent people's grades: the office's own, so only those who change crew, and never where they're held back. */
export function useReadsGrades(crew: CrewView): boolean {
  const mayCrew = useAccess().can('crew')
  return mayCrew && !crew.people.some((p) => p.levelHidden)
}

/**
 * The grade a role needs, on Add a role and Change the call (ADR 0234, step 3): Any, or Junior to Lead, each meaning that or
 * above. One choice with one Tab stop, where the arrows move and choose. Under it, what the choice does with the crew list
 * as it is: how many of those who do the role are graded that high. It only orders who Offer suggests; nobody is ruled out.
 */
export function GradeNeededField({ role, value, onChange, crew }: { role: string; value: Grade | null; onChange: (need: Grade | null) => void; crew: CrewView }) {
  const options: (Grade | null)[] = [null, ...GRADES_NEEDED]
  const radios = useRef<(HTMLButtonElement | null)[]>([])
  const at = options.indexOf(value)
  const onKey = (e: React.KeyboardEvent) => {
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(at + 1, options.length - 1) : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(at - 1, 0) : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    radios.current[to]?.focus()
    if (options[to] !== value) onChange(options[to]!)
  }
  const named = role.trim()
  const people = named ? withSkill(crew.people.filter((p) => !p.archived), named) : []
  const meet = people.filter((p) => roleFit(p, named, value).meets).length
  const hint = !named
    ? 'Offer suggests the crew graded that or above first. Nobody is ruled out.'
    : people.length === 0
      ? `Nobody has ${named} as a skill yet, so Offer has nobody to suggest. Nobody is ruled out.`
      : value === null
        ? `Offer suggests ${people.length === 1 ? `the 1 person who does` : `all ${people.length} people who do`} ${named} first.`
        : `${gradeNeededWords(value)}: ${meet} of the ${people.length} ${people.length === 1 ? 'person who does' : 'people who do'} ${named}. Offer suggests them first; nobody is ruled out.`
  return (
    <fieldset className="grade-need wide">
      <legend>Grade needed</legend>
      <div className="grade-need-pick" role="radiogroup" aria-label="Grade needed">
        {options.map((g, i) => (
          <button
            key={g ?? 0}
            type="button"
            role="radio"
            aria-checked={g === value}
            tabIndex={g === value ? 0 : -1}
            ref={(el) => {
              radios.current[i] = el
            }}
            onKeyDown={onKey}
            onClick={() => g !== value && onChange(g)}
          >
            {g === null ? 'Any' : GRADE_LABELS[g]}
          </button>
        ))}
      </div>
      <p className="hint" role="status">
        {hint}
      </p>
    </fieldset>
  )
}

/** How many rows a group shows before "Show all": enough to fill most calls without a long list above the search. */
const SHOWN = 5

interface Row {
  p: PersonView
  fit: RoleFit
  jobs: number
  last: string | null
  /** Not theirs as a skill, but near it: why, in a few words (audit of 22 December 2026, finding 30). */
  near?: string
  /** How many of the role's words their nearest skill shares: the most first. */
  shares?: number
}

/**
 * Who suits a call, in its Offer form above the search (ADR 0234, step 3). One job: pick who to ask. Those who do the role
 * at the grade it needs and are free on its days come first, the highest grade on top, then those who have done it most
 * with us; under them those who do it below the grade or not graded yet, and those who suit it but aren't free. Nobody is
 * Where too few have the role as a skill to fill it, those near it follow (finding 30 of the audit of 22 December 2026): a
 * skill that is part of the role, or the call's department. Nobody is
 * ever picked for the office: Pick only moves someone to "To offer it to", and nothing goes to anyone until Offer is pressed.
 */
export function SuggestedCrew({
  role,
  department,
  need,
  crew,
  people,
  isFree,
  blocked,
  noteOf,
  places,
  picked,
  onPick,
}: {
  role: string
  /** The department the call is asked for in, which those near the role are found by. */
  department?: string | null
  need: Grade | null
  crew: CrewView
  /** Who can still be picked: not yet offered it, not already picked. */
  people: readonly PersonView[]
  isFree: (p: PersonView) => boolean
  /** Short of a certificate the call needs, so an offer to them would be refused: never suggested. */
  blocked: (p: PersonView) => boolean
  /** What else to know before picking them: a clash, their own calendar, a certificate not on file. */
  noteOf: (p: PersonView) => string
  /** Places still to ask someone for, with those already picked taken off. */
  places: number
  /** How many are picked and not yet offered: with any, an empty Suggested needs no saying. */
  picked: number
  onPick: (ids: string[]) => void
}) {
  const today = useToday()
  const reads = useReadsGrades(crew)
  const [all, setAll] = useState<Record<string, boolean>>({})
  const rows: Row[] = people
    .map((p) => ({ p, fit: roleFit(p, role, need), ...jobsAs(crew, p.id, role, today) }))
    .filter((r) => r.fit.does && !blocked(r.p))
    // Best fit first: at the grade, the highest on top, then who has done it most with us, then by name.
    .sort((a, b) => Number(b.fit.meets) - Number(a.fit.meets) || (b.fit.grade ?? 0) - (a.fit.grade ?? 0) || b.jobs - a.jobs || a.p.name.localeCompare(b.p.name))
  const suggested = rows.filter((r) => r.fit.meets && isFree(r.p))
  const could = rows.filter((r) => !r.fit.meets && isFree(r.p))
  const busy = rows.filter((r) => !isFree(r.p))
  const needWords = gradeNeededWords(need)
  const top = suggested.slice(0, Math.max(0, places))
  // Near the role, only while those who have it can't fill the places, and only the free: a way on, not a second list.
  const near: Row[] =
    suggested.length >= Math.max(1, places)
      ? []
      : people
          .filter((p) => isFree(p) && !blocked(p) && !rows.some((r) => r.p.id === p.id))
          .flatMap((p) => {
            const by = nearRoleBy(p, role, department)
            return by ? [{ p, fit: { does: false, grade: null, meets: false }, ...jobsAs(crew, p.id, role, today), near: by.why, shares: by.shares }] : []
          })
          // The nearest first: whoever's skill shares most of the role's name, so "Audio tech" stands above plain "Audio" for an "Audio tech No.2".
          .sort((a, b) => b.shares! - a.shares! || Number(b.near!.startsWith('has')) - Number(a.near!.startsWith('has')) || a.p.name.localeCompare(b.p.name))
  if (rows.length === 0 && near.length === 0) {
    // Only said where it can be acted on: the page that adds people to a skill is the office's.
    if (!reads || !role.trim() || people.length === 0) return null
    return (
      <p className="hint suggested-none">
        Nobody to suggest: nobody left to ask has {role} as a skill. <a href={skillHref(role)}>Add the people who do it</a>, or find someone below.
      </p>
    )
  }
  const group = (key: string, title: string, sub: string, list: Row[]) => {
    if (list.length === 0) return null
    const shown = all[key] ? list : list.slice(0, SHOWN)
    return (
      <section className="suggested-group" aria-label={title} data-group={key}>
        <h4>
          {title} <small>{sub}</small>
        </h4>
        <ul>
          {shown.map(({ p, fit, jobs, last, near }) => (
            <li key={p.id}>
              <span className="suggested-who">
                <b>{p.name}</b>
                {near && <span className="suggested-grade" data-graded="no">{near}</span>}
                {reads && !near && (
                  <span className="suggested-grade" data-graded={fit.grade ? 'yes' : 'no'}>
                    {fit.grade ? (
                      <>
                        <GradeBars grade={fit.grade} /> {GRADE_LABELS[fit.grade]}
                      </>
                    ) : (
                      'Not graded'
                    )}
                  </span>
                )}
                <small>{[jobs ? `${jobs} job${jobs === 1 ? '' : 's'} as ${role}` : `no jobs as ${role} yet`, last ? `last ${dayOf(last, true)}` : '', noteOf(p)].filter(Boolean).join(' · ')}</small>
              </span>
              <button type="button" onClick={() => onPick([p.id])} aria-label={`Pick ${p.name}`}>
                Pick
              </button>
            </li>
          ))}
        </ul>
        {list.length > SHOWN && !all[key] && (
          <button type="button" className="link quiet" onClick={() => setAll((now) => ({ ...now, [key]: true }))}>
            Show all {list.length}
          </button>
        )}
      </section>
    )
  }
  return (
    <div className="suggested" role="group" aria-label={`Suggested for ${role}`}>
      {rows.length === 0 && reads && (
        <p className="hint suggested-none">
          Nobody left to ask has {role} as a skill. <a href={skillHref(role)}>Add the people who do it</a>, and they are suggested first.
        </p>
      )}
      {rows.length > 0 && suggested.length === 0 && picked === 0 && (
        <p className="hint suggested-none">
          {needWords ? `Nobody graded ${needWords} at ${role} is free on its days.` : `Nobody who does ${role} is free on its days.`}
        </p>
      )}
      {group('suggested', 'Suggested', needWords ? `${needWords}, free on its days` : `they do ${role} and are free on its days`, suggested)}
      {top.length > 1 && (
        <button type="button" className="suggested-top" onClick={() => onPick(top.map((r) => r.p.id))}>
          Pick the top {top.length}: {namesInWords(top.map((r) => firstName(r.p)))}
        </button>
      )}
      {group('could', 'Could do it', need ? `they do ${role}, below ${GRADE_LABELS[need]} or not graded yet` : '', could)}
      {group('near', 'Near it', `free on its days, without ${role} as a skill`, near)}
      {group('busy', 'Not free', 'they suit it, but something is in the way on its days', busy)}
      <p className="hint">Picking tells nobody anything. Nothing goes to anyone until you press Offer.</p>
    </div>
  )
}
