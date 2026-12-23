import { newId } from '@sh/shared'
import { afterEach, expect, it } from 'vitest'
import { pgliteDb, type Db } from '../src/db.ts'
import { FINANCE } from '../src/finance/schema.ts'
import { runMigrations } from '../src/migrations.ts'
import { MODULES } from '../src/modules.ts'

/**
 * Kit already on jobs put under what it came with (ADR 0310): the one time the server works it out, from lines as the live
 * database had them on 23 December 2026, when a video rack and its eight accessories were nine lines side by side.
 */

let db: Db | undefined
afterEach(() => db?.close())

const STEP = FINANCE.migrations.findIndex((m) => m.includes('kit_sets'))

it('puts accessories added with their product under it, and a package’s kit under its name, once', async () => {
  db = await pgliteDb()
  for (const mod of MODULES.slice(0, MODULES.indexOf(FINANCE))) await runMigrations(db, mod)
  await runMigrations(db, FINANCE, STEP)
  await db.query(`INSERT INTO projects (id, name, status) VALUES ('job', 'Gala', 'confirmed'), ('other', 'Fair', 'confirmed')`)
  for (const id of ['rack', 'mx40', 'switch', 'panel', 'mic'])
    await db.query(`INSERT INTO models (id, name, department, tracking) VALUES ($1, $1, 'video', 'bulk')`, [id])
  await db.query(`UPDATE models SET accessories = '[{"modelId":"mx40","qty":1},{"modelId":"switch","qty":1}]' WHERE id = 'rack'`)
  await db.query(`INSERT INTO packages (id, name, department, day_cents) VALUES ('p', 'Mic package', 'audio', 0)`)
  const at = (ms: number) => (Date.UTC(2026, 11, 23, 12, 20) + ms).toString(36).padStart(9, '0') + newId().slice(9)
  const id = { rack: at(0), mx40: at(1), switch: at(2), panel: at(3), later: at(600_000), other: at(4), mic: at(5), quoted: at(6) }
  const add = async (line: string, job: string, model: string, notes = '') => {
    await db!.query(`INSERT INTO kit_lines (id, project_id, model_id, qty, notes) VALUES ($1, $2, $3, 1, $4)`, [line, job, model, notes])
    await db!.query(`INSERT INTO changes (entity, entity_id, op, data) VALUES ('kitLine', $1, 'put', $2)`, [line, JSON.stringify({ id: line, projectId: job, phaseId: null, modelId: model, qty: 1, subhireQty: 0, supplier: '', notes })])
  }
  await add(id.rack, 'job', 'rack')
  await add(id.mx40, 'job', 'mx40')
  await add(id.switch, 'job', 'switch')
  await add(id.panel, 'job', 'panel') // Added at the same time, but it isn't one of the rack's.
  await add(id.later, 'job', 'mx40') // One of the rack's, but added on its own ten minutes after.
  await add(id.other, 'other', 'mx40') // On another job.
  await add(id.quoted, 'job', 'switch', 'From the quote')
  await add(id.mic, 'job', 'mic', 'Mic package')

  await runMigrations(db, FINANCE)
  const { rows } = await db.query<{ id: string; under_id: string | null; package_name: string; notes: string }>(`SELECT id, under_id, package_name, notes FROM kit_lines`)
  const by = new Map(rows.map((r) => [r.id, [r.under_id, r.package_name, r.notes]]))
  expect(by.get(id.mx40)).toEqual([id.rack, '', ''])
  expect(by.get(id.switch)).toEqual([id.rack, '', ''])
  expect(by.get(id.mic)).toEqual([null, 'Mic package', ''])
  for (const alone of [id.rack, id.panel, id.later, id.other]) expect(by.get(alone)).toEqual([null, '', ''])
  expect(by.get(id.quoted)).toEqual([null, '', 'From the quote'])

  // Each device is told of the three that moved, whole, and of nothing else.
  const { rows: told } = await db.query<{ entity_id: string; data: Record<string, unknown> }>(`SELECT entity_id, data FROM changes WHERE entity = 'kitLine' ORDER BY seq OFFSET 8`)
  expect(told.map((t) => t.entity_id).sort()).toEqual([id.mx40, id.switch, id.mic].sort())
  expect(told.find((t) => t.entity_id === id.mx40)!.data).toMatchObject({ projectId: 'job', modelId: 'mx40', qty: 1, under: id.rack, package: '', notes: '' })
})
