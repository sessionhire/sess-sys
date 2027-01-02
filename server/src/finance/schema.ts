import type { Module } from '../migrations.ts'

/**
 * Light finance (ADR 0042): the price list, quotes and the records of what
 * happened to them, and when freelancers were paid. Versioned on their own
 * (finance_schema_version), so they never fight the other modules'
 * migrations, and backed up and exported like every module's tables.
 *
 * A quote's lines are kept whole with it, as the version the client saw:
 * they're never edited one by one, only saved together while it's a draft.
 * One draft per job at a time, and each version's number is the job's own.
 * Discounts are percentages to one decimal place.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS quotes (
    id            text PRIMARY KEY,
    project_id    text NOT NULL REFERENCES projects(id),
    version       integer NOT NULL CHECK (version > 0),
    status        text NOT NULL CHECK (status IN ('draft', 'sent', 'accepted', 'declined')),
    lines         jsonb NOT NULL,
    discount_pct  numeric(4, 1) NOT NULL DEFAULT 0,
    notes         text NOT NULL DEFAULT '',
    made_at       timestamptz NOT NULL DEFAULT now(),
    saved_at      timestamptz NOT NULL DEFAULT now(),
    sent_on       date,
    answered_on   date,
    invoiced_on   date,
    invoice_ref   text NOT NULL DEFAULT '',
    paid_on       date,
    UNIQUE (project_id, version)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS quotes_one_draft ON quotes (project_id) WHERE status = 'draft';
  CREATE TABLE IF NOT EXISTS product_prices (
    model_id    text PRIMARY KEY REFERENCES models(id),
    day_cents   integer NOT NULL CHECK (day_cents >= 0)
  );
  CREATE TABLE IF NOT EXISTS role_prices (
    id          text PRIMARY KEY,
    role        text NOT NULL,
    day_cents   integer NOT NULL CHECK (day_cents >= 0)
  );
  CREATE TABLE IF NOT EXISTS client_discounts (
    client_id   text PRIMARY KEY REFERENCES clients(id),
    pct         numeric(4, 1) NOT NULL CHECK (pct >= 0 AND pct <= 100)
  );
  CREATE TABLE IF NOT EXISTS cost_payments (
    timesheet_id  text PRIMARY KEY REFERENCES timesheets(id) ON DELETE CASCADE,
    paid_on       date NOT NULL
  );
  `,
  // The printed quote (ADR 0084): the job's quote number, given when it's first sent and the same on every version; how
  // long its prices hold; a deposit. And what every quote says: the next number, the company's terms and bank details.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS number integer CHECK (number > 0);
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS valid_days integer NOT NULL DEFAULT 30 CHECK (valid_days BETWEEN 1 AND 365);
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS deposit_pct integer CHECK (deposit_pct BETWEEN 1 AND 100);
  CREATE TABLE IF NOT EXISTS quote_settings (
    id           text PRIMARY KEY,
    next_number  integer CHECK (next_number > 0),
    terms        text NOT NULL DEFAULT '',
    bank         text NOT NULL DEFAULT ''
  );
  `,
  // Pricing the way Current RMS did (ADR 0085): each product's rate rule (Daily, 3 Day Week or Weekly), and a price
  // agreed for a whole quote in place of a discount percentage.
  `
  ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS rate text CHECK (rate IN ('daily', 'week3', 'weekly'));
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS agreed_cents bigint CHECK (agreed_cents >= 0);
  `,
  // Travel and subsistence (ADR 0086): on each quote, whether the job gives the crew their meals and the distance typed
  // in place of the map's; and how they're charged, set once for every quote. A price not set is null and charges nothing.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS meals_provided boolean NOT NULL DEFAULT false;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS travel_km integer CHECK (travel_km BETWEEN 0 AND 2000);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS travel_from_km integer CHECK (travel_from_km BETWEEN 0 AND 1000);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS fuel_cents_per_litre numeric(4, 1) CHECK (fuel_cents_per_litre > 0);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS litres_per_100_km numeric(3, 1) CHECK (litres_per_100_km > 0);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS per_diem_cents integer CHECK (per_diem_cents >= 0);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS fuel_set_on date;
  `,
  // Packages (ADR 0087): kit quoted together at one price, with what each holds.
  `
  CREATE TABLE IF NOT EXISTS packages (
    id          text PRIMARY KEY,
    name        text NOT NULL,
    department  text NOT NULL,
    day_cents   integer NOT NULL CHECK (day_cents >= 0),
    rate        text NOT NULL DEFAULT 'daily' CHECK (rate IN ('daily', 'week3', 'weekly')),
    items       jsonb NOT NULL DEFAULT '[]',
    notes       text NOT NULL DEFAULT ''
  );
  `,
  // The fuel price kept up from the AA's monthly survey (ADR 0086): on unless the office turns it off, and the survey
  // the price came from, so each new one is taken once.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS fuel_auto boolean NOT NULL DEFAULT true;
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS fuel_month text;
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS crew_per_car integer CHECK (crew_per_car BETWEEN 1 AND 8);
  `,
  // A product's price goes with the product (audit, 20 October 2026, finding 46). Removing one deletes its price and tells
  // the devices first; this keeps a price from ever holding a removal back.
  `
  ALTER TABLE product_prices DROP CONSTRAINT IF EXISTS product_prices_model_id_fkey;
  ALTER TABLE product_prices ADD CONSTRAINT product_prices_model_id_fkey FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE CASCADE;
  `,
  // Sending a quote to the client by email (ADR 0101): whether the office has turned it on, and a row for each email that
  // went: the quote as it was (version and number), when, by whom (a staff account's id, no key to it), from and to which
  // addresses, the subject and message, what Gmail called it, and the PDF that went, as base64 text so the backups and
  // the export, which write rows as text, carry it like any other column.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS email_quotes boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS quote_emails (
    id            text PRIMARY KEY,
    quote_id      text NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
    project_id    text NOT NULL,
    version       integer NOT NULL,
    number        integer,
    sent_at       timestamptz NOT NULL DEFAULT now(),
    sent_by       text,
    from_address  text NOT NULL,
    to_addresses  text[] NOT NULL,
    subject       text NOT NULL,
    message       text NOT NULL DEFAULT '',
    gmail_id      text,
    thread_id     text,
    pdf_base64    text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS quote_emails_quote ON quote_emails (quote_id);
  `,
  // Why the client turned a quote down (research/quoting.md, feature 5): one of a few reasons, and a note, kept only
  // while the answer is "turned down".
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS declined_why text CHECK (declined_why IN ('price', 'dates', 'elsewhere', 'off', 'unsaid'));
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS declined_note text NOT NULL DEFAULT '';
  `,
  // The client accepts a quote online (ADR 0121): whether the office has turned it on; each version's key for its link,
  // given when it's started; and who accepted it there, and when. The key is the link's only credential, as a
  // freelancer's is (ADR 0002), so it's random and unique.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS accept_online boolean NOT NULL DEFAULT false;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS accept_token text;
  CREATE UNIQUE INDEX IF NOT EXISTS quotes_accept_token ON quotes (accept_token) WHERE accept_token IS NOT NULL;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS accepted_name text;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
  `,
  // Who at the client a quote is for (ADR 0128): one of the client's contacts, by name; empty prints the first, as before.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS for_name text NOT NULL DEFAULT '';
  `,
  // What own kit costs to run, as a share of its price (finding 19 of the quote flow audit), for the margin; null until set.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS own_kit_cost_pct integer CHECK (own_kit_cost_pct BETWEEN 0 AND 90);
  `,
  // Hire prices filled in from Current RMS (ADR 0132): whether a product's price came from there, so a later fill-in
  // follows Current RMS's changes to it and leaves one the office set by hand as it is.
  `
  ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS from_rms boolean NOT NULL DEFAULT false;
  `,
  // Deleting a quote (ADR 0135): an admin's, kept on the server with when, so it can be put back from the history. A
  // deleted draft no longer holds the job's one draft, so a new one can be started.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
  DROP INDEX IF EXISTS quotes_one_draft;
  CREATE UNIQUE INDEX IF NOT EXISTS quotes_one_live_draft ON quotes (project_id) WHERE status = 'draft' AND deleted_at IS NULL;
  `,
  // The crew's accommodation (ADR 0156): on each quote, whether the job puts them up; and, set once for every quote, how
  // far before they stay over and a room a night. A room price not set is null and charges nothing.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS accommodation_provided boolean NOT NULL DEFAULT false;
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS stay_from_km integer CHECK (stay_from_km BETWEEN 0 AND 1000);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS room_cents integer CHECK (room_cents >= 0);
  `,
  // Knowing a quote's email went (ADR 0171): each press of Send has a key, so the same press never sends twice; a press is
  // held while it goes, so a second ask for it waits rather than sends; whoever sent it may get a copy; and when it was
  // read back from the mailbox's Sent folder.
  `
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS send_key text;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS copy_to text;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS in_sent_at timestamptz;
  CREATE UNIQUE INDEX IF NOT EXISTS quote_emails_send_key ON quote_emails (send_key) WHERE send_key IS NOT NULL;
  CREATE TABLE IF NOT EXISTS quote_email_sends (
    key        text PRIMARY KEY,
    quote_id   text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now()
  );
  `,
  // Watching a quote's email for a week (ADR 0172): when it was last looked at, the messages already read, and what came
  // back: a bounce (for which addresses, and why), a delay, and the client's replies.
  `
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS looked_at timestamptz;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS seen_ids text[] NOT NULL DEFAULT '{}';
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS bounced_at timestamptz;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS bounced_to text[];
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS bounce_why text;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS delayed_at timestamptz;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS delayed_to text[];
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS replies integer NOT NULL DEFAULT 0;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS replied_at timestamptz;
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS replied_from text;
  `,
  // Travel and warehouse days (ADR 0174): the share of a day rate a day of crew on one is paid and charged; null is half.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS reduced_day_pct integer CHECK (reduced_day_pct BETWEEN 10 AND 100);
  `,
  // A dry hire's delivery (ADR 0183): what each km from the warehouse to the delivery address is charged; null for not set.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS delivery_cents_per_km integer CHECK (delivery_cents_per_km >= 0);
  `,
  // A dry hire's delivery as a set amount for the first so many km (ADR 0183, amended). Its own step: a database that had
  // already taken the one above never runs it again, so these two were missing on live until they came as a new step.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS delivery_base_cents integer CHECK (delivery_base_cents >= 0);
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS delivery_base_km integer CHECK (delivery_base_km BETWEEN 0 AND 1000);
  `,
  // What a product should make a day it's charged, as a share of what one cost to buy (ADR 0188).
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS margin_target_pct numeric(4,1) CHECK (margin_target_pct BETWEEN 0.1 AND 100);
  `,
  // The client's own reference, a purchase order number as a rule, typed with their yes on their link (user flows of
  // 24 November 2026, gap 13): it came back as an email for the office to type in.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS accepted_ref text;
  `,
  // How long a job's quote holds (ADR 0194), sent once to the devices for every job with a quote sent before it: from then
  // on the job carries it whenever it's sent (projects/store.ts works it out as it's read, the same way as here).
  `
  WITH holds AS (
    SELECT p.id, (SELECT CASE
        WHEN q.deleted_at IS NULL AND q.status = 'sent' AND q.sent_on IS NOT NULL
          THEN jsonb_build_object('validUntil', (q.sent_on + q.valid_days)::text, 'heldUntil', (q.sent_on + 2 * q.valid_days)::text)
        WHEN q.deleted_at IS NULL AND q.status = 'accepted' THEN NULL
        ELSE '{}'::jsonb END
       FROM quotes q WHERE q.project_id = p.id AND q.status <> 'draft'
      ORDER BY (q.deleted_at IS NULL) DESC, q.version DESC LIMIT 1) AS hold
      FROM projects p
  ),
  latest AS (
    SELECT DISTINCT ON (ch.entity_id) ch.entity_id, ch.op, ch.data, h.hold
      FROM changes ch JOIN holds h ON h.id = ch.entity_id
     WHERE ch.entity = 'project' AND h.hold IS NOT NULL
     ORDER BY ch.entity_id, ch.seq DESC
  )
  INSERT INTO changes (entity, entity_id, op, data)
  SELECT 'project', entity_id, 'put', data || jsonb_build_object('quoteHold', hold)
    FROM latest WHERE op = 'put' AND data IS NOT NULL
   ORDER BY entity_id;
  `,
  // Delivery and collection on every quote (ADR 0201): none, by van or by truck (null for what the job starts on), and
  // a truck's price for the job. A van's delivery takes Colly's prices of 26 November 2026 where none were set yet:
  // €160 within Dublin (25 km from the warehouse), then €1 a km.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS delivery_by text CHECK (delivery_by IN ('none', 'van', 'truck'));
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS delivery_cents integer CHECK (delivery_cents >= 0);
  UPDATE quote_settings SET delivery_base_cents = 16000, delivery_base_km = 25, delivery_cents_per_km = 100
   WHERE delivery_base_cents IS NULL AND delivery_cents_per_km IS NULL;
  `,
  // Delivery or collection only (ADR 0201, amended, Colly 26 November 2026), null for both; and a one-way van trip's
  // share of the price there and back, null for half.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS delivery_trips text CHECK (delivery_trips IN ('both', 'delivery', 'collection'));
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS delivery_one_way_pct integer CHECK (delivery_one_way_pct BETWEEN 10 AND 100);
  `,
  // One rule for every product (ADR 0222, Colly, 30 November 2026): its day price, a week out charged as 3 days and a
  // month as 8. A price that was for a week becomes a day price, the week's over 3; every price takes the rule, and each
  // device is told. Packages may be charged by it too.
  `
  ALTER TABLE product_prices DROP CONSTRAINT IF EXISTS product_prices_rate_check;
  ALTER TABLE product_prices ADD CONSTRAINT product_prices_rate_check CHECK (rate IN ('month8', 'daily', 'week3', 'weekly'));
  ALTER TABLE packages DROP CONSTRAINT IF EXISTS packages_rate_check;
  ALTER TABLE packages ADD CONSTRAINT packages_rate_check CHECK (rate IN ('month8', 'daily', 'week3', 'weekly'));
  UPDATE product_prices SET day_cents = round(day_cents / 3.0) WHERE rate = 'weekly';
  UPDATE product_prices SET rate = 'month8' WHERE rate IS DISTINCT FROM 'month8';
  INSERT INTO changes (entity, entity_id, op, data)
  SELECT 'productPrice', model_id, 'put',
         jsonb_build_object('id', model_id, 'dayCents', day_cents, 'rate', rate) || CASE WHEN from_rms THEN '{"fromRms": true}'::jsonb ELSE '{}'::jsonb END
    FROM product_prices
   ORDER BY model_id;
  `,
  // What a call for a role starts with (ADR 0235), beside its price to the client: the day rate its crew are asked for at,
  // the grade it needs, its department and the certificates its crew need. A role can now have these and no price.
  `
  ALTER TABLE role_prices ALTER COLUMN day_cents DROP NOT NULL;
  ALTER TABLE role_prices ADD COLUMN IF NOT EXISTS pay_cents integer CHECK (pay_cents >= 0);
  ALTER TABLE role_prices ADD COLUMN IF NOT EXISTS grade_needed smallint CHECK (grade_needed BETWEEN 2 AND 5);
  ALTER TABLE role_prices ADD COLUMN IF NOT EXISTS department text;
  ALTER TABLE role_prices ADD COLUMN IF NOT EXISTS needs_certificates jsonb NOT NULL DEFAULT '[]';
  `,
  // Each grade of a role with a price and a day rate of its own (ADR 0236): {"4": {"dayCents": 45000, "payCents": 30000}}.
  `
  ALTER TABLE role_prices ADD COLUMN IF NOT EXISTS by_grade jsonb NOT NULL DEFAULT '{}';
  `,
  // What a damage statement's line asks the client for (ADR 0252, step 2), by the fault it's for: what it costs to replace,
  // an amount for the whole line, or nothing. No row is the default: missing kit at its value, damage undecided.
  `
  CREATE TABLE IF NOT EXISTS damage_charges (
    fault_id  text PRIMARY KEY,
    ask       text NOT NULL CHECK (ask IN ('value', 'amount', 'none')),
    cents     integer CHECK (cents >= 0),
    CHECK ((ask = 'amount') = (cents IS NOT NULL))
  );
  `,
  // A job's damage statement as a whole (ADR 0252, step 2): whether VAT is added to its charges. No row is off.
  `
  CREATE TABLE IF NOT EXISTS damage_statements (
    project_id  text PRIMARY KEY,
    vat         boolean NOT NULL DEFAULT false
  );
  `,
  // Emailing the damage statement to the client (ADR 0252, step 3): the office's switch, off until it's turned on; the
  // last time each statement went, on the statement; a record of each email with the PDF that went; and each press of
  // Send while it goes, by its key, so the same press never emails twice.
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS email_damage boolean NOT NULL DEFAULT false;
  ALTER TABLE damage_statements ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
  ALTER TABLE damage_statements ADD COLUMN IF NOT EXISTS emailed_to text[];
  ALTER TABLE damage_statements ADD COLUMN IF NOT EXISTS emailed_by text;
  CREATE TABLE IF NOT EXISTS damage_emails (
    id            text PRIMARY KEY,
    project_id    text NOT NULL,
    sent_at       timestamptz NOT NULL,
    sent_by       text,
    from_address  text NOT NULL,
    to_addresses  text[] NOT NULL,
    copy_to       text,
    subject       text NOT NULL,
    message       text NOT NULL,
    gross_cents   integer NOT NULL,
    vat           boolean NOT NULL,
    gmail_id      text,
    thread_id     text,
    send_key      text UNIQUE,
    pdf_base64    text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS damage_emails_project ON damage_emails (project_id);
  CREATE TABLE IF NOT EXISTS damage_email_sends (
    key         text PRIMARY KEY,
    project_id  text NOT NULL,
    started_at  timestamptz NOT NULL
  );
  `,
  // Delivered and collected on each day of the job, not once at its start and end (Colly, 10 December 2026).
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS delivery_each_day boolean NOT NULL DEFAULT false;
  `,
  // What the client is shown of a quote's lines (ADR 0295). A version already sent keeps none, so it reads as it went, with
  // its lines and their prices; a draft not yet sent takes the new first choice, each group's total (Colly, 14 December 2026).
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS client_shows text CHECK (client_shows IN ('totals', 'lines', 'prices'));
  UPDATE quotes SET client_shows = 'totals' WHERE status = 'draft' AND client_shows IS NULL;
  `,
  // The staff copied in on every quote email, by their people records, and who was on each that went (Colly, 14 December 2026).
  `
  ALTER TABLE quote_settings ADD COLUMN IF NOT EXISTS quote_cc text[] NOT NULL DEFAULT '{}';
  ALTER TABLE quote_emails ADD COLUMN IF NOT EXISTS cc_addresses text[] NOT NULL DEFAULT '{}';
  `,
  // A damage statement sent another way, from the office's own mail or by hand (user flows of 14 December 2026, finding 4).
  `
  ALTER TABLE damage_statements ADD COLUMN IF NOT EXISTS sent_otherwise_at timestamptz;
  ALTER TABLE damage_statements ADD COLUMN IF NOT EXISTS sent_otherwise_by text;
  `,
  // The client asks for changes on their link (user flows of 14 December 2026, finding 5): who, when and what, on the version.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS changes_name text;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS changes_at timestamptz;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS changes_note text;
  `,
  // What the office said of a job there's no invoice for here (ADR 0306): billed elsewhere, or nothing to charge, and who
  // said it when. One a job, by its id, and none for one nobody has said anything of.
  `
  CREATE TABLE IF NOT EXISTS job_billing (
    project_id  text PRIMARY KEY,
    how         text NOT NULL CHECK (how IN ('elsewhere', 'nothing')),
    said_at     timestamptz NOT NULL DEFAULT now(),
    said_by     text
  );
  `,
  // The job each version of a quote is for (ADR 0307), so what went to the client keeps its days, its venue and its client
  // whatever the job does after; and the office's word that a version stands though the job has moved, for which job, by its
  // mark. A version from before this has neither, and reads the job as it is, as it did.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS for_job jsonb;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS stands_for text;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS stands_at timestamptz;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS stands_by text;
  `,
  // Kit already on jobs put under what it came with (ADR 0310), once, and each device told. A package's kit had the package's
  // name as its note, which the name over it now says. An accessory was added in the same press as its product, so its id, whose
  // first nine characters are when it was made, is within five seconds after the product's.
  `
  CREATE TEMP TABLE kit_sets ON COMMIT DROP AS
  SELECT k.id, NULL::text AS under_id, p.name AS package_name
    FROM kit_lines k JOIN (SELECT DISTINCT name FROM packages WHERE name <> '') p ON p.name = k.notes;
  INSERT INTO kit_sets
  SELECT DISTINCT ON (c.id) c.id, h.id, ''
    FROM (SELECT k.*, (SELECT sum((strpos('0123456789abcdefghijklmnopqrstuvwxyz', substr(k.id, i, 1)) - 1) * power(36::numeric, 9 - i)) FROM generate_series(1, 9) i) AS made
            FROM kit_lines k WHERE k.id ~ '^[0-9a-z]{21}$') c
    JOIN (SELECT k.*, m.accessories, (SELECT sum((strpos('0123456789abcdefghijklmnopqrstuvwxyz', substr(k.id, i, 1)) - 1) * power(36::numeric, 9 - i)) FROM generate_series(1, 9) i) AS made
            FROM kit_lines k JOIN models m ON m.id = k.model_id WHERE k.id ~ '^[0-9a-z]{21}$') h
      ON h.project_id = c.project_id AND h.phase_id IS NOT DISTINCT FROM c.phase_id AND h.id <> c.id
     AND c.made > h.made AND c.made - h.made <= 5000
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(h.accessories) a WHERE a->>'modelId' = c.model_id)
   WHERE c.id NOT IN (SELECT id FROM kit_sets) AND h.id NOT IN (SELECT id FROM kit_sets)
     AND c.notes <> 'From the quote' AND h.notes <> 'From the quote'
   ORDER BY c.id, h.made DESC;
  DELETE FROM kit_sets s USING kit_sets h WHERE s.under_id = h.id;
  UPDATE kit_lines k SET under_id = s.under_id, package_name = s.package_name, notes = CASE WHEN s.package_name <> '' THEN '' ELSE k.notes END
    FROM kit_sets s WHERE s.id = k.id;
  INSERT INTO changes (entity, entity_id, op, data)
  SELECT 'kitLine', l.entity_id, 'put', l.data || jsonb_build_object('under', k.under_id, 'package', k.package_name, 'notes', k.notes)
    FROM (SELECT DISTINCT ON (ch.entity_id) ch.entity_id, ch.op, ch.data FROM changes ch JOIN kit_sets s ON s.id = ch.entity_id
           WHERE ch.entity = 'kitLine' ORDER BY ch.entity_id, ch.seq DESC) l
    JOIN kit_lines k ON k.id = l.entity_id
   WHERE l.op = 'put' AND l.data IS NOT NULL
   ORDER BY l.entity_id;
  DROP TABLE kit_sets;
  `,
  // A picture of a quote's LED screens in the venue's plan (ADR 0326): kept here with the quote it's on, as the PDFs of emailed
  // quotes are, so a backup has it and a new version starts with its own copy.
  `
  CREATE TABLE IF NOT EXISTS quote_pictures (
    quote_id text PRIMARY KEY REFERENCES quotes(id) ON DELETE CASCADE,
    about jsonb NOT NULL,
    jpeg_base64 text NOT NULL
  );
  `,
  // An email goes once (ADR 0362): a press keeps the mark its email carries and what is written down once it has gone, before
  // Gmail is handed it, and when Gmail left it unanswered; so it can be looked for in the mailbox's Sent folder.
  `
  ALTER TABLE quote_email_sends ADD COLUMN IF NOT EXISTS mark text;
  ALTER TABLE quote_email_sends ADD COLUMN IF NOT EXISTS held jsonb;
  ALTER TABLE quote_email_sends ADD COLUMN IF NOT EXISTS unsure_at timestamptz;
  ALTER TABLE damage_email_sends ADD COLUMN IF NOT EXISTS mark text;
  ALTER TABLE damage_email_sends ADD COLUMN IF NOT EXISTS held jsonb;
  ALTER TABLE damage_email_sends ADD COLUMN IF NOT EXISTS unsure_at timestamptz;
  `,
  // What a client asked to change before their latest request on a version (ADR 0375), oldest first: a second request on
  // their link is kept beside the first, which it used to take the place of.
  `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS changes_earlier jsonb NOT NULL DEFAULT '[]';
  `,
]

export const FINANCE: Module = { versionTable: 'finance_schema_version', migrations: MIGRATIONS }
