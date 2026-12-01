import { useEffect, useState } from 'react'
import { AV_ROLES, GRADE_LABELS, GRADE_MEANS, GRADES, NOT_GRADED, firstName, gradeOf, skillKey, skillTallies, withSkill, type PersonView, type View } from '@sh/shared'
import { Refusal, useAct } from '../act.tsx'
import { dayOf } from '../format.ts'
import { Icon } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { RecordPicker } from '../RecordPicker.tsx'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { CREW, SKILLS } from '../Up.tsx'
import { useToday } from '../view.ts'
import { CrewViews } from './CrewViews.tsx'
import { found, wordsOf } from './People.tsx'
import { GradeBars, GradePick, jobsAs, skillHref } from './SkillGrades.tsx'

/** How long "Saved" stays beside a row after its grade lands: the design system's timing.notice. */
const SAVED_MS = 4000

/** People whose grades this reader is sent: the rest are left off a page that is only about grades. */
const graded = (people: readonly PersonView[]) => people.filter((p) => !p.archived && !p.levelHidden)

/**
 * Crew › Skills (ADR 0234, step 2): every skill on the crew list with how many have it and how many of them are graded,
 * the most left to grade first. One job: choose what to grade next. Each opens its own page, where everyone who does it is
 * graded side by side. The trade's usual roles nobody has yet are under it, so the first person can be given one.
 */
export function SkillsScreen({ view, skill }: { view: View; skill?: string }) {
  const mayCrew = useAccess().can('crew')
  if (!mayCrew)
    return (
      <div className="app crew jobs">
        <Top view={view} title="Crew" views={<CrewViews view={view} current="skills" />} heading="Skills" />
        <section className="card">
          <p className="empty">Grading skills is the office's. Who does what is on each person's page.</p>
        </section>
      </div>
    )
  return skill ? <OneSkill view={view} typed={skill} /> : <AllSkills view={view} />
}

function AllSkills({ view }: { view: View }) {
  const tallies = skillTallies(graded(view.crew.people))
  const have = new Set(tallies.map((t) => skillKey(t.skill)))
  const unused = AV_ROLES.filter((r) => !have.has(skillKey(r)))
  const left = tallies.reduce((n, t) => n + t.people - t.graded, 0)
  return (
    <div className="app crew jobs skills-page">
      <Top view={view} title="Crew" views={<CrewViews view={view} current="skills" />} heading="Skills" />
      <p className="hint">Open a skill to grade everyone who does it side by side. Grades are the office's own: crew never see them.</p>
      <section className="card" aria-label="Skills on the crew list">
        {tallies.length === 0 ? (
          <p className="empty">Nobody has a skill yet. Open one of the usual roles below and add the people who do it.</p>
        ) : (
          <>
            <p className="hint" role="status">
              {left === 0 ? 'Everyone is graded at everything they do.' : `${left} ${left === 1 ? 'grade' : 'grades'} still to give, the most first.`}
            </p>
            <ul className="skill-list">
              {tallies.map((t) => (
                <li key={skillKey(t.skill)}>
                  <a href={skillHref(t.skill)}>
                    <b>{t.skill}</b>
                    <span>
                      {t.people} {t.people === 1 ? 'person' : 'people'}
                    </span>
                    <span className="skill-left" data-done={t.graded === t.people ? 'yes' : 'no'}>
                      {t.graded === t.people ? 'All graded' : `${t.people - t.graded} to grade`}
                    </span>
                    <Icon name="next" className="chevron" />
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {unused.length > 0 && (
        <section className="card" aria-label="Roles nobody has yet">
          <h2>Nobody yet</h2>
          <p className="hint">The trade's usual roles that nobody on the crew list has. Open one to add the people who do it.</p>
          <ul className="skill-unused">
            {unused.map((r) => (
              <li key={r}>
                <a className="button" href={skillHref(r)}>
                  {r}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/**
 * One skill across everyone (ADR 0234, step 2). One job: grade the people who do this one thing against each other. A row
 * each, by name so none moves as it's graded, with what the office goes on (their department, how many jobs with us in the
 * role and when the last was) and the five grades; a press saves at once and says so on that row. Someone who does it but
 * isn't listed is added from the field under the rows. Nothing here is sent to anyone.
 */
function OneSkill({ view, typed }: { view: View; typed: string }) {
  const today = useToday()
  const crew = view.crew
  const people = graded(crew.people)
  // In the crew list's own spelling when anyone has it, else the usual role's, else as the address has it.
  const skill = skillTallies(people).find((t) => skillKey(t.skill) === skillKey(typed))?.skill ?? AV_ROLES.find((r) => skillKey(r) === skillKey(typed)) ?? typed.trim().replace(/\s+/g, ' ')
  const rows = withSkill(people, skill)
  const others = people.filter((p) => !rows.includes(p))
  const done = rows.filter((p) => gradeOf(p, skill) !== null).length
  const [saved, setSaved] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const { run, error } = useAct()
  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(null), SAVED_MS)
    return () => clearTimeout(t)
  }, [saved])
  const set = (p: PersonView, g: number) => {
    setSaved(null)
    void run(() => client.mutate('person.grade', { id: p.id, skill, grade: g })).then((ok) => ok && setSaved(p.id))
  }
  const add = (id: string) => {
    const p = others.find((x) => x.id === id)
    if (!p) return
    setAdded(null)
    void run(() => client.mutate('person.skill', { id, skill })).then((ok) => ok && setAdded(p.name))
  }
  return (
    <div className="app crew jobs skills-page">
      <Top
        view={view}
        title="Crew"
        up={{ steps: [CREW, SKILLS], here: skill }}
        heading={skill}
        sub={rows.length === 0 ? 'Nobody has it yet' : `${rows.length} ${rows.length === 1 ? 'person has' : 'people have'} it · ${done === rows.length ? 'all graded' : `${done} graded`}`}
      />
      <section className="card" aria-label={`Everyone who does ${skill}`}>
        {rows.length === 0 ? (
          <p className="empty">Nobody on the crew list has {skill} yet. Add the people who do it below, then grade them here.</p>
        ) : (
          <>
            <p className="hint">Each press saves. Grades are the office's own: nothing is sent to anyone, and crew never see them.</p>
            <ul className="skill-rows">
              {rows.map((p) => {
                const g = gradeOf(p, skill)
                const { jobs, last } = jobsAs(crew, p.id, skill, today)
                return (
                  <li key={p.id}>
                    <div className="skill-who">
                      <p>
                        <a href={`#crew/person/${encodeURIComponent(p.id)}/details`}>
                          <b>{p.name}</b>
                        </a>
                        <span className="grader-saved" role="status">
                          {saved === p.id && (
                            <>
                              <Icon name="done" /> Saved
                            </>
                          )}
                        </span>
                      </p>
                      <p className="hint">
                        {[p.department, jobs ? `${jobs} job${jobs === 1 ? '' : 's'} as ${skill}` : `no jobs as ${skill} yet`, last ? `last ${dayOf(last, true)}` : ''].filter(Boolean).join(' · ')}
                      </p>
                      <p className="hint skill-grade">
                        {g ? (
                          <>
                            <b>{GRADE_LABELS[g]}:</b> {GRADE_MEANS[g]}{' '}
                            <button type="button" className="link quiet" onClick={() => set(p, NOT_GRADED)} aria-label={`Clear ${p.name}'s grade`}>
                              Clear
                            </button>
                          </>
                        ) : (
                          'Not graded yet.'
                        )}
                      </p>
                    </div>
                    <GradePick label={`Grade for ${p.name} as ${skill}`} grade={g} onSet={(to) => set(p, to)} />
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <Refusal error={error} />
      </section>
      <section className="card" aria-label={`Add someone to ${skill}`}>
        <RecordPicker
          label={`Add someone to ${skill}`}
          records={others}
          value=""
          find={(all, text) => {
            const words = wordsOf(text)
            return all.filter((p) => found(p, words)).map((record) => ({ record }))
          }}
          meta={({ record: p }) => [p.department, p.skills.join(', ')].filter(Boolean).join(' · ')}
          keepOpen
          nothingFound={(t) => `Nobody without ${skill} matches “${t}”`}
          onPick={add}
          placeholder="Name, department or another skill"
          hint={`It goes on their skills, as on their page. Then grade them above.`}
        />
        <p className="hint" role="status">
          {added && `Added ${added}. ${firstName({ name: added })} is in the list above, not graded yet.`}
        </p>
      </section>
      <details className="card grade-key">
        <summary>What each grade means</summary>
        <dl>
          {GRADES.map((g) => (
            <div key={g}>
              <dt>
                <GradeBars grade={g} /> {GRADE_LABELS[g]}
              </dt>
              <dd>{GRADE_MEANS[g]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  )
}
