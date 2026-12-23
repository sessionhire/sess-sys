import { describe, expect, it } from 'vitest'
import { CHECKED, checkedOf, COMMAND_NAMES, commandSchemas, ENTITY_NAMES, isTyped, NOT_CHECKED, type CommandName } from '../src/index.ts'

/**
 * Every box a person can change is checked for a clash, or says why it isn't (audit of 22 December 2026, finding 2). These
 * fail when a command or a box is added and forgotten, which is how the office's notes, an emergency contact and a rack's
 * layout came to be saved over without a word.
 */

type Def = { type: string; innerType?: { _zod: { def: Def } }; in?: { _zod: { def: Def } }; shape?: Record<string, { _zod: { def: Def } }>; options?: { _zod: { def: Def } }[] }
const defOf = (s: unknown) => (s as { _zod: { def: Def } })._zod.def
/** What a schema holds, under anything that wraps it: optional, a default, a transform. */
function inside(d: Def): Def {
  if (d.innerType) return inside(d.innerType._zod.def)
  if (d.type === 'pipe' && d.in) return inside(d.in._zod.def)
  return d
}
/** Every name a command's arguments can have. */
function argsOf(name: CommandName): string[] {
  const d = inside(defOf(commandSchemas[name]))
  const shapes = d.type === 'union' ? d.options!.map((o) => inside(o._zod.def)) : [d]
  return [...new Set(shapes.flatMap((s) => Object.keys(s.shape ?? {})))]
}

const checked = Object.keys(CHECKED) as (keyof typeof CHECKED)[]

describe('what is checked for a clash', () => {
  it('has every command in one list or the other, and none in both', () => {
    const missing = COMMAND_NAMES.filter((n) => !Object.hasOwn(CHECKED, n) && !Object.hasOwn(NOT_CHECKED, n))
    expect(missing, 'Add each to CHECKED in shared/src/checked.ts with its fields in words, or to NOT_CHECKED with why two people could not save over each other').toEqual([])
    expect(checked.filter((n) => Object.hasOwn(NOT_CHECKED, n))).toEqual([])
    const known = new Set<string>(COMMAND_NAMES)
    expect([...checked, ...Object.keys(NOT_CHECKED)].filter((n) => !known.has(n))).toEqual([])
    for (const why of Object.values(NOT_CHECKED)) expect(why).toMatch(/^[A-Z].+\.$/)
  })

  it.each(checked)('%s has every box it sets, or why one is not a box', (name) => {
    const c = checkedOf(name)!
    const args = argsOf(name)
    const said = [...Object.keys(c.fields), ...Object.keys(c.also ?? {})]
    expect(args.filter((a) => a !== 'id' && !said.includes(a)), `${name} sets these too: add each to its fields in words, or under also with why it isn't one`).toEqual([])
    expect(said.filter((a) => !args.includes(a)), `${name} has no such arguments`).toEqual([])
    expect(Object.keys(c.fields).filter((f) => Object.hasOwn(c.also ?? {}, f))).toEqual([])
    expect(ENTITY_NAMES).toContain(c.entity)
    // The record is found by an id: the change's own, or one worked out from it.
    if (!args.includes('id')) expect(c.idOf, `${name} carries no id, so it needs idOf`).toBeDefined()
    expect(c.what(undefined)).toBeTruthy()
    expect(c.what({})).toBeTruthy()
  })

  it('says each box in words that follow "the"', () => {
    for (const name of checked) for (const [f, words] of Object.entries(checkedOf(name)!.fields)) expect(words, `${name}.${f}`).not.toMatch(/^$|^(the|a|an|what|where|when|how|whether|who|their|our|my|this) |\.$/i)
  })

  it('knows which boxes hold words someone typed, to give them back', () => {
    // Picked, not typed: a record by its id, a day, a time, and the survey the server read the fuel price from.
    const PICKED = /Id$|(Day|On|By|At|Time)$|^(start|end|on|from|day|expires|patDue|arrived|left|fuelMonth)$/
    for (const name of checked) {
      const shape = inside(defOf(commandSchemas[name])).shape!
      for (const f of Object.keys(checkedOf(name)!.fields)) {
        const kind = inside(shape[f]!._zod.def).type
        if (kind !== 'string' || PICKED.test(f)) continue
        expect(isTyped(f), `${name}.${f} is typed: add it to TYPED, or to the short ones, in shared/src/clashes.ts`).toBe(true)
      }
    }
  })
})
