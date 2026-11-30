/**
 * Grades on skills (ADR 0234): how well someone does each thing they do, in place of one level for the whole person. The
 * office's own judgement, read by whoever read the level and never by crew. What a role needs is matched against them
 * when crew are chosen for it.
 */

/** The grades, lowest first. Numbers in storage, so "at least Senior" is a comparison; words on every screen. */
export const GRADES = [1, 2, 3, 4, 5] as const
export type Grade = (typeof GRADES)[number]
/** Kept on a skill whose grade was cleared, so an old level never grades it again. */
export const NOT_GRADED = 0

export const GRADE_LABELS: Record<Grade, string> = { 1: 'Trainee', 2: 'Junior', 3: 'Mid', 4: 'Senior', 5: 'Lead' }
/** What each grade means, so two people in the office grade alike. Each follows "Senior:". */
export const GRADE_MEANS: Record<Grade, string> = {
  1: 'learning it, never sent on their own.',
  2: 'does it with someone senior on the job.',
  3: 'does it on their own on a straightforward job.',
  4: 'does it on their own on any job.',
  5: 'runs the department on a job.',
}
export const gradeLabel = (grade: Grade | null) => (grade ? GRADE_LABELS[grade] : 'Not graded')

/** A skill as grades are kept under it: "LX  Op" and "lx op" are one skill. */
export const skillKey = (skill: string) => skill.trim().replace(/\s+/g, ' ').toLowerCase()

export const isGrade = (n: unknown): n is Grade => typeof n === 'number' && (GRADES as readonly number[]).includes(n)

/**
 * The grade an old level stands for on each of someone's skills until the office grades it: Level 2 Junior, 3 Mid, 4 and
 * 5 Senior. Level 1 was everyone's until changed and Level 0 an applicant, so neither says anything about a skill.
 * Never Lead: nobody runs a department on the strength of a number that meant "preferred".
 */
export function gradeFromLevel(level: number | undefined): Grade | null {
  if (!level || level < 2) return null
  return level >= 4 ? 4 : (level as Grade)
}

/** How someone is graded at one of their skills: the office's grade, or else what their old level stands for. None when not graded, or not a skill of theirs. */
export function gradeOf(p: { skills: readonly string[]; skillGrades?: Readonly<Record<string, number>>; level?: number }, skill: string): Grade | null {
  const key = skillKey(skill)
  if (!key || !p.skills.some((s) => skillKey(s) === key)) return null
  const set = p.skillGrades?.[key]
  if (set !== undefined) return isGrade(set) ? set : null
  return gradeFromLevel(p.level)
}

/** The grades kept once the skills are these: only those of skills still held, so a skill taken off and put back starts ungraded. */
export function gradesAfter(skills: readonly string[], grades: Readonly<Record<string, number>> | undefined): Record<string, number> {
  const keys = new Set(skills.map(skillKey))
  return Object.fromEntries(Object.entries(grades ?? {}).filter(([k, v]) => keys.has(k) && (v === NOT_GRADED || isGrade(v))))
}

/** The grades with one skill graded, or its grade cleared (kept as not graded, so an old level stops standing in for it). */
export function withGrade(grades: Readonly<Record<string, number>> | undefined, skill: string, grade: number): Record<string, number> {
  return { ...(grades ?? {}), [skillKey(skill)]: isGrade(grade) ? grade : NOT_GRADED }
}

/** Two people's grades as one person's (ADR 0055): the higher of each. */
export function gradesCombined(all: readonly (Readonly<Record<string, number>> | undefined)[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const grades of all) for (const [k, v] of Object.entries(grades ?? {})) out[k] = Math.max(out[k] ?? NOT_GRADED, v)
  return out
}

/** How many of someone's skills have a grade, for "2 of 5 graded". */
export const gradedCount = (p: { skills: readonly string[]; skillGrades?: Readonly<Record<string, number>>; level?: number }) => p.skills.filter((s) => gradeOf(p, s) !== null).length
