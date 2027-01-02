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

type Graded = { skills: readonly string[]; skillGrades?: Readonly<Record<string, number>>; level?: number }

/** One skill on the crew list, as the page that grades it across everyone lists it: who has it, and how many of them are graded. */
export interface SkillTally {
  /** In the spelling most people have. */
  skill: string
  people: number
  graded: number
}

/**
 * Every skill anyone not archived has, each once whatever its case or spacing, with how many have it and how many of
 * those are graded: those with the most still to grade first, then the most people, then by name, so the list is the
 * office's grading left to do.
 */
export function skillTallies(people: readonly (Graded & { archived?: boolean })[]): SkillTally[] {
  const tallies = new Map<string, { spellings: Map<string, number>; people: number; graded: number }>()
  for (const p of people) {
    if (p.archived) continue
    const seen = new Set<string>()
    for (const raw of p.skills) {
      const key = skillKey(raw)
      if (!key || seen.has(key)) continue
      seen.add(key)
      const t = tallies.get(key) ?? { spellings: new Map<string, number>(), people: 0, graded: 0 }
      t.people++
      if (gradeOf(p, raw) !== null) t.graded++
      const spelt = raw.trim().replace(/\s+/g, ' ')
      t.spellings.set(spelt, (t.spellings.get(spelt) ?? 0) + 1)
      tallies.set(key, t)
    }
  }
  const spelling = (s: Map<string, number>) => [...s].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]
  return [...tallies.values()]
    .map((t) => ({ skill: spelling(t.spellings), people: t.people, graded: t.graded }))
    .sort((a, b) => b.people - b.graded - (a.people - a.graded) || b.people - a.people || a.skill.localeCompare(b.skill))
}

/** Everyone not archived who has a skill, by name: the rows graded side by side. They stay in this order as they're graded, so a row never moves under a thumb. */
export function withSkill<P extends Graded & { name: string; archived?: boolean }>(people: readonly P[], skill: string): P[] {
  const key = skillKey(skill)
  return people.filter((p) => !p.archived && p.skills.some((s) => skillKey(s) === key)).sort((a, b) => a.name.localeCompare(b.name))
}

/** A role or skill as the two are matched: "Stage hand", "stagehand" and "Stage-hand" are one. */
export const roleWordsOf = (role: string) => role.trim().replace(/[\s-]+/g, '').toLowerCase()

/** The grades a role can ask for: Junior up. Trainee or above is everyone graded, which "Any" already says. */
export const GRADES_NEEDED = [2, 3, 4, 5] as const

/** The grade a call needs, reading none, or one synced before, as any. */
export const gradeNeededOf = (c: { gradeNeeded?: number | null }): Grade | null => (isGrade(c.gradeNeeded) && c.gradeNeeded >= 2 ? c.gradeNeeded : null)

/** "Senior or above", "Lead", or nothing for any: the grade a role needs, in words. */
export const gradeNeededWords = (need: Grade | null) => (!need ? '' : need === 5 ? GRADE_LABELS[5] : `${GRADE_LABELS[need]} or above`)

/** How someone fits a role at the grade it needs (ADR 0234): whether it's one of their skills, their grade at it, and whether that meets the need. */
export interface RoleFit {
  /** The role is one of their skills, however each is spelt. */
  does: boolean
  /** Their grade at it; none when not graded, or not theirs. */
  grade: Grade | null
  /** They do it at the grade needed: anyone who does it when any grade will do, else only those graded that or above. */
  meets: boolean
}
export function roleFit(p: Graded, role: string, need: Grade | null): RoleFit {
  const words = roleWordsOf(role)
  const skill = words ? p.skills.find((s) => roleWordsOf(s) === words) : undefined
  if (skill === undefined) return { does: false, grade: null, meets: false }
  const grade = gradeOf(p, skill)
  return { does: true, grade, meets: need === null || (grade !== null && grade >= need) }
}

const wordsIn = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}&+]+/u).filter(Boolean)

/**
 * Near a role without having it as a skill (audit of 22 December 2026, finding 30): suggestions matched a role's words to a
 * skill's exactly, so "Audio tech" found nobody while 28 people had "Audio". Someone is near it when a skill of theirs is
 * part of the role ("Audio" in "Audio tech") or the role part of a skill ("LX" in "LX op"), whole words only, or when they
 * work in, or have as a skill, the department the role is asked for in. Says why, in a few words, or nothing: never a
 * grade, since nobody has graded them at this.
 */
export function nearRole(p: { skills: readonly string[]; department?: string | null }, role: string, department?: string | null): string | null {
  return nearRoleBy(p, role, department)?.why ?? null
}

/**
 * The same, with how near: how many of the role's words the skill shares, so those nearest are listed first (audit of 1 January
 * 2027: for "Audio tech No.2", people with plain "Audio" stood above the one with "Audio tech"). Of someone's skills, the
 * nearest is the one said. The department alone shares none.
 */
export function nearRoleBy(p: { skills: readonly string[]; department?: string | null }, role: string, department?: string | null): { why: string; shares: number } | null {
  const want = wordsIn(role)
  if (!want.length) return null
  const within = (a: string[], b: string[]) => a.length > 0 && a.every((w) => b.includes(w))
  let best: { why: string; shares: number } | null = null
  for (const s of p.skills) {
    const have = wordsIn(s)
    // The role inside a skill shares all of the role's words; a skill inside the role, its own.
    const shares = within(want, have) ? want.length : within(have, want) ? have.length : 0
    if (shares > (best?.shares ?? 0)) best = { why: `has ${s.trim()}`, shares }
  }
  if (best) return best
  const dept = department?.trim().toLowerCase()
  if (!dept) return null
  if (p.department?.trim().toLowerCase() === dept) return { why: `in ${department!.trim()}`, shares: 0 }
  const skill = p.skills.find((s) => s.trim().toLowerCase() === dept)
  return skill ? { why: `has ${skill.trim()}`, shares: 0 } : null
}
