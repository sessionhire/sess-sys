import type { PrinterOutput } from '@sh/shared'
import type { Queryable } from '../db.ts'

/** The one label printer's row (ADR 0191). */
export const PRINTER_ID = 'zt411'
/** The Brother relay's row (ADR 0278): the same switch, key, address and last heard from; its computer's name in name. */
export const RELAY_ID = 'ptouch-relay'

export interface PrinterRow {
  used: boolean
  secretHash: string | null
  pairedAt: string | null
  pairedOrigin: string | null
  serial: string | null
  name: string | null
  lastSeen: string | null
  /** How labels come out, as Admin chose, and whether that has still to reach the printer. */
  output: PrinterOutput
  outputPending: boolean
}

const NONE: PrinterRow = { used: false, secretHash: null, pairedAt: null, pairedOrigin: null, serial: null, name: null, lastSeen: null, output: { mode: 'tear' }, outputPending: false }

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export async function getPrinter(q: Queryable, id = PRINTER_ID): Promise<PrinterRow> {
  const { rows } = await q.query<Record<string, unknown>>(
    'SELECT used, secret_hash, paired_at, paired_origin, serial, name, last_seen, print_mode, darkness, speed, output_pending FROM label_printers WHERE id = $1',
    [id],
  )
  const r = rows[0]
  if (!r) return NONE
  return {
    used: r.used === true,
    secretHash: (r.secret_hash as string | null) ?? null,
    pairedAt: iso(r.paired_at),
    pairedOrigin: (r.paired_origin as string | null) ?? null,
    serial: (r.serial as string | null) ?? null,
    name: (r.name as string | null) ?? null,
    lastSeen: iso(r.last_seen),
    output: {
      mode: r.print_mode === 'peel' ? 'peel' : 'tear',
      ...(r.darkness === null || r.darkness === undefined ? {} : { darkness: Number(r.darkness) }),
      ...(r.speed === null || r.speed === undefined ? {} : { speed: Number(r.speed) }),
    },
    outputPending: r.output_pending === true,
  }
}

export async function setPrinterUsed(q: Queryable, on: boolean, id = PRINTER_ID) {
  await q.query(`INSERT INTO label_printers (id, used) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET used = EXCLUDED.used`, [id, on])
}

/** A new password, for the address the file was made for: whatever printer was paired before is forgotten. */
export async function pairPrinter(q: Queryable, secretHash: string, origin: string, id = PRINTER_ID) {
  await q.query(
    `INSERT INTO label_printers (id, used, secret_hash, paired_at, paired_origin) VALUES ($1, true, $2, now(), $3)
     ON CONFLICT (id) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, paired_at = EXCLUDED.paired_at, paired_origin = EXCLUDED.paired_origin, serial = NULL, name = NULL, last_seen = NULL`,
    [id, secretHash, origin],
  )
}

export async function forgetPrinter(q: Queryable, id = PRINTER_ID) {
  await q.query(
    'UPDATE label_printers SET secret_hash = NULL, paired_at = NULL, paired_origin = NULL, serial = NULL, name = NULL, last_seen = NULL WHERE id = $1',
    [id],
  )
}

/** The first serial number to connect after pairing: only if none is kept yet, so two at once can't both win. */
export async function lockSerial(q: Queryable, serial: string): Promise<boolean> {
  const { rows } = await q.query('UPDATE label_printers SET serial = $2 WHERE id = $1 AND serial IS NULL RETURNING serial', [PRINTER_ID, serial])
  return rows.length > 0
}

export async function printerSeen(q: Queryable, serial: string, name: string | undefined) {
  await q.query('UPDATE label_printers SET last_seen = now(), name = coalesce($3, name) WHERE id = $1 AND serial = $2', [PRINTER_ID, serial, name ?? null])
}

/** The relay asked: when, and the name of the computer it runs on. */
export async function relaySeen(q: Queryable, name: string) {
  await q.query('UPDATE label_printers SET last_seen = now(), name = $2 WHERE id = $1 AND secret_hash IS NOT NULL', [RELAY_ID, name])
}

/** How labels come out, as Admin chose: kept, and marked as still to reach the printer. */
export async function setPrinterOutput(q: Queryable, o: PrinterOutput) {
  await q.query(
    `INSERT INTO label_printers (id, print_mode, darkness, speed, output_pending) VALUES ($1, $2, $3, $4, true)
     ON CONFLICT (id) DO UPDATE SET print_mode = EXCLUDED.print_mode, darkness = EXCLUDED.darkness, speed = EXCLUDED.speed, output_pending = true`,
    [PRINTER_ID, o.mode, o.darkness ?? null, o.speed ?? null],
  )
}

/** The printer has been sent it. */
export async function printerOutputSent(q: Queryable) {
  await q.query('UPDATE label_printers SET output_pending = false WHERE id = $1', [PRINTER_ID])
}
