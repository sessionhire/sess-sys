import type { Module } from '../migrations.ts'

/**
 * Jobs' fly sheets (ADR 0390): what's typed in of each PA hang, the version last issued to the crew, each line ticked and
 * who has opened which version. Ticks and opens are rows of their own, so two people ticking at once never write over each
 * other. Versioned on its own (fly_sheets_schema_version), after the jobs and people it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS fly_sheets (
    id              text PRIMARY KEY,
    project_id      text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    content         jsonb NOT NULL,
    rev             integer NOT NULL DEFAULT 1,
    issued          jsonb,
    issued_version  integer,
    issued_at       timestamptz,
    issued_by       text REFERENCES people(id),
    made_at         timestamptz NOT NULL DEFAULT now(),
    CHECK ((issued IS NULL) = (issued_version IS NULL) AND (issued IS NULL) = (issued_at IS NULL))
  );
  CREATE INDEX IF NOT EXISTS fly_sheets_project ON fly_sheets (project_id);
  CREATE TABLE IF NOT EXISTS fly_sheet_ticks (
    sheet_id   text NOT NULL REFERENCES fly_sheets(id) ON DELETE CASCADE,
    line       text NOT NULL,
    ticked     boolean NOT NULL,
    version    integer NOT NULL,
    by_person  text REFERENCES people(id),
    at         timestamptz NOT NULL,
    PRIMARY KEY (sheet_id, line)
  );
  CREATE TABLE IF NOT EXISTS fly_sheet_opened (
    sheet_id   text NOT NULL REFERENCES fly_sheets(id) ON DELETE CASCADE,
    person_id  text NOT NULL REFERENCES people(id),
    version    integer NOT NULL,
    at         timestamptz NOT NULL,
    PRIMARY KEY (sheet_id, person_id)
  );
  `,
]

export const FLY_SHEETS: Module = { versionTable: 'fly_sheets_schema_version', migrations: MIGRATIONS }
