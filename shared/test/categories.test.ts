import { describe, expect, it } from 'vitest'
import { categoryFilters, categoryRows, renamed } from '../src/categories.ts'

/** Stock › Categories (ADR 0265), with categories as the live stock list writes them. */
const p = (id: string, category: string, department: 'audio' | 'staging' | 'lighting' = 'audio', mistake = false) => ({ id, category, department, mistake })

describe('the categories in use', () => {
  const models = [
    p('a', 'microphones'),
    p('b', 'microphones'),
    p('c', 'Microphones', 'lighting'),
    p('d', 'Pipe & Drpae', 'staging'),
    p('e', ''),
    p('f', 'Desks', 'audio', true),
  ]

  it('lists each once however it is capitalised, by how most write it, with its products and departments', () => {
    expect(categoryRows(models)).toEqual([
      {
        key: 'microphones',
        name: 'microphones',
        spellings: [
          { name: 'microphones', count: 2 },
          { name: 'Microphones', count: 1 },
        ],
        count: 3,
        departments: ['audio', 'lighting'],
      },
      { key: 'pipe & drpae', name: 'Pipe & Drpae', spellings: [{ name: 'Pipe & Drpae', count: 1 }], count: 1, departments: ['staging'] },
    ])
  })

  it('filters by department only where there are two to choose from', () => {
    expect(categoryFilters(categoryRows(models))[0]!.options.map((o) => o.key)).toEqual(['audio', 'lighting', 'staging'])
    expect(categoryFilters(categoryRows([p('a', 'Cables')]))).toEqual([])
  })

  it('renames every product in it that does not already say the new name', () => {
    expect(renamed(models, 'Microphones', 'Microphones').map((m) => m.id)).toEqual(['a', 'b'])
  })
})
