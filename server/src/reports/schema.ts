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
  // Screenshots with a report (ADR 0319): kept as documents' files are, on the same list of files to delete.
  `
  CREATE TABLE IF NOT EXISTS app_report_shots (
    id         text PRIMARY KEY,
    report_id  text NOT NULL REFERENCES app_reports(id) ON DELETE CASCADE,
    place      integer NOT NULL,
    file_key   text NOT NULL UNIQUE,
    file_type  text NOT NULL CHECK (file_type IN ('jpeg', 'png', 'webp')),
    file_bytes integer NOT NULL
  );
  CREATE INDEX IF NOT EXISTS app_report_shots_report ON app_report_shots (report_id);
  `,
  // Where each is at, in five steps rather than three (ADR 0322), and when it last moved; and its issue on GitHub.
  `
  ALTER TABLE app_reports DROP CONSTRAINT IF EXISTS app_reports_state_check;
  ALTER TABLE app_reports ADD CONSTRAINT app_reports_state_check CHECK (state IN ('open', 'looking', 'building', 'done', 'no'));
  ALTER TABLE app_reports ADD COLUMN IF NOT EXISTS moved_at timestamptz;
  ALTER TABLE app_reports ADD COLUMN IF NOT EXISTS issue_number integer UNIQUE;
  ALTER TABLE app_reports ADD COLUMN IF NOT EXISTS issue_state text CHECK (issue_state IN ('open', 'looking', 'building', 'done', 'no'));
  ALTER TABLE app_reports ADD COLUMN IF NOT EXISTS issue_tried_at timestamptz;
  UPDATE app_reports SET moved_at = settled_at WHERE moved_at IS NULL;
  `,
]

export const REPORTS: Module = { versionTable: 'reports_schema_version', migrations: MIGRATIONS }
