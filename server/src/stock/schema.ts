import type { Db } from '../db.ts'
import type { Module } from '../migrations.ts'

/**
 * The warehouse catalogue (ADR 0013): products (models), numbered items
 * (assets) and the labels on them (identifiers), places, and counted stock;
 * the kit on jobs (ADR 0014), which refers to jobs and their phases; and
 * the numbers set aside for printing labels (ADR 0015); kit scanned out
 * to jobs and back in (ADR 0017); faults and missing kit (ADR 0018); and
 * inspections (ADR 0020); what was added by mistake (audit finding 19);
 * what the stock list brings in that items didn't hold before (ADR 0026);
 * counts of places and cases (ADR 0030); and kit read from jobs' notes
 * (ADR 0043); racks and their layouts (ADR 0074); dry hire stock (ADR 0075);
 * and certificates on items (ADR 0094); and function tests (ADR 0243, 0244).
 * Versioned on its own (stock_schema_version), like the other modules.
 *
 * Items and their labels are never deleted, so a number is never used
 * twice and every item keeps its history. A case refers to the case it's
 * in; that check waits until the end of each change, so a backup can put
 * items back in any order.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS places (
    id     text PRIMARY KEY,
    name   text NOT NULL,
    notes  text NOT NULL DEFAULT ''
  );
  CREATE UNIQUE INDEX IF NOT EXISTS places_name ON places (lower(name));
  CREATE TABLE IF NOT EXISTS models (
    id           text PRIMARY KEY,
    name         text NOT NULL,
    department   text NOT NULL CHECK (department IN ('audio', 'lighting', 'video', 'staging', 'rigging', 'power', 'other')),
    category     text NOT NULL DEFAULT '',
    tracking     text NOT NULL CHECK (tracking IN ('serialised', 'bulk')),
    is_case      boolean NOT NULL DEFAULT false,
    value_cents  integer CHECK (value_cents >= 0),
    notes        text NOT NULL DEFAULT '',
    CHECK (tracking = 'serialised' OR NOT is_case)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS models_name ON models (lower(name));
  CREATE TABLE IF NOT EXISTS assets (
    id              text PRIMARY KEY,
    model_id        text NOT NULL REFERENCES models(id),
    serial          text NOT NULL DEFAULT '',
    place_id        text REFERENCES places(id),
    case_id         text REFERENCES assets(id) DEFERRABLE INITIALLY DEFERRED,
    status          text NOT NULL CHECK (status IN ('active', 'retired')),
    retired_reason  text CHECK (retired_reason IN ('sold', 'scrapped', 'lost', 'stolen')),
    retired_note    text,
    notes           text NOT NULL DEFAULT '',
    CHECK (place_id IS NULL OR case_id IS NULL),
    CHECK (case_id <> id),
    CHECK (status = 'active' OR (place_id IS NULL AND case_id IS NULL))
  );
  CREATE INDEX IF NOT EXISTS assets_model ON assets (model_id);
  CREATE INDEX IF NOT EXISTS assets_place ON assets (place_id);
  CREATE INDEX IF NOT EXISTS assets_case ON assets (case_id);
  CREATE TABLE IF NOT EXISTS identifiers (
    id          text PRIMARY KEY,
    asset_id    text NOT NULL REFERENCES assets(id),
    kind        text NOT NULL CHECK (kind IN ('sh')),
    value       text NOT NULL,
    added_at    timestamptz NOT NULL DEFAULT now(),
    retired_at  timestamptz,
    UNIQUE (kind, value)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS identifiers_current ON identifiers (asset_id, kind) WHERE retired_at IS NULL;
  CREATE TABLE IF NOT EXISTS stock (
    id        text PRIMARY KEY,
    model_id  text NOT NULL REFERENCES models(id),
    place_id  text REFERENCES places(id),
    case_id   text REFERENCES assets(id),
    qty       integer NOT NULL CHECK (qty > 0),
    CHECK ((place_id IS NULL) <> (case_id IS NULL))
  );
  CREATE INDEX IF NOT EXISTS stock_model ON stock (model_id);
  CREATE INDEX IF NOT EXISTS stock_place ON stock (place_id);
  CREATE INDEX IF NOT EXISTS stock_case ON stock (case_id);
  `,
  // Kit on jobs (ADR 0014): how many of a product a job needs, for the whole
  // job (no phase) or one phase, and how many of those are subhired.
  `
  CREATE TABLE IF NOT EXISTS kit_lines (
    id           text PRIMARY KEY,
    project_id   text NOT NULL REFERENCES projects(id),
    phase_id     text REFERENCES phases(id),
    model_id     text NOT NULL REFERENCES models(id),
    qty          integer NOT NULL CHECK (qty > 0),
    subhire_qty  integer NOT NULL DEFAULT 0 CHECK (subhire_qty >= 0 AND subhire_qty <= qty),
    supplier     text NOT NULL DEFAULT '',
    notes        text NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS kit_lines_project ON kit_lines (project_id);
  CREATE INDEX IF NOT EXISTS kit_lines_phase ON kit_lines (phase_id);
  CREATE INDEX IF NOT EXISTS kit_lines_model ON kit_lines (model_id);
  `,
  // Labels (ADR 0015): numbers set aside a run at a time for printing, so the
  // next free number is never one on a label that isn't stuck on yet. Kept
  // for good: a run's labels may be printed already.
  `
  CREATE TABLE IF NOT EXISTS label_runs (
    id            text PRIMARY KEY,
    first_number  integer NOT NULL CHECK (first_number >= 1),
    count         integer NOT NULL CHECK (count >= 1 AND count <= 10000),
    name          text NOT NULL DEFAULT '',
    notes         text NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    CHECK (first_number + count - 1 <= 999999)
  );
  `,
  // Kit out and back (ADR 0017): every scan out to a job and back in, of an
  // item (a case takes what's in it along) or of counted kit. Kept for good,
  // and never refused for not matching the plan: the scan already happened.
  `
  CREATE TABLE IF NOT EXISTS movements (
    id           text PRIMARY KEY,
    project_id   text NOT NULL REFERENCES projects(id),
    direction    text NOT NULL CHECK (direction IN ('out', 'in')),
    asset_id     text REFERENCES assets(id),
    model_id     text NOT NULL REFERENCES models(id),
    qty          integer NOT NULL CHECK (qty > 0),
    at           timestamptz NOT NULL,
    recorded_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (asset_id IS NULL OR qty = 1)
  );
  CREATE INDEX IF NOT EXISTS movements_project ON movements (project_id);
  CREATE INDEX IF NOT EXISTS movements_asset ON movements (asset_id);
  CREATE INDEX IF NOT EXISTS movements_model ON movements (model_id);
  `,
  // Faults and missing kit (ADR 0018): a numbered item, or some counted
  // kit, reported damaged or missing, and how it ended. Kept for good, as
  // an item's history.
  `
  CREATE TABLE IF NOT EXISTS faults (
    id           text PRIMARY KEY,
    kind         text NOT NULL CHECK (kind IN ('damaged', 'missing')),
    asset_id     text REFERENCES assets(id),
    model_id     text NOT NULL REFERENCES models(id),
    qty          integer NOT NULL CHECK (qty > 0),
    project_id   text REFERENCES projects(id),
    usable       boolean NOT NULL DEFAULT false,
    note         text NOT NULL DEFAULT '',
    repair       text NOT NULL DEFAULT '',
    at           timestamptz NOT NULL,
    outcome      text CHECK (outcome IN ('fixed', 'not-faulty', 'found', 'written-off')),
    closed_at    timestamptz,
    recorded_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (asset_id IS NULL OR qty = 1),
    CHECK (kind = 'damaged' OR NOT usable),
    CHECK ((outcome IS NULL) = (closed_at IS NULL))
  );
  CREATE INDEX IF NOT EXISTS faults_asset ON faults (asset_id);
  CREATE INDEX IF NOT EXISTS faults_model ON faults (model_id);
  CREATE INDEX IF NOT EXISTS faults_project ON faults (project_id);
  `,
  // Inspections (ADR 0020): how often a product's items need an electrical
  // test and a thorough examination, and each one done. Kept for good, as
  // the register the law asks for.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS pat_months integer CHECK (pat_months BETWEEN 1 AND 60);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS lifting_months integer CHECK (lifting_months BETWEEN 1 AND 60);
  CREATE TABLE IF NOT EXISTS inspections (
    id           text PRIMARY KEY,
    asset_id     text NOT NULL REFERENCES assets(id),
    kind         text NOT NULL CHECK (kind IN ('pat', 'lifting')),
    passed       boolean NOT NULL,
    at           timestamptz NOT NULL,
    by           text NOT NULL DEFAULT '',
    note         text NOT NULL DEFAULT '',
    recorded_at  timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS inspections_asset ON inspections (asset_id);
  `,
  // Added by mistake (audit finding 19): a product marked so is kept for the
  // history and hidden everywhere else, leaving its name free for the product
  // meant, and an item can be retired as one. A run of labels set aside by
  // mistake is cancelled, not deleted, so its numbers are never given out again.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS mistake boolean NOT NULL DEFAULT false;
  DROP INDEX IF EXISTS models_name;
  CREATE UNIQUE INDEX IF NOT EXISTS models_name ON models (lower(name)) WHERE NOT mistake;
  ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_retired_reason_check;
  ALTER TABLE assets ADD CONSTRAINT assets_retired_reason_check CHECK (retired_reason IN ('sold', 'scrapped', 'lost', 'stolen', 'mistake'));
  ALTER TABLE label_runs ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
  `,
  // The stock list (ADR 0026): a tag an item had before Session Hire's
  // labels, kept so scanning it still finds the item, one item to a tag;
  // and when the list said its next PAT is due, until a test is recorded.
  // And an item's labels found by the item: reading an item looks up the
  // labels it had before, which without this read every label there is,
  // for every item, as a list of thousands goes in.
  `
  ALTER TABLE assets ADD COLUMN IF NOT EXISTS old_number text NOT NULL DEFAULT '';
  ALTER TABLE assets ADD COLUMN IF NOT EXISTS pat_due date;
  CREATE UNIQUE INDEX IF NOT EXISTS assets_old_number ON assets (lower(old_number)) WHERE old_number <> '';
  CREATE INDEX IF NOT EXISTS identifiers_asset ON identifiers (asset_id);
  `,
  // Counts (ADR 0030): a place or a case counted, kept as what the phone
  // said of each item and product, like a scan. The place has no foreign
  // key, so a place removed since keeps its counts; who counted points at
  // a person, kept when they're erased (ADR 0027), reading as their name now reads.
  `
  CREATE TABLE IF NOT EXISTS counts (
    id           text PRIMARY KEY,
    place_id     text,
    case_id      text REFERENCES assets(id),
    started_at   timestamptz NOT NULL,
    finished_at  timestamptz NOT NULL,
    counted_by   text REFERENCES people(id),
    items        jsonb NOT NULL DEFAULT '[]',
    unknown      jsonb NOT NULL DEFAULT '[]',
    products     jsonb NOT NULL DEFAULT '[]',
    summary      jsonb NOT NULL,
    recorded_at  timestamptz NOT NULL DEFAULT now(),
    CHECK ((place_id IS NULL) <> (case_id IS NULL))
  );
  CREATE INDEX IF NOT EXISTS counts_place ON counts (place_id);
  CREATE INDEX IF NOT EXISTS counts_case ON counts (case_id);
  `,
  // Kit read from jobs' notes (ADR 0043): names the notes use, remembered
  // against the product they mean or as not kit (null), by an id made from
  // the name itself; no foreign key, so a product taken out of the stock
  // list since only leaves its names unremembered. And each job's notes as
  // they were when turned into kit, so the list of jobs to work through
  // leaves it out until they change.
  `
  CREATE TABLE IF NOT EXISTS kit_names (
    id        text PRIMARY KEY,
    text      text NOT NULL,
    model_id  text
  );
  CREATE TABLE IF NOT EXISTS kit_notes_read (
    project_id  text PRIMARY KEY REFERENCES projects(id),
    sum         text NOT NULL,
    read_at     timestamptz NOT NULL DEFAULT now()
  );
  `,
  // Other names a product goes by (ADR 0070), for the product picker and
  // Kit from the notes to find it by.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS aliases jsonb NOT NULL DEFAULT '[]';
  `,
  // Its id in the list it was brought in from, such as Current RMS's (audit,
  // 20 October 2026, finding 7), so a second bring-in matches it by that
  // before its name.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS list_id text NOT NULL DEFAULT '';
  `,
  // Racks (ADR 0074): a product that is a rack built up with kit, its own
  // stock code, and sizes for anything that goes in a rack; and each rack's
  // layout, a slot for each thing in it. A slot points at products, so a
  // product in a layout can't be removed.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS is_rack boolean NOT NULL DEFAULT false;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS code text NOT NULL DEFAULT '';
  ALTER TABLE models ADD COLUMN IF NOT EXISTS units integer CHECK (units BETWEEN 1 AND 60);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS depth_mm integer CHECK (depth_mm BETWEEN 1 AND 3000);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS weight_kg numeric(5, 1) CHECK (weight_kg >= 0);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS power_w integer CHECK (power_w >= 0);
  ALTER TABLE models ADD CONSTRAINT models_rack_is_case CHECK (is_case OR NOT is_rack);
  CREATE UNIQUE INDEX IF NOT EXISTS models_code ON models (lower(code)) WHERE code <> '' AND NOT mistake;
  CREATE TABLE IF NOT EXISTS rack_slots (
    id        text PRIMARY KEY,
    rack_id   text NOT NULL REFERENCES models(id),
    model_id  text NOT NULL REFERENCES models(id),
    top       integer CHECK (top BETWEEN 1 AND 60),
    side      text NOT NULL CHECK (side IN ('front', 'rear')),
    qty       integer NOT NULL CHECK (qty BETWEEN 1 AND 999),
    notes     text NOT NULL DEFAULT '',
    CHECK (rack_id <> model_id),
    CHECK (top IS NULL OR qty = 1)
  );
  CREATE INDEX IF NOT EXISTS rack_slots_rack ON rack_slots (rack_id);
  CREATE INDEX IF NOT EXISTS rack_slots_model ON rack_slots (model_id);
  `,
  // Dry hire stock (ADR 0075): a product that isn't ours, hired in from a
  // supplier at a price a day whenever it's needed. A rack is ours.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS dry_hire boolean NOT NULL DEFAULT false;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS supplier text NOT NULL DEFAULT '';
  ALTER TABLE models ADD COLUMN IF NOT EXISTS hire_day_cents integer CHECK (hire_day_cents >= 0);
  ALTER TABLE models ADD CONSTRAINT models_rack_is_ours CHECK (NOT (is_rack AND dry_hire));
  `,
  // Rack-mount kit and rack cases (ADR 0076): whether a product goes on a
  // rack's rails and how wide it is; a rack case's outside size, castors and
  // power. Kit given a height before, or already on a layout's rails, was
  // rack-mount.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS rack_mount boolean NOT NULL DEFAULT false;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS rack_width text NOT NULL DEFAULT 'full' CHECK (rack_width IN ('full', 'half', 'third'));
  ALTER TABLE models ADD COLUMN IF NOT EXISTS case_width_mm integer CHECK (case_width_mm BETWEEN 1 AND 3000);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS case_height_mm integer CHECK (case_height_mm BETWEEN 1 AND 3000);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS case_depth_mm integer CHECK (case_depth_mm BETWEEN 1 AND 3000);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS castors boolean NOT NULL DEFAULT false;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS power_limit_a integer CHECK (power_limit_a BETWEEN 1 AND 125);
  UPDATE models SET rack_mount = true
   WHERE NOT is_rack AND (units IS NOT NULL OR id IN (SELECT model_id FROM rack_slots WHERE top IS NOT NULL));
  ALTER TABLE models ADD CONSTRAINT models_rack_not_mounted CHECK (NOT (is_rack AND rack_mount));
  `,
  // Racks built up further (ADR 0079): rack parts (blanks, vents, shelves,
  // drawers) as products, and in a layout, where narrower kit sits across
  // the rails, a label, a group and a tape colour, and loose kit in a shelf
  // or drawer.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS rack_part text CHECK (rack_part IN ('blank', 'vent', 'shelf', 'drawer'));
  ALTER TABLE models ADD CONSTRAINT models_part_mounted CHECK (rack_part IS NULL OR rack_mount);
  ALTER TABLE rack_slots ADD COLUMN IF NOT EXISTS across text NOT NULL DEFAULT 'left' CHECK (across IN ('left', 'middle', 'right'));
  ALTER TABLE rack_slots ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT '';
  ALTER TABLE rack_slots ADD COLUMN IF NOT EXISTS grp text NOT NULL DEFAULT '';
  ALTER TABLE rack_slots ADD COLUMN IF NOT EXISTS colour text CHECK (colour IN ('red', 'orange', 'yellow', 'green', 'blue', 'violet', 'white', 'grey', 'black'));
  ALTER TABLE rack_slots ADD COLUMN IF NOT EXISTS in_slot_id text REFERENCES rack_slots(id) ON DELETE SET NULL;
  `,
  // A product's photo (ADR 0083), kept in the storage as a person's is (ADR
  // 0065), on the same list of files to delete when it's replaced or removed.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS photo_key text UNIQUE;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS photo_type text CHECK (photo_type IN ('jpeg', 'png', 'webp'));
  ALTER TABLE models ADD COLUMN IF NOT EXISTS photo_bytes integer;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS photo_at timestamptz;
  `,
  // Certificates on items (ADR 0094): a test's certificate or another, a
  // file kept in the storage as a venue's documents are, or a link, or
  // both, covering one item or a whole round of them.
  `
  CREATE TABLE IF NOT EXISTS item_certificates (
    id          text PRIMARY KEY,
    kind        text NOT NULL CHECK (kind IN ('pat', 'lifting', 'other')),
    title       text NOT NULL,
    day         date NOT NULL,
    expires     date,
    link        text,
    file_key    text UNIQUE,
    file_type   text CHECK (file_type IN ('pdf', 'jpeg', 'png', 'webp', 'heic')),
    file_bytes  integer,
    file_at     timestamptz,
    added_at    timestamptz NOT NULL,
    CHECK (expires IS NULL OR kind = 'other')
  );
  CREATE TABLE IF NOT EXISTS item_certificate_items (
    certificate_id  text NOT NULL REFERENCES item_certificates(id) ON DELETE CASCADE,
    asset_id        text NOT NULL REFERENCES assets(id),
    place           integer NOT NULL,
    PRIMARY KEY (certificate_id, asset_id)
  );
  CREATE INDEX IF NOT EXISTS item_certificate_items_asset ON item_certificate_items (asset_id);
  `,
  // The next free label number (store.ts, nextNumber) read off an index of
  // the numbers as numbers, not every label in the company (audit, 20
  // October 2026, finding 104).
  `
  CREATE INDEX IF NOT EXISTS identifiers_sh_number ON identifiers ((substr(value, 4)::int)) WHERE kind = 'sh';
  `,
  // A cable's length (ADR 0106), printed big on its cable labels with the colour the company gives that length.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS length_m numeric(5, 1) CHECK (length_m > 0);
  `,
  // An Undo of a scan or a count (audit, 5 November 2026, finding 8): the movement it takes back, so neither counts as kit that
  // went out or came back. No foreign key: the two may come in either order from a phone that was offline.
  `
  ALTER TABLE movements ADD COLUMN IF NOT EXISTS undoes text;
  `,
  // Lasers, a department of their own (ADR 0137), so a job's lasers can be told from its lighting.
  `
  ALTER TABLE models DROP CONSTRAINT IF EXISTS models_department_check;
  ALTER TABLE models ADD CONSTRAINT models_department_check CHECK (department IN ('audio', 'lighting', 'video', 'lasers', 'staging', 'rigging', 'power', 'other'));
  `,
  // Counts under way (ADR 0177): who's counting where right now, so two people don't count one bay unknowing. Begun when a
  // count starts, ended when it's discarded; one finished has a count with the same id. Who points at a person, as counts do.
  `
  CREATE TABLE IF NOT EXISTS count_starts (
    id          text PRIMARY KEY,
    place_id    text,
    case_id     text,
    counted_by  text REFERENCES people(id),
    started_at  timestamptz NOT NULL,
    ended_at    timestamptz,
    CHECK ((place_id IS NULL) <> (case_id IS NULL))
  );
  `,
  // A product's own margin target (ADR 0188): what it should make a day it's charged, as a share of what one cost to buy.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS margin_pct numeric(4,1) CHECK (margin_pct BETWEEN 0.1 AND 100);
  `,
  // The label printer over the internet (ADR 0191): the one row, "zt411". Whether it may connect; a hash of the password
  // in its setup file (never the password); the app's address when that file was made; and, once it has connected, its
  // serial number, so no other printer gets in with the same file, its name and when it was last heard from.
  `
  CREATE TABLE IF NOT EXISTS label_printers (
    id             text PRIMARY KEY,
    used           boolean NOT NULL DEFAULT false,
    secret_hash    text,
    paired_at      timestamptz,
    paired_origin  text,
    serial         text,
    name           text,
    last_seen      timestamptz
  );
  `,
  // Codes that say what something is (ADR 0195), "AUD-0123-004": each product's number, given in turn, department by
  // department and by name for the products there already; the letters its codes start with, fixed
  // once it has a label; and the highest item number given out or set aside for printing, so none is given twice. An
  // item's code is one more label, beside SH- numbers, still one current label to an item. A product's labels set aside
  // for printing say whose they are.
  `
  ALTER TABLE identifiers DROP CONSTRAINT IF EXISTS identifiers_kind_check;
  ALTER TABLE identifiers ADD CONSTRAINT identifiers_kind_check CHECK (kind IN ('sh', 'code'));
  CREATE UNIQUE INDEX IF NOT EXISTS identifiers_one_current ON identifiers (asset_id) WHERE retired_at IS NULL;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS code_number integer UNIQUE CHECK (code_number BETWEEN 1 AND 9999);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS code_letters text NOT NULL DEFAULT '';
  ALTER TABLE models ADD COLUMN IF NOT EXISTS code_last integer NOT NULL DEFAULT 0 CHECK (code_last BETWEEN 0 AND 999);
  UPDATE models m SET
    code_number = n.n,
    code_letters = CASE m.department WHEN 'audio' THEN 'AUD' WHEN 'lighting' THEN 'LGT' WHEN 'video' THEN 'VID' WHEN 'lasers' THEN 'LAS'
                   WHEN 'staging' THEN 'STG' WHEN 'rigging' THEN 'RIG' WHEN 'power' THEN 'PWR' ELSE 'GEN' END
  FROM (SELECT id, row_number() OVER (
          ORDER BY array_position(ARRAY['audio', 'lighting', 'video', 'lasers', 'staging', 'rigging', 'power', 'other'], department), lower(name), id
        ) AS n FROM models) n
  WHERE m.id = n.id AND m.code_number IS NULL;
  ALTER TABLE label_runs ADD COLUMN IF NOT EXISTS model_id text REFERENCES models(id);
  ALTER TABLE label_runs ADD COLUMN IF NOT EXISTS prefix text NOT NULL DEFAULT '';
  ALTER TABLE label_runs ADD CONSTRAINT label_runs_product CHECK ((model_id IS NULL) = (prefix = '') AND (model_id IS NULL OR first_number + count - 1 <= 999));
  `,
  // Codes without the department's letters (Colly, 24 November 2026): "0123-004", the product's number and the item's.
  // Any code given out or set aside with letters in the hours they were in loses them, and devices hear of every product's
  // number, which the step before gave without telling them, and of every item and run whose code changed. The letters'
  // column stays, unread.
  `
  SELECT pg_advisory_xact_lock(7331);
  UPDATE identifiers SET value = substr(value, 5) WHERE kind = 'code' AND value ~ '^[A-Z]{3}-[0-9]{4}-[0-9]{3}$';
  UPDATE label_runs SET prefix = substr(prefix, 5) WHERE prefix ~ '^[A-Z]{3}-[0-9]{4}$';
  WITH latest AS (
    SELECT DISTINCT ON (ch.entity, ch.entity_id) ch.entity, ch.entity_id, ch.op, ch.data
      FROM changes ch WHERE ch.entity IN ('model', 'asset', 'labelRun')
     ORDER BY ch.entity, ch.entity_id, ch.seq DESC
  ),
  models_now AS (
    SELECT 'model' AS entity, l.entity_id, (l.data - 'codeLetters') || jsonb_build_object('codeNumber', m.code_number) AS data
      FROM latest l JOIN models m ON m.id = l.entity_id
     WHERE l.entity = 'model' AND l.op = 'put' AND l.data IS NOT NULL
  ),
  assets_now AS (
    SELECT 'asset' AS entity, l.entity_id, l.data || jsonb_build_object(
             'number', regexp_replace(l.data->>'number', '^[A-Z]{3}-(?=[0-9]{4}-[0-9]{3}$)', ''),
             'formerNumbers', coalesce((SELECT jsonb_agg(regexp_replace(f.n, '^[A-Z]{3}-(?=[0-9]{4}-[0-9]{3}$)', '') ORDER BY f.i)
                                          FROM jsonb_array_elements_text(l.data->'formerNumbers') WITH ORDINALITY f(n, i)), '[]'::jsonb)) AS data
      FROM latest l
     WHERE l.entity = 'asset' AND l.op = 'put' AND l.data IS NOT NULL AND (
           l.data->>'number' ~ '^[A-Z]{3}-[0-9]{4}-[0-9]{3}$'
        OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(l.data->'formerNumbers') f(n) WHERE f.n ~ '^[A-Z]{3}-[0-9]{4}-[0-9]{3}$'))
  ),
  runs_now AS (
    SELECT 'labelRun' AS entity, l.entity_id, l.data || jsonb_build_object('prefix', substr(l.data->>'prefix', 5)) AS data
      FROM latest l
     WHERE l.entity = 'labelRun' AND l.op = 'put' AND l.data IS NOT NULL AND l.data->>'prefix' ~ '^[A-Z]{3}-[0-9]{4}$'
  )
  INSERT INTO changes (entity, entity_id, op, data)
  SELECT entity, entity_id, 'put', data FROM (SELECT * FROM models_now UNION ALL SELECT * FROM assets_now UNION ALL SELECT * FROM runs_now) x
   ORDER BY entity, entity_id;
  `,
  // A name and a length together make a product (ADR 0202): "XLR" 5 m long and "XLR" 10 m long are two. The app
  // checks the name without its length too ("XLR 10m" is "XLR" 10 m long); the database keeps the plain pair apart.
  `
  DROP INDEX IF EXISTS models_name;
  CREATE UNIQUE INDEX IF NOT EXISTS models_name ON models (lower(name), coalesce(length_m, 0)) WHERE NOT mistake;
  `,
  // Products added on Stock › Add products (ADR 0203) by someone who doesn't run the stock, waiting for someone who does to look them over.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS to_check boolean NOT NULL DEFAULT false;
  `,
  // An LED panel's size and pixels (ADR 0207), which the screen builder on a quote works a screen out from: one record,
  // read and written whole, so it's kept as it is given. Null for everything that isn't a panel.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS panel jsonb;
  `,
  // Products the office adds, for the warehouse to finish (ADR 0224): weight, power, a photo, labels or a count. finish_by is the
  // email of who added it, empty while sign-in is off.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS to_finish boolean NOT NULL DEFAULT false;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS finish_by text NOT NULL DEFAULT '';
  `,
  // A product's other photos (ADR 0233): the cover stays on models, the rest here, kept in the storage as the cover is.
  `
  CREATE TABLE IF NOT EXISTS model_photos (
    id text PRIMARY KEY,
    model_id text NOT NULL REFERENCES models(id) ON DELETE CASCADE,
    photo_key text NOT NULL UNIQUE,
    photo_type text NOT NULL CHECK (photo_type IN ('jpeg', 'png', 'webp')),
    photo_bytes integer NOT NULL,
    photo_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS model_photos_model ON model_photos (model_id, photo_at);
  `,
  // Products combined (ADR 0231): one made part of another keeps its row, out of every list as one added by mistake is,
  // saying which it is now, so the history still reads it, everything that pointed at it is the kept one's, and a code
  // printed with its number still opens the kept one. And the products someone said aren't the same as it, so they
  // aren't offered for combining with it again.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS merged_into text REFERENCES models(id);
  ALTER TABLE models ADD CONSTRAINT models_merged_out CHECK (merged_into IS NULL OR (mistake AND merged_into <> id));
  ALTER TABLE models ADD COLUMN IF NOT EXISTS not_same jsonb NOT NULL DEFAULT '[]';
  CREATE INDEX IF NOT EXISTS models_merged_into ON models (merged_into) WHERE merged_into IS NOT NULL;
  `,
  // The function test (ADR 0243): our own check that an item works as it should, as often as its product says, kept with the
  // electrical tests and thorough examinations.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS function_months integer CHECK (function_months BETWEEN 1 AND 60);
  ALTER TABLE inspections DROP CONSTRAINT IF EXISTS inspections_kind_check;
  ALTER TABLE inspections ADD CONSTRAINT inspections_kind_check CHECK (kind IN ('pat', 'lifting', 'function'));
  `,
  // A function test after every job (ADR 0244): its items wait for one each time they come back, before they can go out again;
  // only from when it was set, so kit back before then isn't stopped.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS function_after_job boolean NOT NULL DEFAULT false;
  ALTER TABLE models ADD COLUMN IF NOT EXISTS function_after_job_from timestamptz;
  `,
  // A product's accessories (ADR 0245): what goes out with each one, how many, and whether each always comes or is offered,
  // included or charged. One list, read and written whole from the product's page, so it's kept as it is given.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS accessories jsonb NOT NULL DEFAULT '[]';
  `,
  // A product's own colour (ADR 0247): black drape and white drape are two products, as a 5 m and a 10 m XLR are, so a name,
  // a length and a colour together make one. The app also checks the name without its colour ("Pipe & Drape Black" is
  // "Pipe & Drape" in black); the database keeps the plain three apart.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS colour text CHECK (colour IS NULL OR length(colour) BETWEEN 1 AND 30);
  DROP INDEX IF EXISTS models_name;
  CREATE UNIQUE INDEX IF NOT EXISTS models_name ON models (lower(name), coalesce(length_m, 0), lower(coalesce(colour, ''))) WHERE NOT mistake;
  `,
  // Help on site (ADR 0248): a link to a product's manual and its set-up notes, shown on the page a scan of its label opens.
  `
  ALTER TABLE models ADD COLUMN IF NOT EXISTS manual_link text NOT NULL DEFAULT '' CHECK (length(manual_link) <= 2000);
  ALTER TABLE models ADD COLUMN IF NOT EXISTS setup_notes text NOT NULL DEFAULT '' CHECK (length(setup_notes) <= 4000);
  `,
  // How far a run of labels has been printed (ADR 0279): so the next print starts after the last, and nobody prints a
  // number twice without being asked. Runs from before it read as not printed.
  `
  ALTER TABLE label_runs ADD COLUMN IF NOT EXISTS printed_to integer NOT NULL DEFAULT 0 CHECK (printed_to >= 0);
  `,
  // How labels come out of the label printer (the labelling review, step 6): torn off or peeled one at a time, how dark
  // and how fast, as Admin chose; and whether that has still to reach the printer.
  `
  ALTER TABLE label_printers ADD COLUMN IF NOT EXISTS print_mode text CHECK (print_mode IN ('tear', 'peel'));
  ALTER TABLE label_printers ADD COLUMN IF NOT EXISTS darkness numeric(3,1) CHECK (darkness BETWEEN 0 AND 30);
  ALTER TABLE label_printers ADD COLUMN IF NOT EXISTS speed smallint CHECK (speed BETWEEN 2 AND 4);
  ALTER TABLE label_printers ADD COLUMN IF NOT EXISTS output_pending boolean NOT NULL DEFAULT false;
  `,
  // What the check back said of kit never scanned or counted out (ADR 0296): it went with the job all the same, or it
  // stayed in the warehouse. Nothing for a scan or a count made as it happened.
  `
  ALTER TABLE movements ADD COLUMN IF NOT EXISTS said text CHECK (said IN ('went', 'stayed'));
  `,
  // What a kit line came with (ADR 0310), for the list to show it under: the line of the product it's an accessory of, by its
  // id and with no check, as a line whose product was taken off is on its own again; or the name of its package.
  `
  ALTER TABLE kit_lines ADD COLUMN IF NOT EXISTS under_id text;
  ALTER TABLE kit_lines ADD COLUMN IF NOT EXISTS package_name text NOT NULL DEFAULT '';
  `,
]

export const STOCK: Module = { versionTable: 'stock_schema_version', migrations: MIGRATIONS }
