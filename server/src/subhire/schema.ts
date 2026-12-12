import type { Module } from '../migrations.ts'

/**
 * Sub-hire (ADR 0253): the suppliers we hire kit in from, with who to talk
 * to and where their kit is collected from. A job's kit names a supplier by
 * its name (kit_lines.supplier, ADR 0014), so nothing here refers to the
 * warehouse's tables; orders to them (ADR 0254) refer to jobs. Versioned on its own (subhire_schema_version), so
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
  // Orders to suppliers (ADR 0254): one to a supplier for a job, numbered as it's made, with each line's product, how many and
  // what was agreed for it (sent apart, to devices sent money). A job merged into another takes its orders with it.
  `
  CREATE TABLE IF NOT EXISTS subhire_orders (
    id            text PRIMARY KEY,
    project_id    text NOT NULL REFERENCES projects(id),
    supplier      text NOT NULL,
    number        integer NOT NULL UNIQUE,
    status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ordered', 'confirmed', 'cancelled')),
    delivery      text NOT NULL DEFAULT 'deliver' CHECK (delivery IN ('deliver', 'collect')),
    in_day        date,
    back_day      date,
    lines         jsonb NOT NULL DEFAULT '[]',
    supplier_ref  text NOT NULL DEFAULT '',
    notes         text NOT NULL DEFAULT '',
    made_at       timestamptz NOT NULL DEFAULT now(),
    CHECK (in_day IS NULL OR back_day IS NULL OR in_day <= back_day)
  );
  CREATE INDEX IF NOT EXISTS subhire_orders_project ON subhire_orders (project_id);
  -- The last order number given, so one taken away before it was sent isn't given again.
  CREATE TABLE IF NOT EXISTS subhire_numbers (id text PRIMARY KEY, last integer NOT NULL);
  `,
  // The kit itself (ADR 0255): for each product on an order, how many came in, went out with the job, came back, and went
  // back to the supplier, with how many of those were damaged and a note.
  `
  ALTER TABLE subhire_orders ADD COLUMN IF NOT EXISTS got jsonb NOT NULL DEFAULT '[]';
  `,
  // A sub-hire over several shows (ADR 0258) is for no one job; it always says its days, so its kit counts as ours on them.
  `
  ALTER TABLE subhire_orders ALTER COLUMN project_id DROP NOT NULL;
  ALTER TABLE subhire_orders DROP CONSTRAINT IF EXISTS subhire_orders_long_days;
  ALTER TABLE subhire_orders ADD CONSTRAINT subhire_orders_long_days CHECK (project_id IS NOT NULL OR (in_day IS NOT NULL AND back_day IS NOT NULL));
  `,
  // How many days' notice a supplier needs (ADR 0281), for the shortage forecast's day to order by; null for the usual week.
  `
  ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS notice_days integer CHECK (notice_days IS NULL OR notice_days BETWEEN 0 AND 90);
  `,
]

export const SUBHIRE: Module = { versionTable: 'subhire_schema_version', migrations: MIGRATIONS }
