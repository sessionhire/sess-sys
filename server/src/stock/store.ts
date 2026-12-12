import { MAX_CASE_DEPTH, nameWithLength, productNameKey, type Asset, type LabelRun, type Model, type Place, type Stock, type Where } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** Reading warehouse rows back as the records devices see (ADR 0013). */

const MODEL = `id, name, department, category, tracking, is_case, value_cents, notes, pat_months, lifting_months, function_months, function_after_job, margin_pct::float8 AS margin_pct, mistake, aliases, list_id,
  is_rack, code, units, depth_mm, weight_kg::float8 AS weight_kg, power_w, dry_hire, supplier, hire_day_cents,
  rack_mount, rack_width, case_width_mm, case_height_mm, case_depth_mm, castors, power_limit_a, rack_part, length_m::float8 AS length_m, colour, manual_link, setup_notes, photo_at, code_number, to_check, to_char(function_after_job_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS function_after_job_from, to_finish, finish_by, panel,
  (SELECT json_agg(json_build_object('id', p.id, 'at', p.photo_at) ORDER BY p.photo_at, p.id) FROM model_photos p WHERE p.model_id = models.id) AS more_photos,
  merged_into, not_same, accessories`
const PLACE = `id, name, notes`
const STOCK = `id, model_id, place_id, case_id, qty`
// An item with its current number and the ones it had before, oldest first.
const ASSET = `a.id, a.model_id, a.serial, a.place_id, a.case_id, a.status, a.retired_reason, a.retired_note, a.notes, a.old_number, a.pat_due::text AS pat_due,
  (SELECT i.value FROM identifiers i WHERE i.asset_id = a.id AND i.retired_at IS NULL) AS number,
  coalesce((SELECT json_agg(i.value ORDER BY i.retired_at, i.value) FROM identifiers i
             WHERE i.asset_id = a.id AND i.retired_at IS NOT NULL), '[]') AS former`

type Row = Record<string, any>

export const toModel = (r: Row): Model => ({
  id: r.id,
  name: r.name,
  department: r.department,
  category: r.category,
  tracking: r.tracking,
  isCase: r.is_case,
  valueCents: r.value_cents,
  notes: r.notes,
  patMonths: r.pat_months,
  liftingMonths: r.lifting_months,
  functionMonths: r.function_months,
  functionAfterJob: r.function_after_job,
  ...(r.margin_pct != null ? { marginPct: r.margin_pct } : {}),
  mistake: r.mistake,
  aliases: r.aliases ?? [],
  ...(r.list_id ? { listId: r.list_id } : {}),
  isRack: r.is_rack,
  code: r.code,
  units: r.units,
  depthMm: r.depth_mm,
  weightKg: r.weight_kg,
  powerW: r.power_w,
  dryHire: r.dry_hire,
  supplier: r.supplier,
  hireDayCents: r.hire_day_cents,
  rackMount: r.rack_mount,
  rackWidth: r.rack_width,
  caseWidthMm: r.case_width_mm,
  caseHeightMm: r.case_height_mm,
  caseDepthMm: r.case_depth_mm,
  castors: r.castors,
  powerLimitA: r.power_limit_a,
  rackPart: r.rack_part,
  lengthM: r.length_m,
  colour: r.colour ?? null,
  manualLink: r.manual_link ?? '',
  setupNotes: r.setup_notes ?? '',
  // An LED panel's size (ADR 0207): there only for a panel.
  ...(r.panel ? { panel: r.panel } : {}),
  codeNumber: r.code_number,
  ...(r.to_check ? { toCheck: true } : {}),
  ...(r.function_after_job && r.function_after_job_from ? { functionAfterJobFrom: r.function_after_job_from } : {}),
  ...(r.to_finish ? { toFinish: { by: r.finish_by ?? '' } } : {}),
  ...(r.photo_at ? { photo: { at: new Date(r.photo_at).toISOString() } } : {}),
  // Combined (ADR 0231): there only where it says something.
  ...(r.merged_into ? { mergedInto: r.merged_into } : {}),
  ...(r.not_same?.length ? { notSame: r.not_same } : {}),
  // What goes out with it (ADR 0245), there only when it has some.
  ...(r.accessories?.length ? { accessories: r.accessories } : {}),
  // Its other photos (ADR 0233), there only when it has some.
  ...(r.more_photos?.length ? { morePhotos: r.more_photos.map((p: { id: string; at: string }) => ({ id: p.id, at: new Date(p.at).toISOString() })) } : {}),
})
export const toPlace = (r: Row): Place => ({ id: r.id, name: r.name, notes: r.notes })
export const toStock = (r: Row): Stock => ({ id: r.id, modelId: r.model_id, placeId: r.place_id, caseId: r.case_id, qty: r.qty })
export const toAsset = (r: Row): Asset => ({
  id: r.id,
  modelId: r.model_id,
  number: r.number ?? '',
  formerNumbers: r.former,
  serial: r.serial,
  oldNumber: r.old_number,
  patDue: r.pat_due,
  placeId: r.place_id,
  caseId: r.case_id,
  status: r.status,
  retiredReason: r.retired_reason,
  retiredNote: r.retired_note,
  notes: r.notes,
})

export async function getModel(q: Queryable, id: string, lock = false) {
  const { rows } = await q.query(`SELECT ${MODEL} FROM models WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  return rows[0] ? toModel(rows[0]) : undefined
}
/** Every product but those added by mistake: what the LED screen's sums look through for a screen's parts (ADR 0212). */
export async function liveModels(q: Queryable): Promise<Model[]> {
  const { rows } = await q.query(`SELECT ${MODEL} FROM models WHERE NOT mistake`)
  return rows.map(toModel)
}
export async function getPlace(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${PLACE} FROM places WHERE id = $1`, [id])
  return rows[0] ? toPlace(rows[0]) : undefined
}
export async function getAsset(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${ASSET} FROM assets a WHERE a.id = $1`, [id])
  return rows[0] ? toAsset(rows[0]) : undefined
}
export async function getStock(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${STOCK} FROM stock WHERE id = $1`, [id])
  return rows[0] ? toStock(rows[0]) : undefined
}

/** Another product or place already called this, whatever the capitals. A product added by mistake has given its name up. */
export async function nameTaken(q: Queryable, table: 'models' | 'places', name: string, except: string) {
  const { rows } = await q.query<{ name: string }>(
    `SELECT name FROM ${table} WHERE lower(name) = lower($1) AND id <> $2${table === 'models' ? ' AND NOT mistake' : ''}`,
    [name, except]
  )
  return rows[0]?.name
}

/**
 * Which other product has this name, length and colour (ADR 0202, 0247), as it's shown: "XLR" 10 m long and "XLR" 5 m long
 * are two products, and "XLR 10m" is the same as "XLR" 10 m long; "Pipe & Drape Black" is "Pipe & Drape" in black. Only
 * names that could match are read, by their first word.
 */
export async function productTaken(q: Queryable, m: { name: string; lengthM: number | null; colour?: string | null }, except: string) {
  const key = productNameKey(m)
  const first = key.split(/[\s|]/)[0] ?? ''
  const { rows } = await q.query<{ name: string; length_m: number | null; colour: string | null }>(
    `SELECT name, length_m, colour FROM models WHERE id <> $1 AND NOT mistake AND lower(name) LIKE '%' || $2 || '%'`,
    [except, first.replace(/[\\%_]/g, '\\$&')]
  )
  const read = (r: { name: string; length_m: number | null; colour: string | null }) => ({ name: r.name, lengthM: r.length_m === null ? null : Number(r.length_m), colour: r.colour })
  const hit = rows.find((r) => productNameKey(read(r)) === key)
  return hit && nameWithLength(read(hit))
}

/** Which other product has this stock code, whatever the capitals (ADR 0074). */
export async function codeTaken(q: Queryable, code: string, except: string) {
  const { rows } = await q.query<{ name: string }>(`SELECT name FROM models WHERE lower(code) = lower($1) AND code <> '' AND id <> $2 AND NOT mistake`, [code, except])
  return rows[0]?.name
}

/** Every item, retired ones too: what the stock list's rows are matched against (ADR 0026). */
export async function everyAsset(q: Queryable) {
  const { rows } = await q.query(`SELECT ${ASSET} FROM assets a ORDER BY a.id`)
  return rows.map(toAsset)
}

/** Which other item has this old tag, whatever the capitals (ADR 0026). */
export async function oldNumberUse(q: Queryable, old: string, except: string) {
  const { rows } = await q.query<{ id: string }>(`SELECT id FROM assets WHERE lower(old_number) = lower($1) AND old_number <> '' AND id <> $2`, [old, except])
  return rows[0]?.id
}

/** Which item has had this number, now or before. */
export async function numberUse(q: Queryable, number: string) {
  const { rows } = await q.query<{ asset_id: string; current: boolean }>(
    `SELECT asset_id, retired_at IS NULL AS current FROM identifiers WHERE value = $1`,
    [number]
  )
  return rows[0] ? { assetId: rows[0].asset_id, current: rows[0].current } : undefined
}

/**
 * One more than the highest number ever used or set aside for printing
 * (ADR 0015), so none is given out twice and none lands on a label that
 * isn't stuck on yet: a cancelled run's numbers among them, since its
 * labels may be printed.
 */
// The greatest number in use comes off identifiers_sh_number (schema.ts), so the expression here must stay as the index has it.
export async function nextNumber(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `SELECT greatest((SELECT max(substr(value, 4)::int) FROM identifiers WHERE kind = 'sh'),
                     (SELECT max(first_number + count - 1) FROM label_runs WHERE model_id IS NULL),
                     0)::int + 1 AS n`
  )
  return rows[0]!.n
}

const LABEL_RUN = `id, first_number, count, name, notes, model_id, prefix, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  cancelled_at IS NOT NULL AS cancelled, printed_to`

export const toLabelRun = (r: Row): LabelRun => ({
  id: r.id,
  first: r.first_number,
  count: r.count,
  name: r.name,
  notes: r.notes,
  createdAt: r.created_at,
  cancelled: r.cancelled,
  modelId: r.model_id,
  prefix: r.prefix,
  printed: r.printed_to,
})

export async function getLabelRun(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT ${LABEL_RUN} FROM label_runs WHERE id = $1`, [id])
  return rows[0] ? toLabelRun(rows[0]) : undefined
}

/** How many of a run's numbers are on items, or were before a new label replaced them. */
export async function runNumbersUsed(q: Queryable, run: Pick<LabelRun, 'first' | 'count' | 'prefix'>): Promise<number> {
  if (run.first === null) return 0
  if (run.prefix) {
    // A product's codes (ADR 0195): "0123-004", the item's number after the product's part and a hyphen.
    const { rows } = await q.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identifiers WHERE kind = 'code' AND left(value, 4) = $3 AND substr(value, 6)::int BETWEEN $1 AND $2`,
      [run.first, run.first + run.count - 1, run.prefix]
    )
    return rows[0]!.n
  }
  const { rows } = await q.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM identifiers WHERE kind = 'sh' AND substr(value, 4)::int BETWEEN $1 AND $2`,
    [run.first, run.first + run.count - 1]
  )
  return rows[0]!.n
}

/** The cases a case is in, starting with itself and working outwards. */
export async function caseChain(q: Queryable, caseId: string): Promise<string[]> {
  const { rows } = await q.query<{ id: string }>(
    `WITH RECURSIVE up(id, case_id, depth) AS (
       SELECT id, case_id, 1 FROM assets WHERE id = $1
       UNION ALL
       SELECT a.id, a.case_id, up.depth + 1 FROM assets a JOIN up ON a.id = up.case_id WHERE up.depth <= $2
     )
     SELECT id FROM up ORDER BY depth`,
    [caseId, MAX_CASE_DEPTH + 1]
  )
  return rows.map((r) => r.id)
}

/** How many cases deep an item goes: 1 for anything that isn't holding a case. */
export async function levelsIn(q: Queryable, assetId: string): Promise<number> {
  const { rows } = await q.query<{ levels: number }>(
    `WITH RECURSIVE down(id, depth) AS (
       SELECT id, 1 FROM assets WHERE id = $1
       UNION ALL
       SELECT a.id, down.depth + 1 FROM assets a JOIN down ON a.case_id = down.id WHERE a.status = 'active' AND down.depth <= $2
     )
     SELECT max(depth)::int AS levels FROM down`,
    [assetId, MAX_CASE_DEPTH + 1]
  )
  return rows[0]?.levels ?? 1
}

/** What's in a case, directly. */
export async function contentsOf(q: Queryable, caseId: string): Promise<{ items: number; counted: number }> {
  const { rows } = await q.query<{ items: number; counted: number }>(
    `SELECT (SELECT count(*)::int FROM assets WHERE case_id = $1 AND status = 'active') AS items,
            (SELECT coalesce(sum(qty), 0)::int FROM stock WHERE case_id = $1) AS counted`,
    [caseId]
  )
  return rows[0]!
}

/** What's at a place, directly. */
export async function atPlace(q: Queryable, placeId: string): Promise<{ items: number; counted: number }> {
  const { rows } = await q.query<{ items: number; counted: number }>(
    `SELECT (SELECT count(*)::int FROM assets WHERE place_id = $1 AND status = 'active') AS items,
            (SELECT coalesce(sum(qty), 0)::int FROM stock WHERE place_id = $1) AS counted`,
    [placeId]
  )
  return rows[0]!
}

/** A product's items (retired ones too) and counted stock. */
export async function usesOf(q: Queryable, modelId: string): Promise<{ items: number; active: number; counted: number }> {
  const { rows } = await q.query<{ items: number; active: number; counted: number }>(
    `SELECT (SELECT count(*)::int FROM assets WHERE model_id = $1) AS items,
            (SELECT count(*)::int FROM assets WHERE model_id = $1 AND status = 'active') AS active,
            (SELECT coalesce(sum(qty), 0)::int FROM stock WHERE model_id = $1) AS counted`,
    [modelId]
  )
  return rows[0]!
}

/** Cases of this product that are holding something. */
export async function casesInUse(q: Queryable, modelId: string): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM assets c
      WHERE c.model_id = $1
        AND (EXISTS (SELECT 1 FROM assets a WHERE a.case_id = c.id AND a.status = 'active') OR EXISTS (SELECT 1 FROM stock s WHERE s.case_id = c.id))`,
    [modelId]
  )
  return rows[0]!.n
}

export const whereOf = (w: Where) => ({ placeId: w.placeId ?? null, caseId: w.caseId ?? null })

/** Why nothing more is done as a product made part of another (ADR 0231): it's that other now. */
export async function mergedWords(q: Queryable, m: { name: string; mergedInto?: string }) {
  const kept = m.mergedInto ? await getModel(q, m.mergedInto) : undefined
  return `${m.name} is now part of ${kept?.name ?? 'another product'}, so make the change there.`
}

/** The product a merged one is now, following one made part of another that was later made part of a third. */
export async function keptProduct(q: Queryable, id: string): Promise<string> {
  let at = id
  for (let i = 0; i < 20; i++) {
    const { rows } = await q.query<{ merged_into: string | null }>('SELECT merged_into FROM models WHERE id = $1', [at])
    const next = rows[0]?.merged_into
    if (!next) return at
    at = next
  }
  return at
}
