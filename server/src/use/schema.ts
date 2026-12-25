import type { Module } from '../migrations.ts'

/**
 * How the app is used (ADR 0215): a row for each screen a person opened,
 * so the paths people really take can be set beside the ones the app was
 * drawn for. A screen is kept as its shape ("#jobs/:id/crew"), never which
 * job or person it showed. Staff are named by their account, for the
 * directors alone, and a freelancer on their own page by their person (ADR
 * 0324); a client's quote page and the Apply page are counted with nobody
 * to them. Rows are kept 90 days, then
 * only a count for each day, screen and kind of person stays. Versioned on
 * its own (use_schema_version), backed up and exported like the rest.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS use_screens (
    id         bigserial PRIMARY KEY,
    at         timestamptz NOT NULL DEFAULT now(),
    who        text NOT NULL CHECK (who IN ('staff', 'link', 'client', 'public')),
    user_id    text,
    role       text,
    visit      text,
    client_id  text,
    screen     text NOT NULL,
    desk       boolean,
    version    text
  );
  CREATE INDEX IF NOT EXISTS use_screens_at ON use_screens (at);
  CREATE INDEX IF NOT EXISTS use_screens_visit ON use_screens (visit, at, id);
  CREATE INDEX IF NOT EXISTS use_screens_user ON use_screens (user_id, at);
  CREATE TABLE IF NOT EXISTS use_days (
    day     date NOT NULL,
    who     text NOT NULL,
    screen  text NOT NULL,
    opens   integer NOT NULL DEFAULT 0,
    PRIMARY KEY (day, who, screen)
  );
  ALTER TABLE settings ADD COLUMN IF NOT EXISTS no_use_record boolean;
  `,
  // Whose own page it was, for a freelancer's (ADR 0324). Pages opened before have nobody, and stay so.
  `
  ALTER TABLE use_screens ADD COLUMN IF NOT EXISTS person_id text;
  CREATE INDEX IF NOT EXISTS use_screens_person ON use_screens (person_id, at) WHERE person_id IS NOT NULL;
  `,
]

export const USE: Module = { versionTable: 'use_schema_version', migrations: MIGRATIONS }
