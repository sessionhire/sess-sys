import { describe, expect, it } from 'vitest'
import { freeForRole, type CallView, type CrewView } from '../src/sync/crew-view.ts'
import { gradeNeededOf, gradeNeededWords, nearRole, nearRoleBy, roleFit, gradedCount, gradeFromLevel, gradeLabel, gradeOf, gradesAfter, gradesCombined, NOT_GRADED, skillKey, skillTallies, withGrade, withSkill } from '../src/grades.ts'
import { vettingLine } from '../src/crew-departments.ts'

describe('grades on skills (ADR 0234)', () => {
  const aoife = { skills: ['LX op', 'Avo  Op', 'LED tech'], skillGrades: { 'lx op': 4, 'avo op': 5 }, level: 1 }

  it('reads a skill’s grade whatever its case or spacing', () => {
    expect(gradeOf(aoife, 'lx  OP')).toBe(4)
    expect(gradeOf(aoife, 'Avo op')).toBe(5)
    expect(skillKey('  LX   Op ')).toBe('lx op')
  })

  it('has none for a skill not graded, and none for one that is not theirs', () => {
    expect(gradeOf(aoife, 'LED tech')).toBeNull()
    expect(gradeOf(aoife, 'Rigger')).toBeNull()
    expect(gradeOf({ ...aoife, skillGrades: { rigger: 5 } }, 'Rigger')).toBeNull()
    expect(gradeLabel(null)).toBe('Not graded')
    expect(gradeLabel(4)).toBe('Senior')
  })

  it('lets an old level stand for each skill until the office grades it: 2 Junior, 3 Mid, 4 and 5 Senior, never Lead', () => {
    expect([0, 1, 2, 3, 4, 5].map(gradeFromLevel)).toEqual([null, null, 2, 3, 4, 4])
    const preferred = { skills: ['Audio', 'LX'], level: 5 }
    expect(gradeOf(preferred, 'Audio')).toBe(4)
    // The office's own grade wins, in either direction.
    expect(gradeOf({ ...preferred, skillGrades: { audio: 2 } }, 'Audio')).toBe(2)
    expect(gradeOf({ ...preferred, skillGrades: { audio: 2 } }, 'LX')).toBe(4)
  })

  it('keeps a cleared grade cleared, so the old level does not grade it again', () => {
    const cleared = withGrade(undefined, 'Audio', NOT_GRADED)
    expect(cleared).toEqual({ audio: 0 })
    expect(gradeOf({ skills: ['Audio'], level: 5, skillGrades: cleared }, 'Audio')).toBeNull()
  })

  it('grades one skill and leaves the others', () => {
    expect(withGrade({ 'lx op': 4 }, 'LED Tech', 3)).toEqual({ 'lx op': 4, 'led tech': 3 })
    // Anything that is not a grade is kept as not graded rather than stored.
    expect(withGrade({}, 'Audio', 9)).toEqual({ audio: 0 })
  })

  it('drops the grades of skills taken off', () => {
    expect(gradesAfter(['LX op'], { 'lx op': 4, 'avo op': 5 })).toEqual({ 'lx op': 4 })
    expect(gradesAfter(['LX op'], undefined)).toEqual({})
  })

  it('takes the higher grade of each skill when two people are one', () => {
    expect(gradesCombined([{ audio: 2, lx: 4 }, { audio: 3 }, undefined])).toEqual({ audio: 3, lx: 4 })
  })

  it('counts how many skills are graded', () => {
    expect(gradedCount(aoife)).toBe(2)
    expect(gradedCount({ skills: ['Audio', 'LX'], level: 3 })).toBe(2)
  })

  it('says only whether someone is vetted, now the level is not shown', () => {
    expect(vettingLine(0)).toBe('Applicant, not vetted')
    expect([1, 2, 5].map(vettingLine)).toEqual(['', '', ''])
  })
})

describe('one skill across everyone', () => {
  const people = [
    { name: 'Tomás', skills: ['LX op', 'Rigger'], skillGrades: { 'lx op': 5 } },
    { name: 'Aoife', skills: ['lx  op'], level: 3 },
    { name: 'Cian', skills: ['LX op', 'Audio tech'] },
    { name: 'Gone', skills: ['LX op', 'Rigger'], archived: true },
  ]
  it('lists each skill once, with who has it and how many are graded, the most left to grade first', () => {
    expect(skillTallies(people)).toEqual([
      { skill: 'LX op', people: 3, graded: 2 },
      { skill: 'Audio tech', people: 1, graded: 0 },
      { skill: 'Rigger', people: 1, graded: 0 },
    ])
  })
  it('finds everyone with a skill whatever its spelling, by name, never the archived', () => {
    expect(withSkill(people, 'LX Op').map((p) => p.name)).toEqual(['Aoife', 'Cian', 'Tomás'])
    expect(withSkill(people, 'Video')).toEqual([])
  })
})

describe('the grade a role needs', () => {
  const tomas = { name: 'Tomás', skills: ['LX op'], skillGrades: { 'lx op': 5 } }
  const aoife = { name: 'Aoife', skills: ['Lx-Op'], skillGrades: { 'lx-op': 4 } }
  const sean = { name: 'Seán', skills: ['LX op'], skillGrades: { 'lx op': 3 } }
  const niamh = { name: 'Niamh', skills: ['LX op'] }
  const cian = { name: 'Cian', skills: ['Audio tech'] }
  it('reads none, Trainee or an odd number as any', () => {
    expect(gradeNeededOf({})).toBeNull()
    expect(gradeNeededOf({ gradeNeeded: null })).toBeNull()
    expect(gradeNeededOf({ gradeNeeded: 1 })).toBeNull()
    expect(gradeNeededOf({ gradeNeeded: 4 })).toBe(4)
    expect(gradeNeededWords(4)).toBe('Senior or above')
    expect(gradeNeededWords(5)).toBe('Lead')
    expect(gradeNeededWords(null)).toBe('')
  })
  it('says who does the role and whether their grade meets it, however the skill is spelt', () => {
    expect(roleFit(aoife, 'LX op', 4)).toEqual({ does: true, grade: 4, meets: true })
    expect(roleFit(sean, 'LX op', 4)).toEqual({ does: true, grade: 3, meets: false })
    expect(roleFit(niamh, 'LX op', 4)).toEqual({ does: true, grade: null, meets: false })
    expect(roleFit(niamh, 'LX op', null)).toEqual({ does: true, grade: null, meets: true })
    expect(roleFit(cian, 'LX op', null)).toEqual({ does: false, grade: null, meets: false })
  })
})

describe('who is free for a role', () => {
  const person = (id: string, name: string, skills: string[], skillGrades: Record<string, number> = {}, more: object = {}) => ({ id, name, skills, skillGrades, level: 1, ...more })
  const offer = (personId: string, status: string, days: string[]) => ({ personId, status, days })
  const view = (calls: object[] = [], unavailability: object[] = []) =>
    ({
      people: [
        person('t', 'Tomás', ['LX op'], { 'lx op': 5 }),
        person('a', 'Aoife', ['Lx-Op'], { 'lx-op': 4 }),
        person('s', 'Seán', ['LX op'], { 'lx op': 3 }),
        person('n', 'Niamh', ['LX op']),
        person('c', 'Cian', ['Audio tech']),
        person('x', 'Gone', ['LX op'], { 'lx op': 5 }, { archived: true }),
        person('y', 'Applicant', ['LX op'], { 'lx op': 5 }, { level: 0 }),
      ],
      calls,
      unavailability,
    }) as unknown as CrewView
  const days = ['2027-01-10', '2027-01-11']
  it('counts those at the grade with nothing in the way, the highest grade first', () => {
    const r = freeForRole(view(), 'LX op', 4, days)
    expect(r.does).toBe(4)
    expect(r.free.map((p) => p.name)).toEqual(['Tomás', 'Aoife'])
    expect(r.under).toBe(2)
    expect(freeForRole(view(), 'LX op', null, days).free.map((p) => p.name)).toEqual(['Tomás', 'Aoife', 'Seán', 'Niamh'])
    expect(freeForRole(view(), 'Juggler', null, days)).toEqual({ does: 0, free: [], under: 0 })
  })
  it('leaves out anyone with a day off or another job on any of the days, and whoever is already on the call', () => {
    const elsewhere = { id: 'other', status: 'open', project: 'Elsewhere', offers: [offer('a', 'offered', ['2027-01-11'])] }
    const away = [{ personId: 't', start: '2027-01-10', end: '2027-01-10', note: '' }]
    expect(freeForRole(view([elsewhere], away), 'LX op', 4, days).free).toEqual([])
    const mine = { id: 'mine', status: 'open', project: 'Here', offers: [offer('t', 'confirmed', days), offer('s', 'declined', days)] }
    const r = freeForRole(view([mine]), 'LX op', 4, days, mine as unknown as CallView)
    expect(r.free.map((p) => p.name)).toEqual(['Aoife'])
    expect(r.under).toBe(2)
  })
})

describe("a role's price and pay by grade (ADR 0236)", () => {
  it('takes the grade’s own where it has one, else the role’s', async () => {
    const { gradeRatesWith, payAtGrade, priceAtGrade, tidyGradeRates } = await import('../src/quotes.ts')
    const role = { dayCents: 42000, payCents: 28000, byGrade: { 5: { dayCents: 52000 }, 2: { payCents: 20000 } } }
    expect([priceAtGrade(role, 5), priceAtGrade(role, 4), priceAtGrade(role, null), priceAtGrade(undefined, 5)]).toEqual([52000, 42000, 42000, undefined])
    expect([payAtGrade(role, 5), payAtGrade(role, 2), payAtGrade(role, undefined)]).toEqual([28000, 20000, 28000])
    // One grade changes without the others; clearing both of a grade's figures drops the grade.
    expect(gradeRatesWith(role.byGrade, [{ grade: 5, payCents: 36000 }, { grade: 2, payCents: null }])).toEqual({ 5: { dayCents: 52000, payCents: 36000 } })
    expect(tidyGradeRates({ 1: { dayCents: 5 }, 3: { dayCents: -1 }, 4: { payCents: 1.5 }, 5: {} })).toEqual({})
  })
})

describe('near a role', () => {
  it("finds who has a skill that is part of the role, or works in its department, where nobody's skill says it (audit of 22 December 2026, finding 30)", () => {
    const p = (skills: string[], department: string | null = null) => ({ skills, department })
    // A skill that is part of the role, or the role part of a skill: whole words, however they're cased.
    expect(nearRole(p(['Audio']), 'Audio tech')).toBe('has Audio')
    expect(nearRole(p(['LX op']), 'lx')).toBe('has LX op')
    expect(nearRole(p(['Audiovisual']), 'Audio tech')).toBeNull()
    expect(nearRole(p(['Rigging']), 'Audio tech')).toBeNull()
    // The department the role is asked for in: theirs, or one of their skills.
    expect(nearRole(p(['Rigging'], 'Audio'), 'FOH engineer', 'audio')).toBe('in audio')
    expect(nearRole(p(['audio']), 'FOH engineer', 'Audio')).toBe('has audio')
    expect(nearRole(p(['Rigging'], 'LX'), 'FOH engineer', 'Audio')).toBeNull()
    expect(nearRole(p(['Audio']), '  ')).toBeNull()
  })

  it("says how near, so the nearest are listed first (audit of 1 January 2027)", () => {
    const p = (skills: string[], department: string | null = null) => ({ skills, department })
    // For "Audio tech No.2", "Audio tech" shares two of its words and plain "Audio" one: of someone's skills, the nearest is the one said.
    expect(nearRoleBy(p(['Audio']), 'Audio tech No.2')).toEqual({ why: 'has Audio', shares: 1 })
    expect(nearRoleBy(p(['Audio tech']), 'Audio tech No.2')).toEqual({ why: 'has Audio tech', shares: 2 })
    expect(nearRoleBy(p(['Audio', 'Rigging', 'Audio tech']), 'Audio tech No.2')).toEqual({ why: 'has Audio tech', shares: 2 })
    // The role inside a longer skill shares all of the role's words.
    expect(nearRoleBy(p(['LX op']), 'lx')).toEqual({ why: 'has LX op', shares: 1 })
    // The department alone shares none, so it comes after any skill that does.
    expect(nearRoleBy(p(['Rigging'], 'Audio'), 'FOH engineer', 'audio')).toEqual({ why: 'in audio', shares: 0 })
    expect(nearRoleBy(p(['Rigging']), 'Audio tech')).toBeNull()
  })
})
