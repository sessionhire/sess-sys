import type { Module } from '../migrations.ts'

/**
 * People's documents (ADR 0029), those kept on venues, clients (ADR 0032) and jobs (ADR 0196), and photos of jobs (ADR 0182). Versioned on their own
 * (documents_schema_version), so they never fight the crew migrations,
 * and backed up and exported like every module's tables. Devices never
 * see where a file is kept, nor the list of files to delete.
 *
 * A file is put on the list of files to delete before it's written to the
 * storage, and taken off it in the change that puts it on a document; a
 * document removed, replaced or erased puts its file back on. So whatever
 * fails part way, no file the app wrote is ever left in the storage
 * without the list saying so.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS documents (
    id          text PRIMARY KEY,
    person_id   text NOT NULL REFERENCES people(id),
    kind        text NOT NULL,
    title       text NOT NULL,
    expires     date,
    file_key    text UNIQUE,
    file_type   text CHECK (file_type IN ('pdf', 'jpeg', 'png', 'webp', 'heic')),
    file_bytes  integer,
    file_at     timestamptz,
    sent_via    text NOT NULL CHECK (sent_via IN ('office', 'link')),
    sent_at     timestamptz NOT NULL,
    checked_at  timestamptz,
    renews      text
  );
  CREATE INDEX IF NOT EXISTS documents_person ON documents (person_id);
  CREATE TABLE IF NOT EXISTS document_files_to_delete (
    key         text PRIMARY KEY,
    since       timestamptz NOT NULL,
    after       timestamptz NOT NULL,
    tries       integer NOT NULL DEFAULT 0,
    last_error  text
  );
  `,
  // Documents kept on venues and clients (ADR 0032): a file kept as people's are, on the same list of files to delete, or
  // a link, or both. Exactly one of venue and client.
  `
  CREATE TABLE IF NOT EXISTS attachments (
    id          text PRIMARY KEY,
    venue_id    text REFERENCES venues(id),
    client_id   text REFERENCES clients(id),
    kind        text NOT NULL,
    title       text NOT NULL,
    link        text,
    file_key    text UNIQUE,
    file_type   text CHECK (file_type IN ('pdf', 'jpeg', 'png', 'webp', 'heic')),
    file_bytes  integer,
    file_at     timestamptz,
    added_at    timestamptz NOT NULL,
    CHECK ((venue_id IS NULL) <> (client_id IS NULL))
  );
  CREATE INDEX IF NOT EXISTS attachments_venue ON attachments (venue_id);
  CREATE INDEX IF NOT EXISTS attachments_client ON attachments (client_id);
  `,
  // Photos of jobs (ADR 0182): two files each, the photo and its small copy, kept as documents' are, on the same list of files
  // to delete. Never replaced, only taken down, so the address of each stays the same for as long as it's there.
  `
  CREATE TABLE IF NOT EXISTS job_photos (
    id          text PRIMARY KEY,
    project_id  text NOT NULL REFERENCES projects(id),
    caption     text NOT NULL DEFAULT '',
    tags        text[] NOT NULL DEFAULT '{}',
    file_key    text NOT NULL UNIQUE,
    thumb_key   text NOT NULL UNIQUE,
    width       integer NOT NULL,
    height      integer NOT NULL,
    bytes       integer NOT NULL,
    added_by    text REFERENCES people(id),
    added_at    timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS job_photos_project ON job_photos (project_id);
  `,
  // Documents on a job, and documents for the crew (ADR 0196): a third owner, still exactly one of the three, and whether
  // crew see it. A venue's already there were open to every role, so they stay so; a client's never are.
  `
  ALTER TABLE attachments ADD COLUMN IF NOT EXISTS project_id text REFERENCES projects(id);
  ALTER TABLE attachments ADD COLUMN IF NOT EXISTS crew boolean NOT NULL DEFAULT false;
  UPDATE attachments SET crew = true WHERE venue_id IS NOT NULL;
  ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_check;
  ALTER TABLE attachments ADD CONSTRAINT attachments_one_owner CHECK (num_nonnulls(venue_id, client_id, project_id) = 1);
  ALTER TABLE attachments ADD CONSTRAINT attachments_client_office CHECK (client_id IS NULL OR NOT crew);
  CREATE INDEX IF NOT EXISTS attachments_project ON attachments (project_id);
  `,
  // A photo of damage or loss on a job (ADR 0252, step 2): kept with the fault it shows, for the damage statement, and out
  // of the job's Photos. No reference to faults, whose module may come later; the route checks it's that job's fault.
  `
  ALTER TABLE job_photos ADD COLUMN IF NOT EXISTS fault_id text;
  CREATE INDEX IF NOT EXISTS job_photos_fault ON job_photos (fault_id) WHERE fault_id IS NOT NULL;
  `,
  // A venue's 3D plan (ADR 0311): the one kind of document whose file is a venue file.
  `
  ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_file_type_check;
  ALTER TABLE attachments ADD CONSTRAINT attachments_file_type_check CHECK (file_type IN ('pdf', 'jpeg', 'png', 'webp', 'heic', 'venue'));
  ALTER TABLE attachments ADD CONSTRAINT attachments_plan_3d CHECK (file_type IS NULL OR (kind = 'plan-3d') = (file_type = 'venue'));
  `,
  // Private links to the venue feed (ADR 0314): one for each place it's used. Only a hash of each one's code is kept.
  `
  CREATE TABLE IF NOT EXISTS venue_feed_links (
    id         text PRIMARY KEY,
    name       text NOT NULL,
    code_hash  text NOT NULL UNIQUE,
    made_at    timestamptz NOT NULL DEFAULT now(),
    last_used  timestamptz
  );
  `,
  // A link that may also save corrections to a plan's settings (ADR 0323). Those made before only read, as they were made to.
  `
  ALTER TABLE venue_feed_links ADD COLUMN IF NOT EXISTS may_save boolean NOT NULL DEFAULT false;
  `,
  // Marks on a venue's 3D plan (ADR 0325): rigging points, power, doors and the way in. Places are in the drawing's own
  // units; heights, widths and loads are metres and kilos.
  `
  CREATE TABLE IF NOT EXISTS venue_marks (
    id        text PRIMARY KEY,
    plan_id   text NOT NULL REFERENCES attachments(id),
    kind      text NOT NULL CHECK (kind IN ('rigging', 'power', 'door', 'route')),
    name      text NOT NULL,
    points    jsonb NOT NULL,
    height_m  double precision,
    load_kg   integer CHECK (load_kg > 0),
    source    text NOT NULL DEFAULT '',
    supply    text NOT NULL DEFAULT '',
    width_m   double precision,
    high_m    double precision,
    note      text NOT NULL DEFAULT '',
    drawing   text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS venue_marks_plan ON venue_marks (plan_id);
  `,
  // A 3D plan as it was before a new file or a correction took its place (ADR 0334), so either can be undone.
  `
  CREATE TABLE IF NOT EXISTS venue_plan_versions (
    id          text PRIMARY KEY,
    plan_id     text NOT NULL REFERENCES attachments(id),
    file_key    text NOT NULL UNIQUE,
    file_bytes  integer NOT NULL,
    file_at     timestamptz NOT NULL,
    left_at     timestamptz NOT NULL DEFAULT now(),
    why         text NOT NULL CHECK (why IN ('new-file', 'corrected', 'put-back'))
  );
  CREATE INDEX IF NOT EXISTS venue_plan_versions_plan ON venue_plan_versions (plan_id, left_at DESC);
  `,
  // A job laid out in its venue (ADR 0335): which rooms it's in, and what goes where. Places are in the drawing's own units;
  // the rest is metres and kilos. A rigging point it hangs from may since have been taken off the plan.
  `
  CREATE TABLE IF NOT EXISTS venue_layout_items (
    id          text PRIMARY KEY,
    project_id  text NOT NULL REFERENCES projects(id),
    plan_id     text NOT NULL REFERENCES attachments(id),
    kind        text NOT NULL CHECK (kind IN ('screen', 'deck', 'truss', 'speaker', 'projector', 'control', 'seats', 'other')),
    name        text NOT NULL,
    at          jsonb NOT NULL,
    up_m        double precision NOT NULL,
    turn        double precision NOT NULL,
    width_m     double precision NOT NULL,
    height_m    double precision NOT NULL,
    depth_m     double precision NOT NULL,
    hung        boolean NOT NULL,
    weight_kg   integer CHECK (weight_kg > 0),
    hangs_from  text[] NOT NULL DEFAULT '{}',
    cols        integer,
    rows        integer,
    line_id     text,
    note        text NOT NULL DEFAULT '',
    drawing     text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS venue_layout_items_project ON venue_layout_items (project_id);
  CREATE INDEX IF NOT EXISTS venue_layout_items_plan ON venue_layout_items (plan_id);
  CREATE TABLE IF NOT EXISTS job_rooms (
    id          text PRIMARY KEY,
    project_id  text NOT NULL REFERENCES projects(id),
    plan_id     text NOT NULL REFERENCES attachments(id)
  );
  CREATE INDEX IF NOT EXISTS job_rooms_project ON job_rooms (project_id);
  CREATE INDEX IF NOT EXISTS job_rooms_plan ON job_rooms (plan_id);
  `,
  // A link that may also read a venue's marks and what jobs lay out in it (ADR 0335). Those made before were given to read plans and nothing else.
  `
  ALTER TABLE venue_feed_links ADD COLUMN IF NOT EXISTS may_read_jobs boolean NOT NULL DEFAULT false;
  `,
  // What a venue looks like, on its 3D plan (ADR 0337): 360 photos and scans, each with a file and its place in the drawing's own units.
  `
  CREATE TABLE IF NOT EXISTS venue_sights (
    id          text PRIMARY KEY,
    plan_id     text NOT NULL REFERENCES attachments(id),
    kind        text NOT NULL CHECK (kind IN ('photo', 'scan')),
    name        text NOT NULL,
    at          jsonb NOT NULL,
    up_m        double precision NOT NULL,
    turn        double precision NOT NULL,
    size        double precision NOT NULL CHECK (size > 0),
    note        text NOT NULL DEFAULT '',
    drawing     text NOT NULL,
    file_key    text NOT NULL UNIQUE,
    file_bytes  integer NOT NULL,
    file_at     timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS venue_sights_plan ON venue_sights (plan_id);
  `,
  // A job's rigging plot can be d&b's own ArrayCalc file (ADR 0342), kept as it came.
  `
  ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_file_type_check;
  ALTER TABLE attachments ADD CONSTRAINT attachments_file_type_check CHECK (file_type IN ('pdf', 'jpeg', 'png', 'webp', 'heic', 'venue', 'dbev', 'dbpr'));
  `,
  // A speaker in a job's layout can be a line array (ADR 0343): its boxes and the angles between them, as the app gives them. Null for anything else.
  `
  ALTER TABLE venue_layout_items ADD COLUMN IF NOT EXISTS pa_array jsonb;
  `,
  // A block of seats can rise towards the back (ADR 0347): how much higher its back row is than its front one, in metres. Nothing for a flat floor.
  `
  ALTER TABLE venue_layout_items ADD COLUMN IF NOT EXISTS rise_m double precision NOT NULL DEFAULT 0;
  `,
  // An LED screen placed from a quote keeps what its panels weigh alone (ADR 0368), so its weight is never read as less than that, nor that as all that hangs. Null for anything else.
  `
  ALTER TABLE venue_layout_items ADD COLUMN IF NOT EXISTS panels_kg integer;
  `,
  // Receipts and the freelancer's invoice, with a booking's timesheet (ADR 0390): each a file, and an invoice its number and what it comes to before VAT.
  `
  CREATE TABLE IF NOT EXISTS timesheet_papers (
    id            text PRIMARY KEY,
    timesheet_id  text NOT NULL REFERENCES timesheets(id) ON DELETE CASCADE,
    kind          text NOT NULL CHECK (kind IN ('receipt', 'invoice')),
    file_key      text NOT NULL UNIQUE,
    file_type     text NOT NULL CHECK (file_type IN ('pdf', 'jpeg', 'png', 'webp', 'heic')),
    file_bytes    integer NOT NULL,
    added_at      timestamptz NOT NULL DEFAULT now(),
    sent_via      text NOT NULL CHECK (sent_via IN ('link', 'app')),
    number        text NOT NULL DEFAULT '',
    cents         integer CHECK (cents > 0)
  );
  CREATE INDEX IF NOT EXISTS timesheet_papers_timesheet ON timesheet_papers (timesheet_id);
  CREATE UNIQUE INDEX IF NOT EXISTS timesheet_papers_one_invoice ON timesheet_papers (timesheet_id) WHERE kind = 'invoice';
  `,
]

export const DOCUMENTS: Module = { versionTable: 'documents_schema_version', migrations: MIGRATIONS }
