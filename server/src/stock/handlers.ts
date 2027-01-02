import {
  CODE_EXAMPLE,
  type Accessory,
  aliasesOf,
  fillOf,
  PLAIN_PRODUCT,
  roleCan,
  inShForm,
  itemCode,
  MAX_ITEM_NUMBER,
  MAX_PRODUCT_NUMBER,
  productCode,
  readCode,
  MAX_CASE_DEPTH,
  MAX_NUMBER,
  MAX_QTY,
  newId,
  normaliseNumber,
  plural,
  stillOutReason,
  stockId,
  type CommandArgs,
  type RetiredReason,
  type Where,
} from '@sh/shared'
import { queueFile } from '../documents/store.ts'
import { emit, emitRemoved, Refused, type Ctx } from '../kernel.ts'
import { faultsOf } from './faults.ts'
import { jobsWithKit } from './kit.ts'
import { movementsOf, outWith, outWithJobs } from './moves.ts'
import { clearLayout, inLayoutsReason, racksUsing, slotsIn } from './racks.ts'
import {
  codeTaken,
  atPlace,
  caseChain,
  casesInUse,
  contentsOf,
  getAsset,
  getModel,
  getPlace,
  getStock,
  mergedWords,
  keptProduct,
  levelsIn,
  nameTaken,
  productTaken,
  nextNumber,
  numberUse,
  oldNumberUse,
  usesOf,
} from './store.ts'

/**
 * The warehouse rules the server keeps, whichever device a change comes
 * from (ADR 0013):
 *
 * - a number is used once, ever: a new label retires the old number;
 * - no two products, or two places, have the same name;
 * - a case can't go inside itself or anything it holds, or more than five deep;
 * - no moving more of a count than is there;
 * - a product with items or counts, a place with anything at it, and a
 *   case with anything in it can't be removed or retired, nor a product
 *   on a job's kit (ADR 0014);
 * - a product's stock code is its own (ADR 0074), and a product in a
 *   rack's layout, or a rack with a layout, can't be removed;
 * - a product added by mistake (audit finding 19) is kept for the history
 *   with its items retired as a mistake and its counts gone, and nothing
 *   more can be done as it; it can't be marked so while any of it is on a
 *   job's kit, out with a job, or a case still holding kit.
 */

type StockCommand =
  | 'model.create'
  | 'model.add'
  | 'model.checked'
  | 'model.finished'
  | 'model.fill'
  | 'model.update'
  | 'model.remove'
  | 'model.mistake'
  | 'place.upsert'
  | 'place.remove'
  | 'asset.add'
  | 'asset.update'
  | 'asset.move'
  | 'asset.relabel'
  | 'asset.retire'
  | 'asset.reinstate'
  | 'stock.set'
  | 'stock.move'
type Handler<N extends StockCommand> = (ctx: Ctx, args: CommandArgs<N>) => Promise<void>

const MODEL_COLUMNS = {
  name: 'name',
  department: 'department',
  category: 'category',
  tracking: 'tracking',
  isCase: 'is_case',
  valueCents: 'value_cents',
  notes: 'notes',
  patMonths: 'pat_months',
  liftingMonths: 'lifting_months',
  functionMonths: 'function_months',
  functionAfterJob: 'function_after_job',
  marginPct: 'margin_pct',
  aliases: 'aliases',
  listId: 'list_id',
  isRack: 'is_rack',
  code: 'code',
  units: 'units',
  depthMm: 'depth_mm',
  weightKg: 'weight_kg',
  powerW: 'power_w',
  dryHire: 'dry_hire',
  supplier: 'supplier',
  hireDayCents: 'hire_day_cents',
  rackMount: 'rack_mount',
  rackWidth: 'rack_width',
  caseWidthMm: 'case_width_mm',
  caseHeightMm: 'case_height_mm',
  caseDepthMm: 'case_depth_mm',
  castors: 'castors',
  powerLimitA: 'power_limit_a',
  rackPart: 'rack_part',
  lengthM: 'length_m',
  colour: 'colour',
  manualLink: 'manual_link',
  setupNotes: 'setup_notes',
  panel: 'panel',
  accessories: 'accessories',
} as const

const described = async (ctx: Ctx, assetId: string) => {
  const a = await getAsset(ctx.tx, assetId)
  const m = a && (await getModel(ctx.tx, a.modelId))
  return a ? `${a.number || 'That item'}${m ? ` (${m.name})` : ''}` : 'That item'
}

/** Why dry hire stock (ADR 0075) can't be labelled or counted as ours. */
const dryHireRefusal = (name: string) => `${name} is dry hire, hired in when needed, so none of it is ours to label or count. Mark it as ours first.`

/** A product in the stock list: one marked as added by mistake is out of it for good. */
async function mustModel(ctx: Ctx, id: string, lock = false) {
  const m = await getModel(ctx.tx, id, lock)
  if (!m) throw new Refused({ code: 'not-found', message: 'That product no longer exists.' })
  if (m.mistake && m.mergedInto) throw new Refused({ code: 'conflict', message: await mergedWords(ctx.tx, m) })
  if (m.mistake) throw new Refused({ code: 'conflict', message: `${m.name} was added by mistake, so nothing more can be done as it.` })
  return m
}

/** The jobs a product is on the kit for, as a refusal says them. */
async function onKitFor(ctx: Ctx, modelId: string): Promise<string | undefined> {
  const jobs = await jobsWithKit(ctx.tx, modelId)
  if (jobs.length === 0) return undefined
  return `${jobs.length === 1 ? jobs[0] : `${jobs.length} jobs (${jobs.slice(0, 3).join(', ')}${jobs.length > 3 ? '…' : ''})`}. Take it off ${jobs.length === 1 ? 'that job' : 'those'} first.`
}

async function mustAsset(ctx: Ctx, id: string) {
  const a = await getAsset(ctx.tx, id)
  if (!a) throw new Refused({ code: 'not-found', message: 'That item no longer exists.' })
  return a
}

async function mustActive(ctx: Ctx, id: string) {
  const a = await mustAsset(ctx, id)
  if (a.status !== 'active') throw new Refused({ code: 'conflict', message: `${await described(ctx, id)} is retired. Bring it back first.` })
  return a
}

/** The next free SH- number, which is never one set aside for printing (ADR 0015). */
async function nextShNumber(ctx: Ctx): Promise<string> {
  const n = await nextNumber(ctx.tx)
  if (n > MAX_NUMBER)
    throw new Refused({ code: 'conflict', message: 'Every six-digit number has been used or set aside for printing. Use the number on a printed label.' })
  return `SH-${String(n).padStart(6, '0')}`
}

/**
 * A product's next code (ADR 0195), "0123-004": one after the highest
 * given out or set aside for printing, which it then is.
 */
async function nextCode(ctx: Ctx, modelId: string): Promise<string> {
  const { rows } = await ctx.tx.query<{ code_number: number | null; code_last: number }>(
    'SELECT code_number, code_last FROM models WHERE id = $1 FOR UPDATE',
    [modelId]
  )
  const m = rows[0]!
  const prefix = productCode({ codeNumber: m.code_number })
  // A product past the last four-digit number, or with all its codes used: an SH- number, as before codes.
  if (!prefix || m.code_last >= MAX_ITEM_NUMBER) return nextShNumber(ctx)
  await ctx.tx.query('UPDATE models SET code_last = code_last + 1 WHERE id = $1', [modelId])
  return itemCode(prefix, m.code_last + 1)
}

/**
 * A number as a person typed or scanned it, checked, or the product's next
 * code (ADR 0195). An SH- number is any product's; a code is only its own
 * product's, and one never given out before raises the next free code past it.
 */
async function numberFor(ctx: Ctx, typed: string | null, modelId: string): Promise<string> {
  if (typed === null) return nextCode(ctx, modelId)
  const number = normaliseNumber(typed)
  if (!number)
    throw new Refused({
      code: 'invalid',
      message: `“${typed.trim()}” isn't a Session Hire number: they're a code such as ${CODE_EXAMPLE}, or SH- and six digits, such as SH-000123.`,
    })
  const code = readCode(number)
  if (code) {
    const { rows } = await ctx.tx.query<{ id: string; name: string; code_last: number }>('SELECT id, name, code_last FROM models WHERE code_number = $1', [
      Number(code.prefix),
    ])
    const owner = rows[0]
    if (!owner)
      throw new Refused({ code: 'not-found', message: `No product's codes start ${code.prefix}, so check the label.` })
    // A code printed for a product since made part of another (ADR 0231) is the kept one's; its numbers still count on the one printed for.
    if (owner.id !== modelId && (await keptProduct(ctx.tx, owner.id)) !== modelId) {
      const mine = await getModel(ctx.tx, modelId)
      throw new Refused({ code: 'conflict', message: `${number} is a label for ${owner.name}${mine ? `, not ${mine.name}` : ''}.` })
    }
    if (code.item > owner.code_last) await ctx.tx.query('UPDATE models SET code_last = $2 WHERE id = $1', [owner.id, code.item])
  }
  const used = await numberUse(ctx.tx, number)
  if (used) {
    const other = await getAsset(ctx.tx, used.assetId)
    const what = (other && (await getModel(ctx.tx, other.modelId))?.name) ?? 'another item'
    throw new Refused({
      code: 'conflict',
      message: used.current
        ? `${number} is already in use (${what}).`
        : `${number} was used before (${what}${other?.number ? `, now ${other.number}` : ''}), and a number is never used twice. Use another label.`,
    })
  }
  return number
}

/** An old tag as typed, checked (ADR 0026): never a Session Hire number, and on one item only, so scanning it finds that item. */
async function oldNumberFor(ctx: Ctx, typed: string, assetId: string): Promise<string> {
  const old = typed.trim()
  if (!old) return ''
  if (inShForm(old)) throw new Refused({ code: 'invalid', message: `${old} is a Session Hire number. Put it on as the item's label, not as its old number.` })
  const other = await oldNumberUse(ctx.tx, old, assetId)
  if (other) throw new Refused({ code: 'conflict', message: `${old} is already the old number of ${await described(ctx, other)}.` })
  return old
}

async function attachNumber(ctx: Ctx, assetId: string, number: string) {
  await ctx.tx.query(`INSERT INTO identifiers (id, asset_id, kind, value) VALUES ($1, $2, $3, $4)`, [newId(), assetId, readCode(number) ? 'code' : 'sh', number])
}

/** A label replaced (ADR 0013): its number becomes a former one, never used again, and still finds the item. */
async function retireNumber(ctx: Ctx, assetId: string) {
  await ctx.tx.query(`UPDATE identifiers SET retired_at = clock_timestamp() WHERE asset_id = $1 AND retired_at IS NULL`, [assetId])
}

/**
 * Check a place or case can take something: the place exists, or the case
 * is a case in stock, the thing isn't going inside itself, and it won't
 * end up more than five cases deep.
 */
async function checkWhere(ctx: Ctx, w: Where, moving?: { id: string; levels: number }) {
  if (w.placeId && !(await getPlace(ctx.tx, w.placeId))) throw new Refused({ code: 'not-found', message: 'That place no longer exists.' })
  if (!w.caseId) return
  const c = await getAsset(ctx.tx, w.caseId)
  const m = c && (await getModel(ctx.tx, c.modelId))
  if (!c || !m) throw new Refused({ code: 'not-found', message: 'That case no longer exists.' })
  if (!m.isCase) throw new Refused({ code: 'conflict', message: `${c.number} (${m.name}) doesn't hold other kit.` })
  if (c.status !== 'active') throw new Refused({ code: 'conflict', message: `${c.number} is retired, so nothing can go in it.` })
  const chain = await caseChain(ctx.tx, w.caseId)
  if (moving && chain.includes(moving.id)) {
    throw new Refused({
      code: 'conflict',
      message: `${c.number} is ${c.id === moving.id ? 'that case itself' : 'inside it'}, and nothing can go inside itself.`,
    })
  }
  if (chain.length + (moving?.levels ?? 1) > MAX_CASE_DEPTH) {
    throw new Refused({ code: 'conflict', message: `That would put kit more than ${MAX_CASE_DEPTH} cases deep. Take something out of a case first.` })
  }
}

/**
 * An item going into a case that's out with a job would be out with that job
 * without a scan (audit, 20 October 2026, finding 103): the case is scanned
 * back first. One already out with the same job can go in, as on site.
 */
async function checkCaseIn(ctx: Ctx, caseId: string | null, itemId?: string) {
  if (!caseId) return
  const out = await outWith(ctx.tx, caseId)
  if (!out || (itemId && (await outWith(ctx.tx, itemId))?.projectId === out.projectId)) return
  const c = await getAsset(ctx.tx, caseId)
  throw new Refused({ code: 'conflict', message: `${c?.number || 'That case'} is out with ${out.job}; scan it back first.` })
}

/** The name of a place, or a case's number, for reasons. */
async function whereName(ctx: Ctx, w: Where) {
  if (w.placeId) return (await getPlace(ctx.tx, w.placeId))?.name ?? 'there'
  return (await getAsset(ctx.tx, w.caseId!))?.number || 'that case'
}

/** Change a count by `by`, or to `to`. None left takes the count away. */
export async function adjust(ctx: Ctx, modelId: string, w: Where, change: { by: number } | { to: number }) {
  const id = stockId(modelId, w)
  const now = (await getStock(ctx.tx, id))?.qty ?? 0
  const qty = 'to' in change ? change.to : now + change.by
  if (qty > MAX_QTY) throw new Refused({ code: 'invalid', message: `That's more than ${MAX_QTY.toLocaleString('en-IE')} in one place.` })
  if (qty === now) return
  if (qty <= 0) {
    await ctx.tx.query('DELETE FROM stock WHERE id = $1', [id])
    await emitRemoved(ctx, 'stock', id)
    return
  }
  await ctx.tx.query(
    `INSERT INTO stock (id, model_id, place_id, case_id, qty) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET qty = EXCLUDED.qty`,
    [id, modelId, w.placeId, w.caseId, qty]
  )
  await emit(ctx, 'stock', id, await getStock(ctx.tx, id))
}

async function emitAsset(ctx: Ctx, id: string) {
  await emit(ctx, 'asset', id, await getAsset(ctx.tx, id))
}

/** Take an item out of stock, keeping it and its number. A case is emptied first. */
export async function retireItem(ctx: Ctx, id: string, reason: RetiredReason, note: string) {
  const asset = await mustActive(ctx, id)
  const inside = await contentsOf(ctx.tx, id)
  if (inside.items > 0 || inside.counted > 0) {
    const what = [inside.items > 0 && plural(inside.items, 'item'), inside.counted > 0 && `${inside.counted} counted`].filter(Boolean).join(' and ')
    throw new Refused({ code: 'conflict', message: `${asset.number} still holds ${what}. Empty it first.` })
  }
  await ctx.tx.query(`UPDATE assets SET status = 'retired', retired_reason = $2, retired_note = $3, place_id = NULL, case_id = NULL WHERE id = $1`, [
    id,
    reason,
    note.trim().slice(0, 500) || null,
  ])
  await emitAsset(ctx, id)
}

/**
 * A product's price (ADR 0042) goes before the product does, and every device is told: it held the product back from
 * being removed with a bare foreign-key error, and was left behind by one marked a mistake (audit, 20 October 2026,
 * finding 46). Nothing quoted refers to it: a quote keeps its lines whole.
 */
async function dropPrice(ctx: Ctx, modelId: string) {
  const { rows } = await ctx.tx.query('DELETE FROM product_prices WHERE model_id = $1 RETURNING 1', [modelId])
  if (rows.length) await emitRemoved(ctx, 'productPrice', modelId)
}

/**
 * Products that are accessories of others (ADR 0245) and are leaving the stock list: each list that names one of them
 * names `intoId` instead, the product they were combined into, or drops it where there is none. Never a product as its
 * own accessory, and each accessory once, the first kept.
 */
export async function moveAccessories(ctx: Ctx, ids: readonly string[], intoId?: string) {
  const { rows } = await ctx.tx.query<{ id: string; accessories: Accessory[] }>(
    `SELECT id, accessories FROM models WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(accessories) x WHERE x->>'modelId' = ANY($1::text[])) ORDER BY id`,
    [ids]
  )
  for (const m of rows) {
    const list: Accessory[] = []
    for (const x of m.accessories) {
      const modelId = ids.includes(x.modelId) ? intoId : x.modelId
      if (modelId && modelId !== m.id && !list.some((y) => y.modelId === modelId)) list.push({ ...x, modelId })
    }
    await ctx.tx.query('UPDATE models SET accessories = $2 WHERE id = $1', [m.id, JSON.stringify(list)])
    await emit(ctx, 'model', m.id, await getModel(ctx.tx, m.id))
  }
}

/** A new product's number (ADR 0195), the next after every one given. */
async function giveProductNumber(ctx: Ctx, modelId: string) {
  const { rows } = await ctx.tx.query<{ n: number }>('SELECT coalesce(max(code_number), 0)::int + 1 AS n FROM models')
  const n = rows[0]!.n
  // Past the last four-digit number, a product goes without codes; its items take SH- numbers.
  if (n > MAX_PRODUCT_NUMBER) return
  await ctx.tx.query('UPDATE models SET code_number = $2 WHERE id = $1', [modelId, n])
}

/** A new product, from New product or the stock list (model.create), or from Add products (model.add, ADR 0203). */
async function createModel(ctx: Ctx, a: CommandArgs<'model.create'>, toCheck: boolean) {
  if (await getModel(ctx.tx, a.id)) throw new Refused({ code: 'conflict', message: 'This product already exists.' })
  const taken = await productTaken(ctx.tx, { name: a.name.trim(), lengthM: a.lengthM, colour: a.colour ?? null }, a.id)
  if (taken) throw new Refused({ code: 'conflict', message: `There's already a product called ${taken}.` })
  const code = a.code.trim()
  const coded = code && (await codeTaken(ctx.tx, code, a.id))
  if (coded) throw new Refused({ code: 'conflict', message: `${coded} already has the stock code ${code}.` })
  await ctx.tx.query(
    `INSERT INTO models (id, name, department, category, tracking, is_case, value_cents, notes, pat_months, lifting_months, function_months, function_after_job, aliases, list_id,
                         is_rack, code, units, depth_mm, weight_kg, power_w, dry_hire, supplier, hire_day_cents,
                         rack_mount, rack_width, case_width_mm, case_height_mm, case_depth_mm, castors, power_limit_a, rack_part, length_m, panel, colour, manual_link, setup_notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21,
             $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36)`,
    [
      a.id,
      a.name.trim(),
      a.department,
      a.category.trim(),
      a.tracking,
      a.isCase,
      a.valueCents,
      a.notes,
      a.patMonths,
      a.liftingMonths,
      a.functionMonths,
      a.functionAfterJob,
      JSON.stringify(aliasesOf((a.aliases ?? []).join(','), a.name)),
      a.listId ?? '',
      a.isRack,
      code,
      a.units,
      a.depthMm,
      a.weightKg,
      a.powerW,
      a.dryHire,
      a.supplier,
      a.hireDayCents,
      a.rackMount,
      a.rackWidth,
      a.caseWidthMm,
      a.caseHeightMm,
      a.caseDepthMm,
      a.castors,
      a.powerLimitA,
      a.rackPart,
      a.lengthM,
      a.panel ? JSON.stringify(a.panel) : null,
      a.colour ?? null,
      a.manualLink ?? '',
      a.setupNotes ?? '',
    ]
  )
  await giveProductNumber(ctx, a.id)
  if (a.functionAfterJob) await ctx.tx.query('UPDATE models SET function_after_job_from = now() WHERE id = $1', [a.id])
  if (toCheck) await ctx.tx.query('UPDATE models SET to_check = true WHERE id = $1', [a.id])
  else if (officeAdded(ctx, a)) await ctx.tx.query('UPDATE models SET to_finish = true, finish_by = $2 WHERE id = $1', [a.id, ctx.user?.email ?? ''])
  await emit(ctx, 'model', a.id, await getModel(ctx.tx, a.id))
}

/**
 * Added by the office, for the warehouse to finish (ADR 0224): in the app by someone who makes jobs. Not while roles are off,
 * as nothing then says who is office and who is warehouse. Dry hire isn't ours to weigh or label, and racks and rack parts are
 * built in the warehouse already.
 */
const officeAdded = (ctx: Ctx, a: CommandArgs<'model.create'>) =>
  ctx.via === 'app' && !!ctx.role && roleCan(ctx.role, 'jobs') && !a.dryHire && !a.isRack && !a.rackPart

export const stockHandlers: { [N in StockCommand]: Handler<N> } = {
  async 'model.create'(ctx, a) {
    await createModel(ctx, a, false)
  },

  // A new product from Stock › Add products (ADR 0203): one of our own, waiting to be checked when whoever added it doesn't run the stock.
  async 'model.add'(ctx, a) {
    await createModel(ctx, { ...PLAIN_PRODUCT, liftingMonths: null, ...a }, ctx.via === 'link' || (!!ctx.role && !roleCan(ctx.role, 'stock')))
  },

  async 'model.fill'(ctx, a) {
    // Only what the product has nothing for (ADR 0219): what's there is stock's to change. Filled by someone who doesn't run the
    // stock, it waits to be looked over, as what they add does.
    const m = await mustModel(ctx, a.id, true)
    const { id: _, ...told } = a
    const fill = fillOf(m, told)
    if (!Object.keys(fill).length) return
    const sets = Object.entries(fill).map(([k, v], n) => ({ sql: `${MODEL_COLUMNS[k as keyof typeof MODEL_COLUMNS]} = $${n + 2}`, v: k === 'aliases' ? JSON.stringify(v) : v }))
    // Except on a product the office asked the warehouse to finish (ADR 0224): what warehouse crew fill in there stands.
    const toCheck = ctx.via === 'link' || (!!ctx.role && !roleCan(ctx.role, 'stock') && !m.toFinish)
    await ctx.tx.query(`UPDATE models SET ${sets.map((s) => s.sql).join(', ')}${toCheck ? ', to_check = true' : ''} WHERE id = $1`, [a.id, ...sets.map((s) => s.v)])
    await emit(ctx, 'model', a.id, await getModel(ctx.tx, a.id))
  },

  async 'model.checked'(ctx, a) {
    const m = await mustModel(ctx, a.id, true)
    if (!m.toCheck) return
    await ctx.tx.query('UPDATE models SET to_check = false WHERE id = $1', [a.id])
    await emit(ctx, 'model', a.id, await getModel(ctx.tx, a.id))
  },

  async 'model.finished'(ctx, a) {
    const m = await mustModel(ctx, a.id, true)
    if (!m.toFinish) return
    await ctx.tx.query(`UPDATE models SET to_finish = false, finish_by = '' WHERE id = $1`, [a.id])
    await emit(ctx, 'model', a.id, await getModel(ctx.tx, a.id))
  },

  async 'model.update'(ctx, a) {
    const m = await mustModel(ctx, a.id, true)
    const next = { ...m, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) }
    if (a.name !== undefined) next.name = a.name.trim()
    // A name, a length and a colour together make a product (ADR 0202, 0247), so a new length or colour is checked as a new name is.
    if (a.name !== undefined || a.lengthM !== undefined || a.colour !== undefined) {
      const taken = await productTaken(ctx.tx, { name: next.name, lengthM: next.lengthM, colour: next.colour }, a.id)
      if (taken) throw new Refused({ code: 'conflict', message: `There's already a product called ${taken}.` })
    }
    if (a.code !== undefined) {
      const code = a.code.trim()
      const coded = code && (await codeTaken(ctx.tx, code, a.id))
      if (coded) throw new Refused({ code: 'conflict', message: `${coded} already has the stock code ${code}.` })
    }
    if (next.isRack && next.dryHire) throw new Refused({ code: 'invalid', message: 'A rack is built here, so it is ours, not dry hired.' })
    if (next.dryHire && !m.dryHire) {
      const { active, counted } = await usesOf(ctx.tx, a.id)
      if (active > 0 || counted > 0)
        throw new Refused({
          code: 'conflict',
          message: `${m.name} has ${[active > 0 && plural(active, 'item'), counted > 0 && `${counted} counted`].filter(Boolean).join(' and ')} of our own, so it isn't dry hire only. Retire or count them away first.`,
        })
    }
    if (next.isRack && !next.isCase) throw new Refused({ code: 'invalid', message: 'A rack holds other kit, so it is a case.' })
    if (next.isRack && next.rackMount) throw new Refused({ code: 'invalid', message: 'A rack holds rack-mount kit; it doesn\'t go on the rails of another.' })
    if (next.rackPart && (!next.rackMount || next.isRack)) throw new Refused({ code: 'invalid', message: 'A blank, vent, shelf or drawer goes on the rails, so it is rack-mount.' })
    if (!next.isRack && m.isRack && (await slotsIn(ctx.tx, a.id)) > 0)
      throw new Refused({ code: 'conflict', message: `${m.name} has a layout. Take everything out of it first.` })
    if (next.isRack && !m.isRack) {
      const racks = await racksUsing(ctx.tx, a.id)
      if (racks.length) throw new Refused({ code: 'conflict', message: `${m.name} ${inLayoutsReason(racks)}` })
    }
    if (next.isCase && next.tracking === 'bulk') throw new Refused({ code: 'invalid', message: 'A case has its own number, so it is numbered, not counted.' })
    if (next.tracking === 'bulk' && m.tracking !== 'bulk') {
      const { active } = await usesOf(ctx.tx, a.id)
      if (active > 0)
        throw new Refused({ code: 'conflict', message: `${m.name} has ${plural(active, 'numbered item')}, so it can't be counted only. Retire them first.` })
    }
    if (!next.isCase && m.isCase) {
      const holding = await casesInUse(ctx.tx, a.id)
      if (holding > 0)
        throw new Refused({
          code: 'conflict',
          message: `${plural(holding, 'case')} of ${m.name} ${holding === 1 ? 'has' : 'have'} kit in ${holding === 1 ? 'it' : 'them'}. Empty them first.`,
        })
    }
    // Its accessories (ADR 0245) are products in the stock list, and never itself.
    if (a.accessories?.length) {
      if (a.accessories.some((x) => x.modelId === a.id)) throw new Refused({ code: 'invalid', message: `${m.name} can't be its own accessory.` })
      const { rows } = await ctx.tx.query<{ id: string }>('SELECT id FROM models WHERE id = ANY($1::text[]) AND NOT mistake', [a.accessories.map((x) => x.modelId)])
      if (rows.length < a.accessories.length) throw new Refused({ code: 'conflict', message: "One of those accessories isn't in the stock list any more. Take it off and save again." })
    }
    const fields = (Object.keys(MODEL_COLUMNS) as (keyof typeof MODEL_COLUMNS)[]).filter((k) => a[k] !== undefined)
    await ctx.tx.query(`UPDATE models SET ${fields.map((k, i) => `${MODEL_COLUMNS[k]} = $${i + 2}`).join(', ')} WHERE id = $1`, [
      a.id,
      ...fields.map((k) =>
        k === 'name' || k === 'category' || k === 'code'
          ? String(a[k]).trim()
          : k === 'aliases'
            ? JSON.stringify(aliasesOf(a.aliases!.join(','), next.name))
            : k === 'accessories'
              ? JSON.stringify(a.accessories)
              : k === 'panel'
              ? a.panel
                ? // A change that doesn't say the receiving card leaves the one the panel has (ADR 0210): a phone still on the
                  // version before cards were asked for sends a panel's size without one, and mustn't take the card away.
                  JSON.stringify(a.panel.card === undefined && m.panel?.card ? { ...a.panel, card: m.panel.card } : a.panel)
                : null
              : a[k]
      ),
    ])
    // Only kit back from a job from now on waits for a function test (ADR 0244).
    if (a.functionAfterJob !== undefined && a.functionAfterJob !== m.functionAfterJob)
      await ctx.tx.query(`UPDATE models SET function_after_job_from = ${a.functionAfterJob ? 'now()' : 'NULL'} WHERE id = $1`, [a.id])
    await emit(ctx, 'model', a.id, await getModel(ctx.tx, a.id))
  },

  async 'model.remove'(ctx, a) {
    const m = await mustModel(ctx, a.id, true)
    const uses = await usesOf(ctx.tx, a.id)
    if (uses.items > 0)
      throw new Refused({ code: 'conflict', message: `${m.name} has numbered items, which are kept for their history, so it can't be removed.` })
    if (uses.counted > 0) throw new Refused({ code: 'conflict', message: `${m.name} still has ${uses.counted} counted. Count them as none first.` })
    const onKit = await onKitFor(ctx, a.id)
    if (onKit) throw new Refused({ code: 'conflict', message: `${m.name} is on the kit for ${onKit}` })
    const racks = await racksUsing(ctx.tx, a.id)
    if (racks.length) throw new Refused({ code: 'conflict', message: `${m.name} ${inLayoutsReason(racks)}` })
    if ((await slotsIn(ctx.tx, a.id)) > 0) throw new Refused({ code: 'conflict', message: `${m.name} has a layout. Take everything out of it first.` })
    if ((await movementsOf(ctx.tx, a.id)) > 0)
      throw new Refused({ code: 'conflict', message: `${m.name} has been out on jobs, which is kept for the record, so it can't be removed.` })
    if ((await faultsOf(ctx.tx, a.id)) > 0)
      throw new Refused({ code: 'conflict', message: `${m.name} has had faults reported, which are kept for the record, so it can't be removed.` })
    // Its codes may be printed (ADR 0195), and a code always names one product.
    const { rows: runs } = await ctx.tx.query('SELECT 1 FROM label_runs WHERE model_id = $1 LIMIT 1', [a.id])
    if (runs.length)
      throw new Refused({ code: 'conflict', message: `${m.name} has had labels set aside, which may be printed with its codes, so it can't be removed. Mark it as added by mistake instead.` })
    // Another product was combined into it (ADR 0231): that one's printed codes and records are read by this one, so it stays.
    const { rows: part } = await ctx.tx.query('SELECT 1 FROM models WHERE merged_into = $1 LIMIT 1', [a.id])
    if (part.length)
      throw new Refused({ code: 'conflict', message: `${m.name} has had another product combined into it, and that one's codes and records now open this one, so it can't be removed. Mark it as added by mistake instead.` })
    // Its photo (ADR 0083) goes on the list of files to delete with it.
    const { rows: photo } = await ctx.tx.query<{ photo_key: string | null }>('SELECT photo_key FROM models WHERE id = $1', [a.id])
    if (photo[0]?.photo_key) await queueFile(ctx.tx, photo[0].photo_key, true)
    // Its other photos (ADR 0233) too; their rows go with it.
    const { rows: more } = await ctx.tx.query<{ photo_key: string }>('SELECT photo_key FROM model_photos WHERE model_id = $1', [a.id])
    for (const p of more) await queueFile(ctx.tx, p.photo_key, true)
    await dropPrice(ctx, a.id)
    // No longer anything's accessory (ADR 0245).
    await moveAccessories(ctx, [a.id])
    await ctx.tx.query('DELETE FROM models WHERE id = $1', [a.id])
    await emitRemoved(ctx, 'model', a.id)
  },

  async 'model.mistake'(ctx, a) {
    const m = await getModel(ctx.tx, a.id, true)
    if (!m) throw new Refused({ code: 'not-found', message: 'That product no longer exists.' })
    // Marked twice, by two phones: it's marked already.
    if (m.mistake) return
    const onKit = await onKitFor(ctx, a.id)
    if (onKit) throw new Refused({ code: 'conflict', message: `${m.name} is on the kit for ${onKit}` })
    const out = await outWithJobs(ctx.tx, a.id)
    if (out.length) throw new Refused({ code: 'conflict', message: stillOutReason(m.name, out) })
    const racks = await racksUsing(ctx.tx, a.id)
    if (racks.length) throw new Refused({ code: 'conflict', message: `${m.name} ${inLayoutsReason(racks)}` })
    // Its items go the way a retirement takes them, a case among them only once it's empty.
    const { rows: items } = await ctx.tx.query<{ id: string }>(`SELECT id FROM assets WHERE model_id = $1 AND status = 'active' ORDER BY id`, [a.id])
    for (const { id } of items) await retireItem(ctx, id, 'mistake', '')
    const { rows: counts } = await ctx.tx.query<{ place_id: string | null; case_id: string | null }>('SELECT place_id, case_id FROM stock WHERE model_id = $1', [a.id])
    for (const c of counts) await adjust(ctx, a.id, { placeId: c.place_id, caseId: c.case_id }, { to: 0 })
    // A rack's layout goes with it: it was never a rack.
    await clearLayout(ctx, a.id)
    // Never stock, so never priced.
    await dropPrice(ctx, a.id)
    // Nor anything's accessory (ADR 0245), and nothing is its.
    await moveAccessories(ctx, [a.id])
    await ctx.tx.query(`UPDATE models SET mistake = true, accessories = '[]' WHERE id = $1`, [a.id])
    await emit(ctx, 'model', a.id, await getModel(ctx.tx, a.id))
  },

  async 'place.upsert'(ctx, a) {
    const taken = await nameTaken(ctx.tx, 'places', a.name.trim(), a.id)
    if (taken) throw new Refused({ code: 'conflict', message: `There's already a place called ${taken}.` })
    await ctx.tx.query(
      `INSERT INTO places (id, name, notes) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, notes = EXCLUDED.notes`,
      [a.id, a.name.trim(), a.notes]
    )
    await emit(ctx, 'place', a.id, await getPlace(ctx.tx, a.id))
  },

  async 'place.remove'(ctx, a) {
    const p = await getPlace(ctx.tx, a.id)
    if (!p) throw new Refused({ code: 'not-found', message: 'That place no longer exists.' })
    const here = await atPlace(ctx.tx, a.id)
    if (here.items > 0 || here.counted > 0) {
      const what = [here.items > 0 && plural(here.items, 'item'), here.counted > 0 && `${here.counted} counted`].filter(Boolean).join(' and ')
      throw new Refused({ code: 'conflict', message: `${p.name} still has ${what}. Move them first.` })
    }
    await ctx.tx.query('DELETE FROM places WHERE id = $1', [a.id])
    await emitRemoved(ctx, 'place', a.id)
  },

  async 'asset.add'(ctx, a) {
    if (await getAsset(ctx.tx, a.id)) throw new Refused({ code: 'conflict', message: 'This item already exists.' })
    const m = await mustModel(ctx, a.modelId)
    if (m.tracking !== 'serialised')
      throw new Refused({ code: 'conflict', message: `${m.name} is counted, not numbered. Change it to numbered to label them one by one.` })
    if (m.dryHire) throw new Refused({ code: 'conflict', message: dryHireRefusal(m.name) })
    await checkWhere(ctx, a)
    await checkCaseIn(ctx, a.caseId)
    const number = await numberFor(ctx, a.number, a.modelId)
    const old = await oldNumberFor(ctx, a.oldNumber, a.id)
    await ctx.tx.query(
      `INSERT INTO assets (id, model_id, serial, place_id, case_id, status, notes, old_number, pat_due) VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8)`,
      [a.id, a.modelId, a.serial.trim(), a.placeId, a.caseId, a.notes, old, a.patDue]
    )
    await attachNumber(ctx, a.id, number)
    // Labelling one that was counted: the count goes down as the items go up.
    if (a.fromCount && (a.placeId || a.caseId) && (await getStock(ctx.tx, stockId(a.modelId, a)))) await adjust(ctx, a.modelId, a, { by: -1 })
    await emitAsset(ctx, a.id)
  },

  async 'asset.update'(ctx, a) {
    const asset = await mustAsset(ctx, a.id)
    if (a.modelId !== undefined && a.modelId !== asset.modelId) {
      const m = await mustModel(ctx, a.modelId)
      if (m.tracking !== 'serialised') throw new Refused({ code: 'conflict', message: `${m.name} is counted, not numbered, so an item can't be one.` })
      if (m.dryHire) throw new Refused({ code: 'conflict', message: dryHireRefusal(m.name) })
      const inside = await contentsOf(ctx.tx, a.id)
      if (!m.isCase && (inside.items > 0 || inside.counted > 0)) {
        throw new Refused({ code: 'conflict', message: `${asset.number} has kit in it, and ${m.name} doesn't hold other kit. Empty it first.` })
      }
    }
    const sets: string[] = []
    const values: unknown[] = [a.id]
    const set = (column: string, value: unknown) => sets.push(`${column} = $${values.push(value)}`)
    if (a.modelId !== undefined) set('model_id', a.modelId)
    if (a.serial !== undefined) set('serial', a.serial.trim())
    if (a.notes !== undefined) set('notes', a.notes)
    if (a.oldNumber !== undefined) set('old_number', await oldNumberFor(ctx, a.oldNumber, a.id))
    if (a.patDue !== undefined) set('pat_due', a.patDue)
    await ctx.tx.query(`UPDATE assets SET ${sets.join(', ')} WHERE id = $1`, values)
    // Its code named the product it was (ADR 0195), so it takes the next of its new product's; the old one still finds it.
    if (a.modelId !== undefined && a.modelId !== asset.modelId && readCode(asset.number)) {
      const number = await nextCode(ctx, a.modelId)
      await retireNumber(ctx, a.id)
      await attachNumber(ctx, a.id, number)
    }
    await emitAsset(ctx, a.id)
  },

  async 'asset.move'(ctx, a) {
    const asset = await mustActive(ctx, a.id)
    if (asset.placeId === a.placeId && asset.caseId === a.caseId) return
    await checkWhere(ctx, a, { id: a.id, levels: await levelsIn(ctx.tx, a.id) })
    if (a.caseId !== asset.caseId) await checkCaseIn(ctx, a.caseId, a.id)
    await ctx.tx.query('UPDATE assets SET place_id = $2, case_id = $3 WHERE id = $1', [a.id, a.placeId, a.caseId])
    await emitAsset(ctx, a.id)
  },

  async 'asset.relabel'(ctx, a) {
    const asset = await mustActive(ctx, a.id)
    const number = await numberFor(ctx, a.number, asset.modelId)
    await retireNumber(ctx, a.id)
    await attachNumber(ctx, a.id, number)
    await emitAsset(ctx, a.id)
  },

  async 'asset.retire'(ctx, a) {
    await retireItem(ctx, a.id, a.reason, a.note)
  },

  async 'asset.reinstate'(ctx, a) {
    const asset = await mustAsset(ctx, a.id)
    if (asset.status === 'active') return
    // Its product went with it, so there's nothing to bring it back as.
    await mustModel(ctx, asset.modelId)
    await ctx.tx.query(`UPDATE assets SET status = 'active', retired_reason = NULL, retired_note = NULL WHERE id = $1`, [a.id])
    await emitAsset(ctx, a.id)
  },

  async 'stock.set'(ctx, a) {
    const m = await mustModel(ctx, a.modelId)
    if (m.dryHire && a.qty > 0) throw new Refused({ code: 'conflict', message: dryHireRefusal(m.name) })
    if (a.qty > 0) await checkWhere(ctx, a)
    await adjust(ctx, a.modelId, a, { to: a.qty })
  },

  async 'stock.move'(ctx, a) {
    const m = await mustModel(ctx, a.modelId)
    const from = { placeId: a.fromPlaceId, caseId: a.fromCaseId }
    const to = { placeId: a.toPlaceId, caseId: a.toCaseId }
    const there = (await getStock(ctx.tx, stockId(a.modelId, from)))?.qty ?? 0
    if (there < a.qty) {
      throw new Refused({
        code: 'short',
        short: a.qty - there,
        message: `Only ${there} × ${m.name} counted at ${await whereName(ctx, from)}, not ${a.qty}. Count them again first.`,
      })
    }
    await checkWhere(ctx, to)
    await adjust(ctx, a.modelId, from, { by: -a.qty })
    await adjust(ctx, a.modelId, to, { by: a.qty })
  },
}
