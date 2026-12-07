import type { Module } from '../migrations.ts'

/**
 * Current RMS, read through its API (ADR 0078): a copy of every
 * opportunity and its lines, kept by Current RMS's own ids, and a row for
 * each time it was read. Versioned on its own (rms_schema_version), and
 * backed up and exported like every module's tables. Nothing here refers
 * to the app's own records but rms_matches, the office's links from an
 * opportunity to its job (ADR 0092).
 *
 * The copy is never sent to devices; the server answers the office and
 * directors' screens from it, since it is all prices. A client's contacts
 * aren't kept, only the organisation's name.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS rms_opportunities (
    id                  integer PRIMARY KEY,
    number              text NOT NULL DEFAULT '',
    subject             text NOT NULL DEFAULT '',
    client              text NOT NULL DEFAULT '',
    venue               text NOT NULL DEFAULT '',
    state               text NOT NULL DEFAULT '',
    status              text NOT NULL DEFAULT '',
    starts_at           timestamptz,
    ends_at             timestamptz,
    net_cents           bigint NOT NULL DEFAULT 0,
    gross_cents         bigint NOT NULL DEFAULT 0,
    rental_cents        bigint NOT NULL DEFAULT 0,
    sale_cents          bigint NOT NULL DEFAULT 0,
    service_cents       bigint NOT NULL DEFAULT 0,
    surcharge_cents     bigint NOT NULL DEFAULT 0,
    tax_cents           bigint NOT NULL DEFAULT 0,
    undiscounted_cents  bigint NOT NULL DEFAULT 0,
    chargeable_days     numeric,
    discount_category   text NOT NULL DEFAULT '',
    price_category      text NOT NULL DEFAULT '',
    tags                jsonb NOT NULL DEFAULT '[]',
    created_at          timestamptz,
    updated_at          timestamptz,
    read_at             timestamptz NOT NULL DEFAULT now(),
    lines_read_for      timestamptz
  );
  CREATE INDEX IF NOT EXISTS rms_opportunities_starts ON rms_opportunities (starts_at DESC NULLS LAST);
  CREATE TABLE IF NOT EXISTS rms_lines (
    id                integer PRIMARY KEY,
    opportunity_id    integer NOT NULL REFERENCES rms_opportunities(id) ON DELETE CASCADE,
    path              text NOT NULL DEFAULT '',
    kind              text NOT NULL DEFAULT '',
    transaction_type  text NOT NULL DEFAULT '',
    item_type         text NOT NULL DEFAULT '',
    item_id           integer,
    name              text NOT NULL DEFAULT '',
    description       text NOT NULL DEFAULT '',
    quantity          numeric NOT NULL DEFAULT 0,
    price_cents       bigint NOT NULL DEFAULT 0,
    discount_pct      numeric NOT NULL DEFAULT 0,
    chargeable_days   numeric,
    rate_definition   text NOT NULL DEFAULT '',
    period            text NOT NULL DEFAULT '',
    unit_cents        bigint NOT NULL DEFAULT 0,
    total_cents       bigint NOT NULL DEFAULT 0,
    tax_cents         bigint NOT NULL DEFAULT 0,
    sub_rent          boolean NOT NULL DEFAULT false,
    starts_at         timestamptz,
    ends_at           timestamptz
  );
  CREATE INDEX IF NOT EXISTS rms_lines_opportunity ON rms_lines (opportunity_id, path);
  CREATE TABLE IF NOT EXISTS rms_reads (
    id              bigserial PRIMARY KEY,
    started_at      timestamptz NOT NULL,
    finished_at     timestamptz,
    opportunities   integer NOT NULL DEFAULT 0,
    lines           integer NOT NULL DEFAULT 0,
    error           text,
    stopped         boolean NOT NULL DEFAULT false
  );
  `,
  // Each opportunity linked to the job it was for (ADR 0092), by the office, so the job's quote can show it. One job can
  // have several (a quote and its revisions), an opportunity one job. Left when the job goes, and skipped.
  `
  CREATE TABLE IF NOT EXISTS rms_matches (
    opportunity_id  integer PRIMARY KEY REFERENCES rms_opportunities(id) ON DELETE CASCADE,
    project_id      text NOT NULL,
    linked_by       text NOT NULL DEFAULT '',
    linked_at       timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS rms_matches_project ON rms_matches (project_id);
  `,
  // An open quote the office says isn't going ahead, taken off the master calendar (ADR 0134): Current RMS's statuses
  // can't be trusted, so this is the office's word here. Nothing in Current RMS changes.
  `
  CREATE TABLE IF NOT EXISTS rms_set_aside (
    opportunity_id  integer PRIMARY KEY REFERENCES rms_opportunities(id) ON DELETE CASCADE,
    set_by          text NOT NULL DEFAULT '',
    set_at          timestamptz NOT NULL DEFAULT now()
  );
  `,
  // Each product's hire price as Current RMS has it (ADR 0132), from the last read of its products and their rates, for
  // filling the price list in. A copy to read: replaced whole by each read that finishes.
  `
  CREATE TABLE IF NOT EXISTS rms_products (
    id               integer PRIMARY KEY,
    name             text NOT NULL,
    price_cents      integer CHECK (price_cents > 0),
    rate_definition  text NOT NULL DEFAULT '',
    read_at          timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS rms_price_reads (
    id           bigserial PRIMARY KEY,
    started_at   timestamptz NOT NULL,
    finished_at  timestamptz,
    products     integer NOT NULL DEFAULT 0,
    error        text,
    stopped      boolean NOT NULL DEFAULT false
  );
  `,
  // Current RMS's organisations, venues and contacts (ADR 0136), from the last read of them, for filling clients and
  // venues in. A copy to read: replaced whole by each read that finishes.
  `
  CREATE TABLE IF NOT EXISTS rms_members (
    id       integer PRIMARY KEY,
    kind     text NOT NULL CHECK (kind IN ('organisation', 'venue', 'contact')),
    name     text NOT NULL,
    active   boolean NOT NULL DEFAULT true,
    address  text NOT NULL DEFAULT '',
    email    text NOT NULL DEFAULT '',
    phone    text NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS rms_member_links (
    parent_id   integer NOT NULL,
    contact_id  integer NOT NULL,
    PRIMARY KEY (parent_id, contact_id)
  );
  CREATE TABLE IF NOT EXISTS rms_member_reads (
    id           bigserial PRIMARY KEY,
    started_at   timestamptz NOT NULL,
    finished_at  timestamptz,
    members      integer NOT NULL DEFAULT 0,
    error        text,
    stopped      boolean NOT NULL DEFAULT false
  );
  `,
  // Dates the office corrected here (ADR 0138): what Current RMS says is kept in rms_starts_at and rms_ends_at, read
  // again each time, and starts_at and ends_at are the dates to go by, the correction's when there is one. The show
  // days Current RMS keeps beside the hire's are read too.
  `
  ALTER TABLE rms_opportunities ADD COLUMN IF NOT EXISTS rms_starts_at timestamptz;
  ALTER TABLE rms_opportunities ADD COLUMN IF NOT EXISTS rms_ends_at timestamptz;
  ALTER TABLE rms_opportunities ADD COLUMN IF NOT EXISTS show_starts_at timestamptz;
  ALTER TABLE rms_opportunities ADD COLUMN IF NOT EXISTS show_ends_at timestamptz;
  UPDATE rms_opportunities SET rms_starts_at = starts_at, rms_ends_at = ends_at WHERE rms_starts_at IS NULL AND rms_ends_at IS NULL;
  CREATE TABLE IF NOT EXISTS rms_dates_fixed (
    opportunity_id  integer PRIMARY KEY REFERENCES rms_opportunities(id) ON DELETE CASCADE,
    starts_on       date NOT NULL,
    ends_on         date NOT NULL CHECK (ends_on >= starts_on),
    set_by          text NOT NULL DEFAULT '',
    set_at          timestamptz NOT NULL DEFAULT now()
  );
  `,
  // Each product's replacement charge as Current RMS has it (ADR 0197), read with its hire price, for filling in
  // replacement values where a product has none.
  `
  ALTER TABLE rms_products ADD COLUMN IF NOT EXISTS replacement_cents integer CHECK (replacement_cents > 0);
  `,
  // An accessory the past quotes suggest for a product that the office said isn't one (ADR 0245, step 3), so it isn't
  // suggested again. By the app's own product ids, with no reference to them: a product that goes takes nothing with it.
  `
  CREATE TABLE IF NOT EXISTS rms_accessories_dropped (
    model_id      text NOT NULL,
    accessory_id  text NOT NULL,
    set_by        text NOT NULL DEFAULT '',
    set_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (model_id, accessory_id)
  );
  `,
]

export const RMS: Module = { versionTable: 'rms_schema_version', migrations: MIGRATIONS }
