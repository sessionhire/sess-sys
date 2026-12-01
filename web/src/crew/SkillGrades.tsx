import { useEffect, useId, useRef, useState } from 'react'
import { firstName, GRADE_LABELS, GRADE_MEANS, gradedCount, gradeLabel, gradeOf, GRADES, NOT_GRADED, skillKey, type CrewView, type Grade, type PersonView } from '@sh/shared'
import { client } from '../sync.ts'
import { Refusal, useAct } from '../act.tsx'
import { Heading, Icon } from '../Icon.tsx'

/** How long "Saved" stays after a grade lands: the design system's timing.notice. */
const SAVED_MS = 4000

/** Whether this reader grades this person: whoever changes crew, on someone not archived, whose grades they are sent (ADR 0234). */
export const showsGrades = (person: PersonView, mayCrew: boolean) => mayCrew && !person.archived && !person.levelHidden

/** A skill's own page under Crew › Skills, where everyone who does it is graded side by side. */
export const skillHref = (skill: string) => `#crew/skills/${encodeURIComponent(skill)}`

/** A grade as four-to-five bars rising, filled up to the grade: read at a glance beside its word, never instead of it. */
export function GradeBars({ grade }: { grade: Grade | null }) {
  return (
    <span className="grade-bars" data-grade={grade ?? 0} aria-hidden="true">
      {GRADES.map((g) => (
        <i key={g} />
      ))}
    </span>
  )
}

/** A role as it's compared: "Stage hand" and "stagehand " are the same. */
const roleWords = (role: string) => role.trim().replace(/[\s-]+/g, '').toLowerCase()

/** The jobs they've been booked on in this role, and the last day of the latest one done: what the office goes on when it grades. */
export function jobsAs(crew: CrewView, personId: string, skill: string, today?: string): { jobs: number; last: string | null } {
  const role = roleWords(skill)
  const calls = crew.calls.filter((c) => roleWords(c.role) === role && c.offers.some((o) => o.personId === personId && o.status === 'confirmed'))
  const done = today ? calls.map((c) => c.end).filter((d) => d <= today) : []
  return { jobs: calls.length, last: done.length ? done.reduce((a, d) => (d > a ? d : a)) : null }
}

/**
 * The five grades as one choice: a radio group with one Tab stop, where the arrows move and choose, and a press on a grade
 * saves it at once. Used on a person's page for one skill and on Crew › Skills for one person's row (ADR 0234).
 */
export function GradePick({ label, grade, onSet }: { label: string; grade: Grade | null; onSet: (grade: Grade) => void }) {
  const radios = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: React.KeyboardEvent) => {
    const at = grade ? GRADES.indexOf(grade) : -1
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(at + 1, GRADES.length - 1) : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(at - 1, 0) : e.key === 'Home' ? 0 : e.key === 'End' ? GRADES.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    radios.current[to]?.focus()
    if (GRADES[to] !== grade) onSet(GRADES[to]!)
  }
  return (
    <div className="grade-pick" role="radiogroup" aria-label={label}>
      {GRADES.map((g, i) => (
        <button
          key={g}
          type="button"
          role="radio"
          aria-checked={g === grade}
          tabIndex={g === grade || (!grade && i === 0) ? 0 : -1}
          ref={(el) => {
            radios.current[i] = el
          }}
          onKeyDown={onKey}
          onClick={() => g !== grade && onSet(g)}
        >
          <GradeBars grade={g} />
          {GRADE_LABELS[g]}
        </button>
      ))}
    </div>
  )
}

/**
 * A person's skills, each with its grade, and grading them (ADR 0234). One job: say how well they do each thing. Each
 * skill is a button; pressing one opens its five grades under the list, in the page rather than over it, and a press on a
 * grade saves at once and says so. Grades are the office's own, so only those who change crew see this card.
 */
export function SkillGrades({ person, crew, mayCrew }: { person: PersonView; crew: CrewView; mayCrew: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const { run, error } = useAct()
  const panel = useId()
  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(null), SAVED_MS)
    return () => clearTimeout(t)
  }, [saved])
  if (!showsGrades(person, mayCrew)) return null
  const first = person.firstName || firstName(person)
  const skill = person.skills.find((s) => skillKey(s) === open) ?? null
  const grade = skill ? gradeOf(person, skill) : null
  const set = (s: string, g: number) => {
    setSaved(null)
    void run(() => client.mutate('person.grade', { id: person.id, skill: s, grade: g })).then((ok) => ok && setSaved(skillKey(s)))
  }
  const jobs = skill ? jobsAs(crew, person.id, skill).jobs : 0
  const graded = gradedCount(person)
  return (
    <section className="card skill-grades" aria-label="Skills and grades">
      <Heading icon="people">Skills</Heading>
      {person.skills.length === 0 ? (
        <p className="hint">None yet. Add what {first} does under Change details, then grade each one here.</p>
      ) : (
        <>
          <p className="hint">
            {graded === person.skills.length ? 'Press a skill to change its grade.' : `Press a skill to grade it: ${graded} of ${person.skills.length} graded.`} Grades are the office's own: crew never see them.
          </p>
          <ul className="grade-chips" aria-label={`${person.name}'s skills`}>
            {person.skills.map((s) => {
              const g = gradeOf(person, s)
              const isOpen = skillKey(s) === open
              return (
                <li key={skillKey(s)}>
                  <button type="button" className="grade-chip" data-graded={g ? 'yes' : 'no'} aria-expanded={isOpen} aria-controls={isOpen ? panel : undefined} onClick={() => setOpen(isOpen ? null : skillKey(s))}>
                    <b>{s}</b>
                    {g && <GradeBars grade={g} />}
                    <span>{gradeLabel(g)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {skill && (
            <div className="grader" id={panel}>
              <p className="grader-head">
                <b>
                  {first} as {skill}
                </b>
                <span className="grader-saved" role="status">
                  {saved === open && (
                    <>
                      <Icon name="done" /> Saved
                    </>
                  )}
                </span>
              </p>
              <GradePick label={`Grade for ${first} as ${skill}`} grade={grade} onSet={(g) => set(skill, g)} />
              <p className="hint">
                {grade ? (
                  <>
                    <b>{GRADE_LABELS[grade]}:</b> {GRADE_MEANS[grade]}
                  </>
                ) : (
                  'Not graded yet.'
                )}{' '}
                {jobs ? `${jobs} job${jobs === 1 ? '' : 's'} with us as ${skill}.` : `No jobs with us as ${skill} yet.`}
              </p>
              <p className="grader-more">
                <a href={skillHref(skill)}>Everyone as {skill}</a>
                {grade && (
                  <button type="button" className="link quiet" onClick={() => set(skill, NOT_GRADED)}>
                    Clear the grade
                  </button>
                )}
              </p>
              <Refusal error={error} />
            </div>
          )}
        </>
      )}
    </section>
  )
}
