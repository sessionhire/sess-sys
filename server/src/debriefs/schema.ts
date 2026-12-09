import type { Module } from '../migrations.ts'

/**
 * Jobs' debriefs (ADR 0257): what each member of staff who was there says
 * of a show afterwards. One a person a job, so a second save of the same
 * job by them is their first changed. Versioned on its own
 * (debriefs_schema_version), after the jobs and the people it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS debriefs (
    id          text PRIMARY KEY,
    project_id  text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    by_person   text REFERENCES people(id),
    wrong       text NOT NULL DEFAULT '',
    unused      text NOT NULL DEFAULT '',
    venue       text NOT NULL DEFAULT '',
    saved_at    timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS debriefs_one_each ON debriefs (project_id, by_person) WHERE by_person IS NOT NULL;
  CREATE INDEX IF NOT EXISTS debriefs_project ON debriefs (project_id);
  `,
]

export const DEBRIEFS: Module = { versionTable: 'debriefs_schema_version', migrations: MIGRATIONS }
