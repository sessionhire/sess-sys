import type { Module } from '../migrations.ts'

/**
 * Consumables (ADR 0285): products used up on jobs, with the level to order more at, and what each job used. Versioned
 * on its own (consumables_schema_version), after the products and jobs it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS consumables (
    model_id    text PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
    reorder_at  integer CHECK (reorder_at IS NULL OR reorder_at >= 0),
    set_at      timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS consumable_uses (
    id          text PRIMARY KEY,
    project_id  text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    model_id    text NOT NULL REFERENCES models(id),
    qty         integer NOT NULL CHECK (qty > 0),
    by_person   text REFERENCES people(id),
    at          timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS consumable_uses_project ON consumable_uses (project_id);
  CREATE INDEX IF NOT EXISTS consumable_uses_model ON consumable_uses (model_id);
  `,
]

export const CONSUMABLES: Module = { versionTable: 'consumables_schema_version', migrations: MIGRATIONS }
