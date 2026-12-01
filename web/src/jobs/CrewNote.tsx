import { eachDay, firstName, freeForRole, gradeNeededOf, gradeNeededWords, namesInWords, type CrewView, type JobView, type QuoteLine } from '@sh/shared'
import { skillHref } from '../crew/SkillGrades.tsx'

/** A crew line's role without its phase: "LX op (Show)" is LX op. */
export const roleOfLine = (l: Pick<QuoteLine, 'what'>) => l.what.replace(/\s*\([^)]*\)\s*$/, '').trim()

/** How many names a line says before "and N more". */
const NAMED = 3

/**
 * Who could fill a quote's crew line (ADR 0234, step 4), under the line as a kit line says what's short. One job: know
 * before the quote goes whether the crew it prices can be found. It counts those who have the role as a skill, at the grade
 * its call needs, with nothing in the way on its days: quiet when there are enough, amber when there are too few or none.
 * A role nobody has as a skill says nothing until the line is opened, so a crew list with few skills isn't all amber.
 * Nothing here picks or asks anyone.
 */
export function CrewNote({ l, crew, job, today, full }: { l: QuoteLine; crew: CrewView; job: JobView; today: string; full: boolean }) {
  if (l.kind !== 'crew' || l.extra) return null
  const role = roleOfLine(l)
  if (!role) return null
  // Its call's days and grade when it was built from one, else the job's days at any grade.
  const call = l.ref ? crew.calls.find((c) => c.id === l.ref && c.status === 'open') : undefined
  const days = call ? call.days : job.span ? eachDay(job.span.start, job.span.end) : []
  if (!days.length || days[days.length - 1]! < today) return null
  const need = call ? gradeNeededOf(call) : null
  const { does, free, under } = freeForRole(crew, role, need, days, call)
  const when = call ? 'on its days' : "on the job's days"
  if (does === 0)
    return full ? (
      <p className="kit-note hint">
        Nobody has {role} as a skill yet, so there's nobody to count as free. <a href={skillHref(role)}>Add the people who do it</a>.
      </p>
    ) : null
  const held = call ? Math.min(...call.days.map((d) => call.heldByDay[d] ?? 0)) : 0
  const left = Math.max(0, l.qty - held)
  if (left === 0) return full ? <p className="kit-note hint">All {l.qty} booked.</p> : null
  const at = need ? ` at ${gradeNeededWords(need)}` : ''
  const names = free.length ? `: ${namesInWords([...free.slice(0, NAMED).map(firstName), ...(free.length > NAMED ? [`${free.length - NAMED} more`] : [])])}` : ''
  const below = under ? ` ${under} more ${under === 1 ? 'is' : 'are'} free below the grade or not graded yet.` : ''
  const still = held ? ' still' : ''
  if (free.length === 0)
    return (
      <p className="kit-note warn-line">
        Nobody who does {role}
        {at} is free {when}.{below}
      </p>
    )
  if (free.length < left)
    return (
      <p className="kit-note warn-line">
        Only {free.length} of the {left}
        {still} needed {free.length === 1 ? 'is' : 'are'} free{at} {when}
        {names}.{below}
      </p>
    )
  return (
    <p className="kit-note hint">
      {free.length} free{at} {when}, for the {left}
      {still} needed{names}.
    </p>
  )
}
