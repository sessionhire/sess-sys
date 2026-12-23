import type { Db } from '../db.ts'
import type { Module } from '../migrations.ts'

/**
 * Jobs (ADR 0007): clients, venues, jobs (projects) and their phases.
 * Versioned on their own (projects_schema_version), like the crew module.
 * Set up before crew, whose calls refer to jobs and phases.
 *
 * Nothing here is deleted except phases: a job that didn't happen is
 * cancelled or lost, so the history and the export keep every job.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS clients (
    id        text PRIMARY KEY,
    name      text NOT NULL,
    contacts  jsonb NOT NULL DEFAULT '[]',
    notes     text NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS venues (
    id       text PRIMARY KEY,
    name     text NOT NULL,
    address  text NOT NULL DEFAULT '',
    notes    text NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS projects (
    id         text PRIMARY KEY,
    name       text NOT NULL,
    client_id  text REFERENCES clients(id),
    venue_id   text REFERENCES venues(id),
    status     text NOT NULL CHECK (status IN ('enquiry', 'quoted', 'confirmed', 'cancelled', 'lost')),
    notes      text NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS phases (
    id          text PRIMARY KEY,
    project_id  text NOT NULL REFERENCES projects(id),
    name        text NOT NULL,
    start_day   date NOT NULL,
    end_day     date NOT NULL,
    venue_id    text REFERENCES venues(id),
    notes       text NOT NULL DEFAULT '',
    CHECK (start_day <= end_day)
  );
  CREATE INDEX IF NOT EXISTS phases_project ON phases (project_id, start_day);
  CREATE INDEX IF NOT EXISTS phases_days ON phases (start_day, end_day);
  `,
  // Jobs brought in from Google Calendar (ADR 0011) keep their events on the
  // organiser's calendar, named here, so the calendar sync leaves them out.
  `
  ALTER TABLE projects ADD COLUMN IF NOT EXISTS source_calendar text;
  `,
  // Who crew ring on the day, on each phase's call sheet (ADR 0021): a person in the crew module.
  `
  ALTER TABLE phases ADD COLUMN IF NOT EXISTS contact_id text;
  `,
  // The days a job's kit is held before it's needed and after (ADR 0031): one of each, as usual.
  `
  ALTER TABLE projects ADD COLUMN IF NOT EXISTS prep_days integer NOT NULL DEFAULT 1 CHECK (prep_days BETWEEN 0 AND 14);
  ALTER TABLE projects ADD COLUMN IF NOT EXISTS return_days integer NOT NULL DEFAULT 1 CHECK (return_days BETWEEN 0 AND 14);
  `,
  // What kind of job (ADR 0037): a gig, a dry hire, an errand or a meeting. Everything before kinds was a gig.
  `
  ALTER TABLE projects ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'gig' CHECK (kind IN ('gig', 'hire', 'errand', 'meeting'));
  `,
  // Where each venue is on the map (ADR 0057): both or neither, until someone puts it there.
  `
  ALTER TABLE venues ADD COLUMN IF NOT EXISTS lat double precision CHECK (lat BETWEEN -90 AND 90);
  ALTER TABLE venues ADD COLUMN IF NOT EXISTS lng double precision CHECK (lng BETWEEN -180 AND 180);
  ALTER TABLE venues ADD CONSTRAINT venues_pin_whole CHECK ((lat IS NULL) = (lng IS NULL));
  `,
  // How many crew the venue or client brings on each phase: a count, nobody booked through the app.
  `
  ALTER TABLE phases ADD COLUMN IF NOT EXISTS local_crew integer NOT NULL DEFAULT 0 CHECK (local_crew BETWEEN 0 AND 999);
  `,
  // Where a client's quotes go (ADR 0084): their address, as on a letter.
  `
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';
  `,
  // When a client pays, and who to ask for at a venue (ADR 0119). Payment terms: null for the company's own, 'before', or
  // a number of days from the invoice. The venue's contact is one contact as a client keeps them, or null.
  `
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS payment_terms text CHECK (payment_terms = 'before' OR payment_terms ~ '^[0-9]{1,3}$');
  ALTER TABLE venues ADD COLUMN IF NOT EXISTS contact jsonb;
  `,
  // A job's office notes (ADR 0151), which never leave the app; its notes are the crew's.
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS office_notes text NOT NULL DEFAULT '';`,
  // A dry hire's handover (ADR 0183): delivery or collection, its times, and where it's delivered to, as one record.
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS hire jsonb;`,
  // How the office has a job's LED screens cabled (ADR 0217): a list, a screen each, with none where the wiring plan takes its own way.
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS cabled jsonb;`,
  // Undo just after Cancel this job (ADR 0220): what the press sends crew waits until goes_at, and what it changed is kept
  // till then, to put back. One a job, the latest; a row whose wait is over is only history, and the next stop replaces it.
  `
  CREATE TABLE IF NOT EXISTS job_stops (
    project_id text PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    goes_at timestamptz NOT NULL,
    status text NOT NULL,
    office_notes text NOT NULL,
    calls jsonb NOT NULL,
    offers jsonb NOT NULL
  );
  `,
  // The day a job was put in the app, in Ireland (ADR 0306), which one with no quote goes by when its billing is asked about.
  // Nobody wrote it down for the jobs from before, so they have none.
  `
  ALTER TABLE projects ADD COLUMN IF NOT EXISTS made_on date;
  ALTER TABLE projects ALTER COLUMN made_on SET DEFAULT (now() AT TIME ZONE 'Europe/Dublin')::date;
  `,
]

export const PROJECTS: Module = { versionTable: 'projects_schema_version', migrations: MIGRATIONS }
