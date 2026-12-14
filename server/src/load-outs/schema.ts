import type { Module } from '../migrations.ts'

/**
 * Jobs' load-out checks (ADR 0302): who checked the van at the end of a job, against how many pieces, and what wasn't
 * on it. One a job. Versioned on its own (load_outs_schema_version), after the jobs, people and products it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS load_outs (
    id          text PRIMARY KEY,
    project_id  text NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
    by_person   text REFERENCES people(id),
    pieces      integer NOT NULL CHECK (pieces >= 0),
    short       jsonb NOT NULL DEFAULT '[]',
    saved_at    timestamptz NOT NULL DEFAULT now()
  );
  `,
]

export const LOAD_OUTS: Module = { versionTable: 'load_outs_schema_version', migrations: MIGRATIONS }
