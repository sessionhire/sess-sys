import { colourKey, mergedProduct, mergeProductsRefusal, PRODUCT_PHOTOS_MOST, type CommandArgs, type EntityName, type Model, type PackageItem, type QuoteLine } from '@sh/shared'
import { randomUUID } from 'node:crypto'
import { queueFile } from '../documents/store.ts'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import type { Queryable } from '../db.ts'
import { getPackage, getProductPrice, getQuote } from '../finance/store.ts'
import { getProject } from '../projects/store.ts'
import { getCount } from './counts.ts'
import { getFault } from './faults.ts'
import { adjust, moveAccessories } from './handlers.ts'
import { getKitLine } from './kit.ts'
import { getMovement } from './moves.ts'
import { getConsumable, getConsumableUse } from '../consumables/store.ts'
import { getLoadOut } from '../load-outs/store.ts'
import { getSlot } from './racks.ts'
import { getAsset, getLabelRun, getModel, keptProduct, productTaken } from './store.ts'
import { moveOrderLines } from '../subhire/store.ts'

/**
 * Combining products that are the same thing (ADR 0231). One is kept; every
 * record of the others becomes its, told to devices as it moves. The others
 * keep their rows, marked as added by mistake and saying which product they
 * are now, so nothing that names them is ever left pointing at nothing: the
 * history reads them, and a code printed with their number still opens the
 * kept one. The list is every place a product's id is kept (its foreign
 * keys, and the records that hold one in their JSON); a new one goes here
 * too, or combining leaves it with a product out of every list.
 */

/** Records that name a product by a column, each read again for devices. */
const MOVED: readonly { table: string; column: string; entity: EntityName; read: (q: Queryable, id: string) => Promise<unknown> }[] = [
  { table: 'assets', column: 'model_id', entity: 'asset', read: getAsset },
  { table: 'kit_lines', column: 'model_id', entity: 'kitLine', read: getKitLine },
  { table: 'movements', column: 'model_id', entity: 'movement', read: getMovement },
  { table: 'consumable_uses', column: 'model_id', entity: 'consumableUse', read: getConsumableUse },
  { table: 'faults', column: 'model_id', entity: 'fault', read: getFault },
  { table: 'label_runs', column: 'model_id', entity: 'labelRun', read: getLabelRun },
  { table: 'rack_slots', column: 'model_id', entity: 'rackSlot', read: getSlot },
  { table: 'rack_slots', column: 'rack_id', entity: 'rackSlot', read: getSlot },
]

/**
 * Every column in the database that says a product, and that combining moves to the one kept: the list above and the
 * ones with a way of their own below. A test asks the database for them all (combine-places.test.ts), so a table made
 * later can't be forgotten (audit of 1 January 2027); what's kept inside a record's JSON has no such list, and the same
 * test searches every table for the old product after a combine.
 */
export const PRODUCT_MOVED: readonly string[] = [
  ...MOVED.map((m) => `${m.table}.${m.column}`),
  'consumables.model_id',
  'kit_names.model_id',
  'model_photos.model_id',
  'product_prices.model_id',
  'rms_accessories_dropped.model_id',
  'stock.model_id',
]
/** And the ones that stay, each with why. */
export const PRODUCT_LEFT: Record<string, string> = {
  'models.merged_into': 'Which product the one going is now: what every old code and record of it is read by.',
}

/** The fields of a command that name a product, which a phone offline since a combining still sends the old product's id in. */
const NAMES_A_PRODUCT = new Set(['modelId', 'rackId', 'panel'])

/**
 * A change from a phone that was offline while products were combined,
 * made to the product kept (ADR 0231): a count, a scan, kit on a job or a
 * line on a quote for one that is now part of another is for that other.
 * A change to a product itself (model.update and the like, by its own id)
 * isn't moved, as it could carry the old one's name onto the kept one: it's
 * turned down, saying which product it is now.
 */
export async function toKeptProducts(q: Queryable, args: unknown): Promise<unknown> {
  const ids = new Set<string>()
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (NAMES_A_PRODUCT.has(k) && typeof x === 'string') ids.add(x)
        else walk(x)
      }
  }
  walk(args)
  if (!ids.size) return args
  const { rows } = await q.query<{ id: string }>('SELECT id FROM models WHERE id = ANY($1::text[]) AND merged_into IS NOT NULL', [[...ids]])
  if (!rows.length) return args
  const to = new Map<string, string>()
  for (const r of rows) to.set(r.id, await keptProduct(q, r.id))
  const swap = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(swap)
    if (!v || typeof v !== 'object') return v
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, NAMES_A_PRODUCT.has(k) && typeof x === 'string' ? (to.get(x) ?? x) : swap(x)]))
  }
  return swap(args)
}

/** What has numbered items, ever, among these products. */
async function withItems(q: Queryable, ids: readonly string[]): Promise<Set<string>> {
  const { rows } = await q.query<{ model_id: string }>('SELECT DISTINCT model_id FROM assets WHERE model_id = ANY($1::text[])', [ids])
  return new Set(rows.map((r) => r.model_id))
}

/** What has some counted somewhere, among these products. */
async function withCounts(q: Queryable, ids: readonly string[]): Promise<Set<string>> {
  const { rows } = await q.query<{ model_id: string }>('SELECT DISTINCT model_id FROM stock WHERE model_id = ANY($1::text[]) AND qty > 0', [ids])
  return new Set(rows.map((r) => r.model_id))
}

/** What has a rack layout of its own, among these products. */
async function withLayouts(q: Queryable, ids: readonly string[]): Promise<Set<string>> {
  const { rows } = await q.query<{ rack_id: string }>('SELECT DISTINCT rack_id FROM rack_slots WHERE rack_id = ANY($1::text[])', [ids])
  return new Set(rows.map((r) => r.rack_id))
}

/**
 * What the server alone can see would go wrong, in words a person can act
 * on: numbered items going onto a counted product, cases onto something
 * that isn't one, stock onto dry hire, two rack layouts, or a rack ending
 * up inside its own layout.
 */
async function refusal(q: Queryable, into: Model, from: readonly Model[]): Promise<string | undefined> {
  const ids = from.map((m) => m.id)
  const items = await withItems(q, ids)
  const numbered = from.find((m) => items.has(m.id))
  if (numbered && into.tracking === 'bulk')
    return `${numbered.name} has numbered items and ${into.name} is counted, so keep ${numbered.name}: its items keep their labels.`
  const cases = from.find((m) => m.isCase && items.has(m.id))
  if (cases && !into.isCase) return `${cases.name}'s items are cases that hold other kit, and ${into.name} isn't a case, so keep ${cases.name}.`
  if (into.dryHire) {
    const counts = await withCounts(q, ids)
    const ours = from.find((m) => items.has(m.id) || counts.has(m.id))
    if (ours) return `${into.name} is dry hire and ${ours.name} has stock of our own, so keep ${ours.name}.`
  }
  const layouts = await withLayouts(q, [into.id, ...ids])
  const laidOut = from.filter((m) => layouts.has(m.id))
  if (laidOut.length && (layouts.has(into.id) || laidOut.length > 1))
    return `${[into, ...from].filter((m) => layouts.has(m.id)).map((m) => m.name).join(' and ')} each have a rack layout, and a rack has one. Empty all but one first.`
  if (laidOut.length && !into.isRack) return `${laidOut[0]!.name} is a rack with a layout and ${into.name} isn't a rack, so keep ${laidOut[0]!.name}.`
  const all = [into.id, ...ids]
  const { rows: inItself } = await q.query('SELECT 1 FROM rack_slots WHERE rack_id = ANY($1::text[]) AND model_id = ANY($1::text[]) LIMIT 1', [all])
  if (inItself.length) return `One of them is in the other's rack layout, and a rack can't hold itself. Take it out of the layout first.`
  return undefined
}

export const mergeProductHandlers = {
  async 'model.merge'(ctx: Ctx, a: CommandArgs<'model.merge'>) {
    const { tx } = ctx
    const into = await getModel(tx, a.id, true)
    if (!into) throw new Refused({ code: 'not-found', message: "That product isn't in the stock list any more. Look at the list again." })
    const from: Model[] = []
    for (const id of a.from) {
      const m = await getModel(tx, id, true)
      if (!m) throw new Refused({ code: 'not-found', message: "One of those products isn't in the stock list any more. Look at the list again." })
      from.push(m)
    }
    if (ctx.via !== 'app') throw new Refused({ code: 'forbidden', message: 'Only the office can combine products.' })
    const why = mergeProductsRefusal(into, from) ?? (await refusal(tx, into, from))
    if (why) throw new Refused({ code: 'conflict', message: why })
    const ids = from.map((m) => m.id)
    // Out of every list first, as one added by mistake is, so their names and stock codes are free for the kept one.
    await tx.query('UPDATE models SET mistake = true, merged_into = $1 WHERE id = ANY($2::text[])', [into.id, ids])
    // And anything already made part of one of them is part of the kept one, so no chain is longer than it need be.
    await tx.query('UPDATE models SET merged_into = $1 WHERE merged_into = ANY($2::text[])', [into.id, ids])
    // A colour it takes from another (ADR 0247) can't make it the same as a product still in the list in that colour.
    const colour = mergedProduct(into, from, a.keep).colour ?? null
    if (colourKey(colour) !== colourKey(into.colour)) {
      const taken = await productTaken(tx, { name: into.name, lengthM: into.lengthM ?? null, colour }, into.id)
      if (taken) throw new Refused({ code: 'conflict', message: `There's already a product called ${taken}. Combine that one in too, or keep ${into.name}'s colour.` })
    }

    // What's counted: each place's or case's count added to the kept one's there.
    const { rows: counted } = await tx.query<{ id: string; place_id: string | null; case_id: string | null; qty: number }>(
      'SELECT id, place_id, case_id, qty FROM stock WHERE model_id = ANY($1::text[]) ORDER BY id',
      [ids]
    )
    for (const s of counted) {
      await tx.query('DELETE FROM stock WHERE id = $1', [s.id])
      await emitRemoved(ctx, 'stock', s.id)
      await adjust(ctx, into.id, { placeId: s.place_id, caseId: s.case_id }, { by: s.qty })
    }

    // Items, kit on jobs, scans out and in, faults, labels set aside and rack layouts: theirs are the kept one's.
    for (const m of MOVED) {
      const { rows } = await tx.query<{ id: string }>(`UPDATE ${m.table} SET ${m.column} = $1 WHERE ${m.column} = ANY($2::text[]) RETURNING id`, [into.id, ids])
      for (const id of [...new Set(rows.map((r) => r.id))].sort()) await emit(ctx, m.entity, id, await m.read(tx, id))
    }
    // Names from jobs' notes remembered as one of them (ADR 0043) mean the kept one. Devices hear of them as Kit from the notes saves them.
    const { rows: names } = await tx.query<{ id: string; text: string }>('UPDATE kit_names SET model_id = $1 WHERE model_id = ANY($2::text[]) RETURNING id, text', [into.id, ids])
    for (const n of names.sort((x, y) => x.id.localeCompare(y.id))) await emit(ctx, 'kitName', n.id, { id: n.id, text: n.text, modelId: into.id })

    await movePrice(ctx, into.id, ids, a.keep?.price)
    await movePackages(ctx, into.id, ids)
    await moveQuotes(ctx, into.id, ids)
    await moveCabling(ctx, into.id, ids)
    await moveCounts(ctx, into.id, ids)
    await moveConsumable(ctx, into, ids)
    await moveLoadOuts(ctx, into.id, ids)
    await moveDrafted(ctx, into.id, ids)
    await moveDropped(ctx, into.id, ids)
    // Orders to suppliers (ADR 0254).
    await moveOrderLines(ctx, into.id, ids)
    await movePhoto(ctx, into.id, ids)
    // Accessories (ADR 0245): where one of them was another product's, the kept one is; and the kept one, with none of its
    // own, takes the first of theirs that has some.
    await moveAccessories(ctx, ids, into.id)
    if (!into.accessories?.length) {
      const theirs = from.find((f) => f.accessories?.length)?.accessories?.filter((x) => x.modelId !== into.id && !ids.includes(x.modelId))
      if (theirs?.length) await tx.query('UPDATE models SET accessories = $2 WHERE id = $1', [into.id, JSON.stringify(theirs)])
    }
    await tx.query(`UPDATE models SET accessories = '[]' WHERE id = ANY($1::text[])`, [ids])

    // The kept one, filled in from the others where it has nothing, their names among its other names.
    const one = mergedProduct(into, from, a.keep)
    const codeTaken = one.code && one.code !== into.code ? (await tx.query('SELECT 1 FROM models WHERE lower(code) = lower($1) AND NOT mistake AND id <> $2', [one.code, into.id])).rows.length > 0 : false
    await tx.query(
      `UPDATE models SET category = $2, value_cents = $3, pat_months = $4, lifting_months = $5, margin_pct = $6, list_id = $7, code = $8, units = $9,
         depth_mm = $10, weight_kg = $11, power_w = $12, supplier = $13, hire_day_cents = $14, case_width_mm = $15, case_height_mm = $16,
         case_depth_mm = $17, power_limit_a = $18, panel = $19, aliases = $20, notes = $21, function_months = $22, colour = $23
       WHERE id = $1`,
      [
        into.id,
        one.category,
        one.valueCents,
        one.patMonths,
        one.liftingMonths,
        one.marginPct ?? null,
        one.listId ?? '',
        codeTaken ? into.code : one.code,
        one.units,
        one.depthMm,
        one.weightKg,
        one.powerW,
        one.supplier,
        one.hireDayCents,
        one.caseWidthMm,
        one.caseHeightMm,
        one.caseDepthMm,
        one.powerLimitA,
        one.panel ? JSON.stringify(one.panel) : null,
        JSON.stringify(one.aliases),
        one.notes,
        one.functionMonths,
        one.colour ?? null,
      ]
    )
    // Help on site (ADR 0248): the kept one, with no manual or no set-up notes of its own, takes the first of theirs.
    const manual = into.manualLink || from.find((f) => f.manualLink)?.manualLink || ''
    const setup = into.setupNotes || from.find((f) => f.setupNotes)?.setupNotes || ''
    if (manual !== (into.manualLink ?? '') || setup !== (into.setupNotes ?? '')) await tx.query('UPDATE models SET manual_link = $2, setup_notes = $3 WHERE id = $1', [into.id, manual, setup])
    // Not the same as something one of them wasn't the same as: said once, it holds for the kept one too.
    await tx.query(
      `UPDATE models SET not_same = (SELECT coalesce(jsonb_agg(DISTINCT x), '[]') FROM (
         SELECT jsonb_array_elements_text(not_same) x FROM models WHERE id = ANY($2::text[]) OR id = $1) s WHERE x <> $1 AND NOT x = ANY($2::text[]))
       WHERE id = $1`,
      [into.id, ids]
    )
    // And where another product said it isn't the same as one of them, it says so of the kept one.
    const { rows: said } = await tx.query<{ id: string; not_same: string[] }>(
      `SELECT id, not_same FROM models WHERE id <> $1 AND NOT id = ANY($2::text[]) AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(not_same) x WHERE x = ANY($2::text[])) ORDER BY id`,
      [into.id, ids]
    )
    for (const m of said) {
      await tx.query('UPDATE models SET not_same = $2 WHERE id = $1', [m.id, JSON.stringify([...new Set(m.not_same.map((x) => (ids.includes(x) ? into.id : x)))])])
      await emit(ctx, 'model', m.id, await getModel(tx, m.id))
    }
    for (const id of ids) await emit(ctx, 'model', id, await getModel(tx, id))
    await emit(ctx, 'model', into.id, await getModel(tx, into.id))
  },

  /** Two that look alike aren't the same thing (ADR 0231): each says so of the other, so neither is offered with the other again. */
  async 'model.notSame'(ctx: Ctx, a: CommandArgs<'model.notSame'>) {
    const { tx } = ctx
    for (const [id, other] of [
      [a.id, a.other],
      [a.other, a.id],
    ] as const) {
      const m = await getModel(tx, id, true)
      if (!m) throw new Refused({ code: 'not-found', message: "One of those products isn't in the stock list any more. Look at the list again." })
      if ((m.notSame ?? []).includes(other)) continue
      await tx.query(`UPDATE models SET not_same = not_same || jsonb_build_array($2::text) WHERE id = $1`, [id, other])
      await emit(ctx, 'model', id, await getModel(tx, id))
    }
  },
}

/**
 * Its price (ADR 0042): the one picked, when someone picked one (the kept one's own, even none, or another's); else the
 * kept one's stands, and with none the first of the others' that has one comes with it. The rest go.
 */
async function movePrice(ctx: Ctx, intoId: string, ids: readonly string[], picked?: string) {
  const { tx } = ctx
  const kept = await getProductPrice(tx, intoId)
  const other = picked && picked !== intoId ? picked : undefined
  if (other || (!kept && !picked)) {
    const { rows } = other
      ? await tx.query<{ model_id: string }>('SELECT model_id FROM product_prices WHERE model_id = $1', [other])
      : await tx.query<{ model_id: string }>('SELECT model_id FROM product_prices WHERE model_id = ANY($1::text[]) ORDER BY array_position($1::text[], model_id) LIMIT 1', [ids])
    if (rows[0]) {
      const { rows: price } = await tx.query<{ day_cents: number; rate: string | null; from_rms: boolean }>('SELECT day_cents, rate, from_rms FROM product_prices WHERE model_id = $1', [rows[0].model_id])
      await tx.query(
        'INSERT INTO product_prices (model_id, day_cents, rate, from_rms) VALUES ($1, $2, $3, $4) ON CONFLICT (model_id) DO UPDATE SET day_cents = EXCLUDED.day_cents, rate = EXCLUDED.rate, from_rms = EXCLUDED.from_rms',
        [intoId, price[0]!.day_cents, price[0]!.rate, price[0]!.from_rms]
      )
      await emit(ctx, 'productPrice', intoId, await getProductPrice(tx, intoId))
    } else if (other && kept) {
      // The one picked has no price, so the kept one has none either.
      await tx.query('DELETE FROM product_prices WHERE model_id = $1', [intoId])
      await emitRemoved(ctx, 'productPrice', intoId)
    }
  }
  const { rows: gone } = await tx.query<{ model_id: string }>('DELETE FROM product_prices WHERE model_id = ANY($1::text[]) RETURNING model_id', [ids])
  for (const g of gone.sort((x, y) => x.model_id.localeCompare(y.model_id))) await emitRemoved(ctx, 'productPrice', g.model_id)
}

/** Packages (ADR 0080): theirs in one are the kept one's, and one with both has them as one item, how many added up. */
async function movePackages(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ id: string; items: PackageItem[] }>(
    `SELECT id, items FROM packages WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(items) i WHERE i->>'modelId' = ANY($1::text[])) ORDER BY id`,
    [ids]
  )
  for (const p of rows) {
    const items: PackageItem[] = []
    for (const i of p.items) {
      const modelId = ids.includes(i.modelId) ? intoId : i.modelId
      const same = items.find((x) => x.modelId === modelId)
      if (same) same.qty += i.qty
      else items.push({ ...i, modelId })
    }
    await tx.query('UPDATE packages SET items = $2 WHERE id = $1', [p.id, JSON.stringify(items)])
    await emit(ctx, 'package', p.id, await getPackage(tx, p.id))
  }
}

/**
 * Quotes: a line for one of them is a line for the kept one, and an LED
 * screen built from one of them (ADR 0207) is built from the kept one. What
 * the line says stays as it was written, so a quote sent says what was sent.
 * A version deleted (ADR 0135) changes too, so putting it back finds the
 * kept product; devices don't see it until then.
 */
async function moveQuotes(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ id: string; lines: QuoteLine[]; deleted: boolean }>(
    `SELECT id, lines, deleted_at IS NOT NULL AS deleted FROM quotes
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(lines) l WHERE l->>'modelId' = ANY($1::text[]) OR l->'screen'->>'panel' = ANY($1::text[]))
      ORDER BY id`,
    [ids]
  )
  for (const q of rows) {
    const lines = q.lines.map((l) => ({
      ...l,
      ...(l.modelId && ids.includes(l.modelId) ? { modelId: intoId } : {}),
      ...(l.screen && ids.includes(l.screen.panel) ? { screen: { ...l.screen, panel: intoId } } : {}),
    }))
    await tx.query('UPDATE quotes SET lines = $2 WHERE id = $1', [q.id, JSON.stringify(lines)])
    if (!q.deleted) await emit(ctx, 'quote', q.id, await getQuote(tx, q.id))
  }
}

/** How the office has a job's LED screens cabled (ADR 0217) names each screen's panel. */
async function moveCabling(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ id: string; cabled: { panel: string }[] }>(
    `SELECT id, cabled FROM projects WHERE cabled IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(cabled) c WHERE c->>'panel' = ANY($1::text[])) ORDER BY id`,
    [ids]
  )
  for (const p of rows) {
    const cabled = p.cabled.map((c) => (ids.includes(c.panel) ? { ...c, panel: intoId } : c))
    await tx.query('UPDATE projects SET cabled = $2 WHERE id = $1', [p.id, JSON.stringify(cabled)])
    await emit(ctx, 'project', p.id, await getProject(tx, p.id))
  }
}

type CountedProduct = { modelId: string; recorded: number; counted: number | null; away: number }

/** Counts done (ADR 0030) say what was found of each product: theirs are the kept one's, one with both as one, added up. */
async function moveCounts(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ id: string; products: CountedProduct[] }>(
    `SELECT id, products FROM counts WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(products) p WHERE p->>'modelId' = ANY($1::text[])) ORDER BY id`,
    [ids]
  )
  for (const c of rows) {
    const products: CountedProduct[] = []
    for (const p of c.products) {
      const modelId = ids.includes(p.modelId) ? intoId : p.modelId
      const same = products.find((x) => x.modelId === modelId)
      if (!same) products.push({ ...p, modelId })
      else {
        same.recorded += p.recorded
        same.away += p.away
        same.counted = same.counted === null && p.counted === null ? null : (same.counted ?? 0) + (p.counted ?? 0)
      }
    }
    await tx.query('UPDATE counts SET products = $2 WHERE id = $1', [c.id, JSON.stringify(products)])
    await emit(ctx, 'count', c.id, await getCount(tx, c.id))
  }
}

/**
 * Used up on jobs (ADR 0285): the kept one's own setting stands. With none, and counted as a consumable has to be, it
 * takes the first of the others' that has one, with its level to order more at. The others' go, as they're out of every
 * list now. Before, the setting stayed on the hidden product and the kept one stopped being one (audit of 1 January 2027).
 */
async function moveConsumable(ctx: Ctx, into: Model, ids: readonly string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ model_id: string; reorder_at: number | null; set_at: Date }>(
    'SELECT model_id, reorder_at, set_at FROM consumables WHERE model_id = ANY($1::text[]) ORDER BY array_position($1::text[], model_id)',
    [ids]
  )
  if (!rows.length) return
  if (into.tracking === 'bulk' && !(await getConsumable(tx, into.id))) {
    await tx.query('INSERT INTO consumables (model_id, reorder_at, set_at) VALUES ($1, $2, $3)', [into.id, rows[0]!.reorder_at, rows[0]!.set_at])
    await emit(ctx, 'consumable', into.id, await getConsumable(tx, into.id))
  }
  await tx.query('DELETE FROM consumables WHERE model_id = ANY($1::text[])', [ids])
  for (const r of [...rows].sort((x, y) => x.model_id.localeCompare(y.model_id))) await emitRemoved(ctx, 'consumable', r.model_id)
}

/** A van's load-out check (ADR 0302) says what was short, by product: theirs is the kept one's, one with both as one, added up. */
async function moveLoadOuts(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { tx } = ctx
  const { rows } = await tx.query<{ id: string; short: { modelId: string; qty: number }[] }>(
    `SELECT id, short FROM load_outs WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(short) s WHERE s->>'modelId' = ANY($1::text[])) ORDER BY id`,
    [ids]
  )
  for (const l of rows) {
    const short: { modelId: string; qty: number }[] = []
    for (const s of l.short) {
      const modelId = ids.includes(s.modelId) ? intoId : s.modelId
      const same = short.find((x) => x.modelId === modelId)
      if (same) same.qty += s.qty
      else short.push({ ...s, modelId })
    }
    await tx.query('UPDATE load_outs SET short = $2 WHERE id = $1', [l.id, JSON.stringify(short)])
    await emit(ctx, 'loadOut', l.id, await getLoadOut(tx, l.id))
  }
}

/**
 * The lines Claude drafted from an enquiry (ADR 0098) are kept beside its conversation, to tell whether the quote is
 * still as drafted: changed as the quote's own lines are (moveQuotes), so it still is. The server's own; no device has them.
 */
async function moveDrafted(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { rows } = await ctx.tx.query<{ id: string; drafted_lines: QuoteLine[] }>(
    `SELECT id, drafted_lines FROM mail_threads
      WHERE jsonb_typeof(drafted_lines) = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(drafted_lines) l WHERE l->>'modelId' = ANY($1::text[]) OR l->'screen'->>'panel' = ANY($1::text[]))
      ORDER BY id`,
    [ids]
  )
  for (const t of rows) {
    const lines = t.drafted_lines.map((l) => ({
      ...l,
      ...(l.modelId && ids.includes(l.modelId) ? { modelId: intoId } : {}),
      ...(l.screen && ids.includes(l.screen.panel) ? { screen: { ...l.screen, panel: intoId } } : {}),
    }))
    await ctx.tx.query('UPDATE mail_threads SET drafted_lines = $2 WHERE id = $1', [t.id, JSON.stringify(lines)])
  }
}

/**
 * An accessory the past quotes in Current RMS suggested and the office said isn't one: said of the kept one now, on
 * either side, so it isn't suggested again. One that would be a product's own accessory is dropped.
 */
async function moveDropped(ctx: Ctx, intoId: string, ids: readonly string[]) {
  await ctx.tx.query(
    `INSERT INTO rms_accessories_dropped (model_id, accessory_id, set_by, set_at)
     SELECT CASE WHEN model_id = ANY($2::text[]) THEN $1 ELSE model_id END, CASE WHEN accessory_id = ANY($2::text[]) THEN $1 ELSE accessory_id END, set_by, set_at
       FROM rms_accessories_dropped WHERE model_id = ANY($2::text[]) OR accessory_id = ANY($2::text[])
     ON CONFLICT (model_id, accessory_id) DO NOTHING`,
    [intoId, ids]
  )
  await ctx.tx.query('DELETE FROM rms_accessories_dropped WHERE model_id = ANY($1::text[]) OR accessory_id = ANY($1::text[]) OR model_id = accessory_id', [ids])
}

/**
 * Its photos (ADRs 0083, 0233): the kept one keeps its cover; with none, the newest of the others' covers becomes it. Every other photo,
 * the others' covers and their other photos, goes among the kept one's other photos, oldest first, up to PRODUCT_PHOTOS_MOST in all. Any
 * past that are deleted.
 */
async function movePhoto(ctx: Ctx, intoId: string, ids: readonly string[]) {
  const { tx } = ctx
  type Photo = { id: string; photo_key: string; photo_type: string; photo_bytes: number; photo_at: Date }
  const { rows: covers } = await tx.query<Photo>(
    'SELECT id, photo_key, photo_type, photo_bytes, photo_at FROM models WHERE id = ANY($1::text[]) AND photo_key IS NOT NULL ORDER BY id = $2 DESC, photo_at DESC, id',
    [[intoId, ...ids], intoId]
  )
  // Off the others first: a key is kept by one product only.
  await tx.query('UPDATE models SET photo_key = NULL, photo_type = NULL, photo_bytes = NULL, photo_at = NULL WHERE id = ANY($1::text[])', [ids])
  const [cover, ...otherCovers] = covers
  if (cover && cover.id !== intoId)
    await tx.query('UPDATE models SET photo_key = $2, photo_type = $3, photo_bytes = $4, photo_at = $5 WHERE id = $1', [intoId, cover.photo_key, cover.photo_type, cover.photo_bytes, cover.photo_at])

  const { rows: own } = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM model_photos WHERE model_id = $1', [intoId])
  const { rows: theirs } = await tx.query<Photo>('SELECT id, photo_key, photo_type, photo_bytes, photo_at FROM model_photos WHERE model_id = ANY($1::text[])', [ids])
  const coming = [...otherCovers.map((c) => ({ ...c, row: false })), ...theirs.map((t) => ({ ...t, row: true }))].sort(
    (a, b) => new Date(a.photo_at).getTime() - new Date(b.photo_at).getTime() || a.photo_key.localeCompare(b.photo_key)
  )
  let room = PRODUCT_PHOTOS_MOST - (cover ? 1 : 0) - own[0]!.n
  for (const p of coming) {
    if (room > 0) {
      room--
      if (p.row) await tx.query('UPDATE model_photos SET model_id = $2 WHERE id = $1', [p.id, intoId])
      else
        await tx.query('INSERT INTO model_photos (id, model_id, photo_key, photo_type, photo_bytes, photo_at) VALUES ($1, $2, $3, $4, $5, $6)', [
          randomUUID(),
          intoId,
          p.photo_key,
          p.photo_type,
          p.photo_bytes,
          p.photo_at,
        ])
    } else {
      if (p.row) await tx.query('DELETE FROM model_photos WHERE id = $1', [p.id])
      await queueFile(tx, p.photo_key, true)
    }
  }
}

