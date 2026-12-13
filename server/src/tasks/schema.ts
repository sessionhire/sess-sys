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
  // What Claude raises (ADR 0287): what it raised a task as, the email thread a question came from, the part of the job a
  // thing to follow up opens, and a question's answer.
  `
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS raised text CHECK (raised IN ('question', 'follow-up'));
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS thread_id text;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS opens text;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS answer text NOT NULL DEFAULT '';
  CREATE INDEX IF NOT EXISTS tasks_thread ON tasks (thread_id) WHERE thread_id IS NOT NULL;
  `,
  // How long a task takes, in minutes, when someone said (ADR 0288); null takes its kind's usual time.
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS minutes integer;`,
  // The day a task is planned for (ADR 0289): when someone means to do it, beside the day it's wanted by.
  `
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_on date;
  CREATE INDEX IF NOT EXISTS tasks_plan ON tasks (plan_on) WHERE plan_on IS NOT NULL;
  `,
  // A task that comes round again (ADR 0291): how often, the day it was last done, and the day it was wanted by then.
  `
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS repeat text CHECK (repeat IN ('day', 'week', 'fortnight', 'month'));
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_done_on date;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_due_on date;
  `,
  // A task dismissed as not needing doing (ADR 0292): when, and by whom. Kept, so it can be brought back.
  `
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS dismissed_at timestamptz;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS dismissed_by text REFERENCES people(id);
  `,
]

export const TASKS: Module = { versionTable: 'tasks_schema_version', migrations: MIGRATIONS }
