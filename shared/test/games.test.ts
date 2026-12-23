import { describe, expect, it } from 'vitest'
import { bestScores, cableFloor, cableGoes, EXAMPLE_WEIGHTS, fewestPieces, foundGames, GAME_IDS, gameFromSearch, gameRank, GAMES, trussRound, weighable } from '../src/games.ts'

describe('the hidden games (ADR 0232)', () => {
  it('names every game once, with three lines to read and three rising scores', () => {
    expect(GAMES.map((g) => g.id)).toEqual([...GAME_IDS])
    expect(new Set(GAMES.map((g) => g.name)).size).toBe(GAMES.length)
    for (const g of GAMES) {
      expect(g.how).toHaveLength(3)
      expect(g.ranks[0]).toBeLessThan(g.ranks[1])
      expect(g.ranks[1]).toBeLessThan(g.ranks[2])
    }
  })

  it('reads a score as a rank, with the next one and how far along', () => {
    expect(gameRank(0, [100, 200, 300])).toEqual({ name: 'Work experience', next: { name: 'Local crew', at: 100 }, share: 0 })
    expect(gameRank(150, [100, 200, 300])).toEqual({ name: 'Local crew', next: { name: 'Crew chief', at: 200 }, share: 0.5 })
    expect(gameRank(300, [100, 200, 300])).toEqual({ name: 'Production manager', share: 1 })
  })

  it('opens a game from search only for its whole name or its hiding word', () => {
    expect(gameFromSearch('  Follow  Spot ')?.id).toBe('spot')
    expect(gameFromSearch('truss')?.id).toBe('truss')
    expect(gameFromSearch('patch')?.id).toBe('patch')
    expect(gameFromSearch('motor')?.id).toBe('rig')
    // Looser than that is a search for kit, not for a game.
    expect(gameFromSearch('truss 2 m')).toBeUndefined()
    expect(gameFromSearch('van')).toBeUndefined()
    expect(gameFromSearch('')).toBeUndefined()
  })

  it('reads what the device kept, and nothing from what it cannot read', () => {
    expect(foundGames('["mix","van","nope"]')).toEqual(['van', 'mix'])
    expect(foundGames('{"van":1}')).toEqual([])
    expect(foundGames('not json')).toEqual([])
    expect(foundGames(null)).toEqual([])
    expect(bestScores('{"van":120.4,"mix":-3,"nope":9,"spot":"12"}')).toEqual({ van: 120 })
    expect(bestScores('[1]')).toEqual({})
    expect(bestScores('oops')).toEqual({})
  })

  it('weighs the stock list’s own products when enough of them have a weight, and says when it falls back to examples', () => {
    const few = weighable([{ name: 'Sub', weightKg: 48 }, { name: 'Mic', weightKg: 0.3 }, { name: 'Stand', weightKg: null }])
    expect(few.real).toBe(false)
    expect(few.kit).toEqual([...EXAMPLE_WEIGHTS])

    const models = [0.3, 0.5, 1, 2, 4, 8, 16, 32, 64].map((kg, i) => ({ name: `Thing ${i}`, weightKg: kg }))
    const real = weighable([
      ...models,
      { name: 'Thing 0', weightKg: 99 },
      { name: 'Retired', weightKg: 5, archived: true },
      { name: 'No weight', weightKg: null },
      { name: 'Nothing', weightKg: 0 },
      { name: 'XLR', weightKg: 0.7, lengthM: 10 },
    ])
    expect(real.real).toBe(true)
    // One of each name, the first; the length is part of a cable's name; nothing without a weight or retired.
    expect(real.kit.map((k) => k.name)).toEqual([...models.map((m) => m.name), 'XLR 10 m'])
    expect(real.kit.find((k) => k.name === 'Thing 0')?.kg).toBe(0.3)

    // Nine products all the same weight can't be asked against each other.
    expect(weighable(models.map((m) => ({ ...m, weightKg: 10 }))).real).toBe(false)
  })

  it('makes a floor whose lights can all be reached with the cable on the drum, across a walkway only at its ramps', () => {
    let n = 7
    const rnd = () => ((n = (n * 48271) % 2147483647), n / 2147483647)
    for (let round = 1; round <= 14; round++) {
      for (let i = 0; i < 40; i++) {
        const f = cableFloor(round, rnd)
        expect(f.way[0]).toBe(f.from)
        expect(new Set(f.way).size).toBe(f.way.length)
        expect(f.way.length - 1).toBe(f.cable)
        expect(f.lights.every((l) => f.way.includes(l))).toBe(true)
        expect(new Set(f.lights).size).toBe(f.lights.length)
        expect(f.way.slice(1).every((to, k) => cableGoes(f, f.way[k]!, to))).toBe(true)
        expect(f.set.some((s) => f.way.includes(s))).toBe(false)
        expect(f.ramps.every((r) => Math.floor(r / f.cols) === f.walkway)).toBe(true)
      }
    }
    // Not through the set, not off the end of a row into the next, not on a walkway but at a ramp, and not along it.
    const f = { cols: 4, rows: 4, from: 12, lights: [0], set: [13], walkway: 1, ramps: [4, 5], cable: 9, way: [] }
    expect([cableGoes(f, 12, 13), cableGoes(f, 11, 12), cableGoes(f, 10, 6), cableGoes(f, 4, 5), cableGoes(f, 8, 4), cableGoes(f, 4, 0)]).toEqual([false, false, false, false, true, true])
  })

  it('sets a span that the rack can bridge, and knows the fewest pieces that do', () => {
    expect(fewestPieces([6, 4, 2, 2, 1], 8)).toBe(2)
    expect(fewestPieces([6, 6], 5)).toBe(3)
    for (let round = 1; round <= 12; round++) {
      // The same numbers each run: a sequence that walks through every choice.
      let n = round * 7
      const rnd = () => ((n = (n * 73 + 41) % 101), n / 101)
      const { target, stock, par } = trussRound(round, rnd)
      expect(stock).toEqual([...stock].sort((a, b) => b - a))
      expect(stock.length).toBe(Math.min(3 + Math.floor(round / 2), 6) + 3)
      expect(par).toBeLessThanOrEqual(stock.length - 3)
      expect(fewestPieces(stock, target)).toBe(par)
    }
  })
})
