import type { Module } from '../migrations.ts'

/**
 * The shared to-do list's kept tasks (ADR 0286): the ones someone wrote,
 * and, for the ones devices work out from the app's own records, who has
 * each and whether it's to do first. A worked-out task has no row until
 * someone says one of those; its id is the one the devices work out for
 * it. Versioned on its own (tasks_schema_version), after the jobs and the
 * people it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id          text PRIMARY KEY,
    kind        text NOT NULL CHECK (kind IN ('hand', 'auto')),
    title       text NOT NULL DEFAULT '',
    note        text NOT NULL DEFAULT '',
    project_id  text REFERENCES projects(id) ON DELETE SET NULL,
    owner_id    text REFERENCES people(id),
    due_on      date,
    first       boolean NOT NULL DEFAULT false,
    done_at     timestamptz,
    done_by     text REFERENCES people(id),
    made_by     text REFERENCES people(id),
    made_at     timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS tasks_owner ON tasks (owner_id);
  CREATE INDEX IF NOT EXISTS tasks_project ON tasks (project_id);
  `,
]

export const TASKS: Module = { versionTable: 'tasks_schema_version', migrations: MIGRATIONS }
