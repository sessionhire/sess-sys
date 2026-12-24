import type { Module } from '../migrations.ts'

/**
 * Bugs and ideas about the app (ADR 0317), sent from a freelancer's own
 * page. Versioned on its own (reports_schema_version), after the people it
 * names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS app_reports (
    id          text PRIMARY KEY,
    kind        text NOT NULL CHECK (kind IN ('bug', 'idea')),
    what        text NOT NULL,
    person_id   text REFERENCES people(id),
    device      text,
    state       text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'no')),
    sent_at     timestamptz NOT NULL DEFAULT now(),
    settled_at  timestamptz
  );
  CREATE INDEX IF NOT EXISTS app_reports_person ON app_reports (person_id);
  `,
]

export const REPORTS: Module = { versionTable: 'reports_schema_version', migrations: MIGRATIONS }
