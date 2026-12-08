import type { Module } from '../migrations.ts'

/**
 * Sub-hire (ADR 0253): the suppliers we hire kit in from, with who to talk
 * to and where their kit is collected from. A job's kit names a supplier by
 * its name (kit_lines.supplier, ADR 0014), so nothing here refers to the
 * warehouse's tables. Versioned on its own (subhire_schema_version), so
 * orders to suppliers can follow without touching the warehouse's list.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS suppliers (
    id        text PRIMARY KEY,
    name      text NOT NULL,
    contacts  jsonb NOT NULL DEFAULT '[]',
    address   text NOT NULL DEFAULT '',
    website   text NOT NULL DEFAULT '',
    hires     text NOT NULL DEFAULT '',
    notes     text NOT NULL DEFAULT ''
  );
  CREATE UNIQUE INDEX IF NOT EXISTS suppliers_name ON suppliers (lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')));
  `,
]

export const SUBHIRE: Module = { versionTable: 'subhire_schema_version', migrations: MIGRATIONS }
