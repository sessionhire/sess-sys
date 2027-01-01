import type { Module } from '../migrations.ts'

/**
 * Vans and drivers (ADR 0047): the company's vehicles and their checks, and
 * each booked on a job or one of its phases with a driver from the crew.
 * Versioned on their own (vehicles_schema_version), so they never fight
 * the warehouse's or the crew's migrations, and backed up and exported
 * like every module's tables. A vehicle's checks are a JSON record by
 * kind, as a person's certificates are, so a new kind needs no migration.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS vehicles (
    id            text PRIMARY KEY,
    name          text NOT NULL,
    registration  text NOT NULL DEFAULT '',
    kind          text NOT NULL,
    seats         integer,
    payload_kg    integer,
    notes         text NOT NULL DEFAULT '',
    checks        jsonb NOT NULL DEFAULT '{}',
    off_since     date,
    off_until     date,
    off_note      text NOT NULL DEFAULT '',
    archived      boolean NOT NULL DEFAULT false
  );
  CREATE TABLE IF NOT EXISTS vehicle_bookings (
    id          text PRIMARY KEY,
    vehicle_id  text NOT NULL REFERENCES vehicles(id),
    project_id  text NOT NULL REFERENCES projects(id),
    phase_id    text REFERENCES phases(id),
    start_day   date NOT NULL,
    end_day     date NOT NULL,
    driver_id   text REFERENCES people(id),
    notes       text NOT NULL DEFAULT '',
    override    boolean NOT NULL DEFAULT false,
    CHECK (start_day <= end_day)
  );
  CREATE INDEX IF NOT EXISTS vehicle_bookings_vehicle ON vehicle_bookings (vehicle_id, start_day);
  CREATE INDEX IF NOT EXISTS vehicle_bookings_project ON vehicle_bookings (project_id);
  CREATE INDEX IF NOT EXISTS vehicle_bookings_driver ON vehicle_bookings (driver_id);
  `,
  // The road (ADR 0179): the drive each way as the office knows it, when it's due at the venue, and when it leaves it.
  `
  ALTER TABLE vehicle_bookings ADD COLUMN IF NOT EXISTS drive_minutes integer;
  ALTER TABLE vehicle_bookings ADD COLUMN IF NOT EXISTS arrive_by text;
  ALTER TABLE vehicle_bookings ADD COLUMN IF NOT EXISTS leave_at text;
  `,
  // Each vehicle's own page, its documents and its faults (ADR 0353). The page's code is a key to the page, as a freelancer's
  // link is, and every vehicle has one from the start: the default is worked out row by row.
  `
  ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS page_code text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', '');
  CREATE UNIQUE INDEX IF NOT EXISTS vehicles_page_code ON vehicles (page_code);
  CREATE TABLE IF NOT EXISTS vehicle_documents (
    id          text PRIMARY KEY,
    vehicle_id  text NOT NULL REFERENCES vehicles(id),
    kind        text NOT NULL,
    title       text NOT NULL,
    link        text,
    shown       boolean NOT NULL DEFAULT false,
    sender      text NOT NULL DEFAULT '',
    checked_at  timestamptz,
    added_at    timestamptz NOT NULL DEFAULT now(),
    file_key    text,
    file_type   text,
    file_bytes  integer,
    file_at     timestamptz
  );
  CREATE INDEX IF NOT EXISTS vehicle_documents_vehicle ON vehicle_documents (vehicle_id);
  CREATE TABLE IF NOT EXISTS vehicle_faults (
    id          text PRIMARY KEY,
    vehicle_id  text NOT NULL REFERENCES vehicles(id),
    note        text NOT NULL,
    safe        boolean NOT NULL,
    reporter    text NOT NULL DEFAULT '',
    at          timestamptz NOT NULL DEFAULT now(),
    closed_at   timestamptz,
    repair      text NOT NULL DEFAULT '',
    file_key    text,
    file_type   text,
    file_bytes  integer,
    file_at     timestamptz
  );
  CREATE INDEX IF NOT EXISTS vehicle_faults_vehicle ON vehicle_faults (vehicle_id);
  `,
]

export const VEHICLES: Module = { versionTable: 'vehicles_schema_version', migrations: MIGRATIONS }
