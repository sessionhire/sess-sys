import { describe, expect, it } from 'vitest'
import { gradedCount, gradeFromLevel, gradeLabel, gradeOf, gradesAfter, gradesCombined, NOT_GRADED, skillKey, withGrade } from '../src/grades.ts'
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
