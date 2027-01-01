import { NAME_ARTICLES, NAME_PARTICLES } from '@sh/shared'
import type { Db } from '../db.ts'
import { runMigrations, type Module } from '../migrations.ts'

/**
 * Crew tables. Versioned on their own (crew_schema_version) so the crew
 * module and the core can add migrations independently without fighting
 * over one list.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS people (
    id              text PRIMARY KEY,
    name            text NOT NULL,
    kind            text NOT NULL CHECK (kind IN ('staff', 'freelancer')),
    email           text,
    phone           text,
    skills          jsonb NOT NULL DEFAULT '[]',
    day_rate_cents  integer,
    notes           text NOT NULL DEFAULT '',
    link_token      text NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS unavailability (
    id         text PRIMARY KEY,
    person_id  text NOT NULL REFERENCES people(id),
    start_day  date NOT NULL,
    end_day    date NOT NULL,
    note       text NOT NULL DEFAULT '',
    source     text NOT NULL CHECK (source IN ('ops', 'self', 'calendar'))
  );
  CREATE INDEX IF NOT EXISTS unavailability_person ON unavailability (person_id, start_day, end_day);
  CREATE TABLE IF NOT EXISTS crew_calls (
    id              text PRIMARY KEY,
    project         text NOT NULL,
    phase           text NOT NULL DEFAULT '',
    venue           text NOT NULL DEFAULT '',
    role            text NOT NULL,
    start_day       date NOT NULL,
    end_day         date NOT NULL,
    call_time       text,
    needed          integer NOT NULL CHECK (needed > 0),
    day_rate_cents  integer,
    details         text NOT NULL DEFAULT '',
    reply_by        date,
    status          text NOT NULL CHECK (status IN ('open', 'cancelled'))
  );
  CREATE TABLE IF NOT EXISTS offers (
    id                  text PRIMARY KEY,
    call_id             text NOT NULL REFERENCES crew_calls(id),
    person_id           text NOT NULL REFERENCES people(id),
    status              text NOT NULL,
    days                jsonb NOT NULL,
    day_rate_cents      integer,
    counter_rate_cents  integer,
    note                text NOT NULL DEFAULT '',
    responded_at        timestamptz,
    responded_via       text,
    override            boolean NOT NULL DEFAULT false
  );
  CREATE INDEX IF NOT EXISTS offers_call ON offers (call_id);
  CREATE INDEX IF NOT EXISTS offers_person ON offers (person_id);
  `,
  // Calls as part of a job, and of one of its phases (ADR 0007). A phase
  // can only be removed once its calls are cancelled; they then keep the
  // job but lose the phase.
  `
  ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS project_id text REFERENCES projects(id);
  ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS phase_id text REFERENCES phases(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS crew_calls_project ON crew_calls (project_id);
  CREATE INDEX IF NOT EXISTS crew_calls_phase ON crew_calls (phase_id);
  `,
  // Timesheets (ADR 0022): one for a booking, so it has the booking's offer
  // id. What was sent is kept beside what the office approved.
  `
  CREATE TABLE IF NOT EXISTS timesheets (
    id              text PRIMARY KEY REFERENCES offers(id),
    status          text NOT NULL CHECK (status IN ('sent', 'approved')),
    days            jsonb NOT NULL,
    day_rate_cents  integer,
    extras          jsonb NOT NULL DEFAULT '[]',
    sent            jsonb NOT NULL,
    note            text NOT NULL DEFAULT '',
    office_note     text NOT NULL DEFAULT '',
    sent_at         timestamptz NOT NULL,
    sent_via        text NOT NULL CHECK (sent_via IN ('link', 'app')),
    approved_at     timestamptz
  );
  `,
  // Archived people (audit finding 7): leavers kept for the record, offered
  // nothing, their link and feed stopped. Older rows read as not archived.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
  `,
  // Declines and pull-outs wait in "Answers to check" until the office
  // notes them (audit finding 9): when that was, or null while they wait.
  `ALTER TABLE offers ADD COLUMN IF NOT EXISTS seen_at timestamptz;`,
  // Staff leave (ADR 0024): who can approve time off, and approved leave
  // as days off, under the request's own id, with a source of its own.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS approves_leave boolean NOT NULL DEFAULT false;
  ALTER TABLE unavailability DROP CONSTRAINT IF EXISTS unavailability_source_check;
  ALTER TABLE unavailability ADD CONSTRAINT unavailability_source_check CHECK (source IN ('ops', 'self', 'calendar', 'leave'));
  `,
  // The profile (ADR 0025): the department, the level (0 an applicant, 1
  // known, higher more preferred), the name they go by, certificates by
  // kind as JSON, and the company they trade through. Older rows read as
  // Level 1 with nothing else set.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS department text;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS level integer NOT NULL DEFAULT 1 CHECK (level BETWEEN 0 AND 5);
  ALTER TABLE people ADD COLUMN IF NOT EXISTS known_as text;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS certificates jsonb NOT NULL DEFAULT '{}';
  ALTER TABLE people ADD COLUMN IF NOT EXISTS company_name text;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS company_vat_number text;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS company_cro_number text;
  `,
  // The certificates a call needs (ADR 0028), as a list of kinds. Older
  // calls need none. A person's own certificates are JSON by kind already,
  // so the new kinds need nothing there.
  `ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS needs_certificates jsonb NOT NULL DEFAULT '[]';`,
  // Running late (ADR 0028): one for a booking and a day, said on the
  // person's link. It names the person and holds their words, so it's a
  // table of its own that erasing them can clear.
  `
  CREATE TABLE IF NOT EXISTS running_late (
    id          text PRIMARY KEY,
    person_id   text NOT NULL REFERENCES people(id),
    offer_id    text NOT NULL REFERENCES offers(id),
    call_id     text NOT NULL REFERENCES crew_calls(id),
    day         date NOT NULL,
    late_by     text CHECK (late_by IN ('15', '30', '60', 'more')),
    arrive_at   text,
    note        text NOT NULL DEFAULT '',
    said_at     timestamptz NOT NULL,
    arrived_at  timestamptz,
    seen_at     timestamptz,
    UNIQUE (offer_id, day)
  );
  CREATE INDEX IF NOT EXISTS running_late_person ON running_late (person_id);
  CREATE INDEX IF NOT EXISTS running_late_day ON running_late (day);
  `,
  // Roles (ADR 0034): what a member of staff can change once signed in.
  // None is staff crew; only staff have one.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS role text CHECK (role IN ('director', 'office', 'head', 'warehouse', 'crew'));
  `,
  // Their own calendar, read only (ADR 0044): one each, its id the person's. The address is a secret, like a link: it
  // never goes to a device, in the history or in Download everything. Only busy times are kept, as JSON, never what
  // they were. `read_at` is the last good read; `tried_at` the last look, good or not, and `problem` why it wasn't.
  `
  CREATE TABLE IF NOT EXISTS own_calendars (
    id         text PRIMARY KEY,
    person_id  text NOT NULL UNIQUE REFERENCES people(id),
    address    text NOT NULL,
    added_by   text NOT NULL CHECK (added_by IN ('self', 'office')),
    added_at   timestamptz NOT NULL DEFAULT now(),
    read_at    timestamptz,
    tried_at   timestamptz,
    problem    text,
    busy       jsonb NOT NULL DEFAULT '[]',
    until_day  date NOT NULL,
    CHECK (id = person_id)
  );
  `,
  // A department on every crew call (ADR 0046), from the crew profiles' list; none for a call nobody has given one.
  `ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS department text;`,
  // The freelancer in the warehouse's place in the list of roles (ADR 0051). Whoever was the warehouse becomes a head of
  // department, which keeps everything the warehouse could change (kit, stock, faults, leave), so nobody is locked out of
  // their work the morning after; a director can narrow it on their page.
  `
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_role_check;
  UPDATE people SET role = 'head' WHERE role = 'warehouse';
  ALTER TABLE people ADD CONSTRAINT people_role_check CHECK (role IN ('director', 'office', 'head', 'crew', 'freelancer'));
  `,
  // Combining people brought in twice (ADR 0055): the addresses they had as the others, in small letters, which a
  // bring-in and a Google sign-in match as they match `email`; and each person made part of another, with the secret of
  // the link they had, so a freelancer's old link and calendar feed open the one person's. No row says anything else
  // about them. A second combining moves the rows on to whoever is kept then.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS other_emails jsonb NOT NULL DEFAULT '[]';
  CREATE TABLE IF NOT EXISTS person_merges (
    from_id     text PRIMARY KEY,
    into_id     text NOT NULL REFERENCES people(id),
    link_token  text NOT NULL UNIQUE,
    merged_at   timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS person_merges_into ON person_merges (into_id);
  `,
  // A first and a last name, asked for in place of one name (ADR 0066). The whole name stays, always the two joined, so
  // everything that reads it reads as before. Everyone already here is split as splitName in shared/src/crew.ts splits
  // a name, word for word: the last word is the last name, with any words before it that start one ("Ó", "Mac", "van").
  // One word is a first name alone. The office corrects any it gets wrong.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS first_name text NOT NULL DEFAULT '';
  ALTER TABLE people ADD COLUMN IF NOT EXISTS last_name text NOT NULL DEFAULT '';
  CREATE FUNCTION sh_split_name(whole text, particles text[], OUT first_name text, OUT last_name text) LANGUAGE plpgsql AS $$
  DECLARE
    words text[] := string_to_array(regexp_replace(btrim(whole), '[[:space:]]+', ' ', 'g'), ' ');
    n integer := coalesce(array_length(words, 1), 0);
    i integer := n;
  BEGIN
    IF n < 2 THEN
      first_name := coalesce(words[1], '');
      last_name := '';
      RETURN;
    END IF;
    WHILE i > 2 AND words[i - 1] = ANY(particles) LOOP
      i := i - 1;
    END LOOP;
    first_name := array_to_string(words[1:i - 1], ' ');
    last_name := array_to_string(words[i:n], ' ');
  END
  $$;
  UPDATE people SET (first_name, last_name) = (SELECT s.first_name, s.last_name FROM sh_split_name(name, ARRAY[${NAME_PARTICLES.map((w) => `'${w}'`).join(', ')}]::text[]) s)
   WHERE first_name = '';
  DROP FUNCTION sh_split_name(text, text[]);
  `,
  // A person's photo (ADR 0065), kept in the storage as documents' files are (ADR 0029), on the same list of files to
  // delete: where it's kept, which devices never see, what it is, and when it was put up, which makes its address.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS photo_key text UNIQUE;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS photo_type text CHECK (photo_type IN ('jpeg', 'png', 'webp'));
  ALTER TABLE people ADD COLUMN IF NOT EXISTS photo_bytes integer;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS photo_at timestamptz;
  `,
  // A name the office gave or checked in Jobs › Tidy up (ADR 0068), so someone whose name is what their address spells
  // can be named and leave the list.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS name_checked boolean NOT NULL DEFAULT false;
  `,
  // "an" and "na" carry a last name on after a word that starts one, which the split above didn't know: "Pádraig Mac
  // an tSaoi" came out as "Pádraig Mac an" and "tSaoi" (audit, 20 October 2026, finding 85). Anyone whose first name
  // still ends that way has the two words moved back onto the last name, with any words before them that start one,
  // as splitName now splits it. A first name the office has since changed no longer ends that way and is left alone.
  `
  CREATE FUNCTION sh_resplit_name(first text, last text, particles text[], OUT first_name text, OUT last_name text) LANGUAGE plpgsql AS $$
  DECLARE
    words text[] := string_to_array(first, ' ');
    n integer := coalesce(array_length(words, 1), 0);
    i integer := n - 1;
  BEGIN
    WHILE i > 2 AND words[i - 1] = ANY(particles) LOOP
      i := i - 1;
    END LOOP;
    first_name := array_to_string(words[1:i - 1], ' ');
    last_name := array_to_string(words[i:n], ' ') || ' ' || last;
  END
  $$;
  UPDATE people SET (first_name, last_name) = (SELECT s.first_name, s.last_name FROM sh_resplit_name(first_name, last_name, ARRAY[${NAME_PARTICLES.map((w) => `'${w}'`).join(', ')}]::text[]) s)
   WHERE last_name <> ''
     AND cardinality(string_to_array(first_name, ' ')) >= 3
     AND (string_to_array(first_name, ' '))[cardinality(string_to_array(first_name, ' '))] = ANY(ARRAY[${NAME_ARTICLES.map((w) => `'${w}'`).join(', ')}]::text[])
     AND (string_to_array(first_name, ' '))[cardinality(string_to_array(first_name, ' ')) - 1] = ANY(ARRAY[${NAME_PARTICLES.map((w) => `'${w}'`).join(', ')}]::text[]);
  DROP FUNCTION sh_resplit_name(text, text, text[]);
  `,
  // The phones a freelancer's link has been opened on, and the codes that let a new one in (ADR 0114), and when a lost link was last emailed. Only hashes are kept:
  // the cookie's secret and the code are never stored. A phone is remembered under the link it was opened with (link_hash),
  // so a new link from the office forgets every phone. `seen` is false until the phone comes back with its cookie, which a
  // preview fetched by WhatsApp or Mail never does.
  `
  CREATE TABLE IF NOT EXISTS link_devices (
    id           text PRIMARY KEY,
    person_id    text NOT NULL,
    link_hash    text NOT NULL,
    secret_hash  text NOT NULL UNIQUE,
    device       text NOT NULL DEFAULT '',
    seen         boolean NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now(),
    used_at      timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS link_devices_person ON link_devices (person_id, link_hash);
  CREATE TABLE IF NOT EXISTS link_codes (
    person_id   text PRIMARY KEY,
    link_hash   text NOT NULL,
    code_hash   text NOT NULL,
    sent_at     timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    tries       integer NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS link_lost (
    person_id  text PRIMARY KEY,
    sent_at    timestamptz NOT NULL
  );
  `,
  // Offers on WhatsApp, for one person (ADR 0125): on unless they, or the office when asked, turned them off.
  `ALTER TABLE people ADD COLUMN IF NOT EXISTS whatsapp_off boolean NOT NULL DEFAULT false;`,
  // What went to crew on WhatsApp (ADR 0125): queued as the offer is made, sent by the server just after, then
  // delivered and read as Meta says. The number it went to is kept, as it was then; Meta's id finds it again.
  `
  CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id            text PRIMARY KEY,
    offer_id      text REFERENCES offers(id),
    person_id     text NOT NULL,
    kind          text NOT NULL,
    to_number     text NOT NULL,
    state         text NOT NULL CHECK (state IN ('queued', 'sent', 'delivered', 'read', 'failed')),
    wamid         text UNIQUE,
    problem       text,
    made_at       timestamptz NOT NULL DEFAULT now(),
    sent_at       timestamptz,
    delivered_at  timestamptz,
    read_at       timestamptz,
    tries         integer NOT NULL DEFAULT 0,
    tried_at      timestamptz
  );
  CREATE INDEX IF NOT EXISTS whatsapp_messages_queued ON whatsapp_messages (made_at) WHERE state = 'queued';
  CREATE INDEX IF NOT EXISTS whatsapp_messages_offer ON whatsapp_messages (offer_id);
  `,
  // Each message Meta passes on from crew is acted on once (ADR 0125, part 3): Meta sends again when it isn't sure it
  // got through. Only Meta's id for it and when, nothing of who or what.
  `
  CREATE TABLE IF NOT EXISTS whatsapp_inbound (
    wamid        text PRIMARY KEY,
    received_at  timestamptz NOT NULL DEFAULT now()
  );
  `,
  // Offers on hold (ADR 0125, HOLD): whether an offer's message went saying HOLD, so a confirm later sends the
  // follow-up; and the job a confirmed or cancelled message is about.
  `
  ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS hold boolean NOT NULL DEFAULT false;
  ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS project_id text;
  `,
  // A Yes in Google Calendar counts for its own day (ADR 0152): on an offer they've said yes to for some days, the days
  // they haven't answered, still asked and holding nothing.
  `ALTER TABLE offers ADD COLUMN IF NOT EXISTS asked jsonb NOT NULL DEFAULT '[]';`,
  // Each person's own invite for a job brought in from Google Calendar (ADR 0157), for offers made from now on. The ones
  // already on such jobs stay as they were, with none, and say why: 'before', made by the office's Offer while it was told
  // nothing is sent for such a job; 'organiser', brought in with the job from the guests the organiser invited. So this
  // emails nobody. Devices hear of each as it was last sent them, with the mark, as the server's own bookkeeping, so their
  // rows say why no invite went.
  `
  SELECT pg_advisory_xact_lock(7331);
  ALTER TABLE offers ADD COLUMN IF NOT EXISTS no_own_invite text CHECK (no_own_invite IN ('organiser', 'before'));
  WITH sent AS (
    SELECT DISTINCT m.args->>'id' AS id FROM mutations m WHERE m.name = 'offer.send' AND m.status = 'applied'
  ),
  marked AS (
    UPDATE offers o SET no_own_invite = CASE WHEN o.id IN (SELECT id FROM sent) THEN 'before' ELSE 'organiser' END
      FROM crew_calls c JOIN projects p ON p.id = c.project_id
     WHERE c.id = o.call_id AND p.source_calendar IS NOT NULL AND o.no_own_invite IS NULL
    RETURNING o.id, o.no_own_invite
  ),
  latest AS (
    SELECT DISTINCT ON (ch.entity_id) ch.entity_id, ch.op, ch.data, m.no_own_invite
      FROM changes ch JOIN marked m ON m.id = ch.entity_id
     WHERE ch.entity = 'offer'
     ORDER BY ch.entity_id, ch.seq DESC
  )
  INSERT INTO changes (entity, entity_id, op, data)
  SELECT 'offer', entity_id, 'put', data || jsonb_build_object('noOwnInvite', no_own_invite)
    FROM latest WHERE op = 'put' AND data IS NOT NULL
   ORDER BY entity_id;
  `,
  // Undo on an offer (ADR 0162): an offer made by Offer sends nothing until this, so a wrong pick can be taken back with
  // no cancellation to follow. Empty on offers made before, and on any not made by Offer, which never waited.
  `
  ALTER TABLE offers ADD COLUMN IF NOT EXISTS goes_at timestamptz;
  CREATE INDEX IF NOT EXISTS offers_goes_at ON offers (goes_at) WHERE goes_at IS NOT NULL;
  `,
  // Asking for the same crew again (ADR 0164): the day a call, and each offer still open or booked on it, was cancelled
  // along with its job. Empty on everything cancelled before, and on anything that ended another way.
  `
  ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS stopped_on date;
  ALTER TABLE offers ADD COLUMN IF NOT EXISTS stopped_on date;
  `,
  // How a freelancer trades (ADR 0184): as a sole trader or a company, and a sole trader's answer to "VAT registered?".
  // Empty on everyone from before, who read as a company when they have one, as they always did.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS trades_as text CHECK (trades_as IN ('sole-trader', 'company'));
  ALTER TABLE people ADD COLUMN IF NOT EXISTS vat_registered boolean;
  `,
  // A No on Google Calendar to booked days, noted with them kept booked (27 November 2026): those days' No is settled.
  `ALTER TABLE offers ADD COLUMN IF NOT EXISTS noted_no jsonb NOT NULL DEFAULT '[]';`,
  // From the crew form (ADR 0228): where they live, who to ring in an emergency, and what they can't eat; empty on everyone
  // until given. And their date of birth and passport number, locked as their payment details are (ADR 0193), never in
  // the change feed.
  `
  ALTER TABLE people ADD COLUMN IF NOT EXISTS home_address text;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS emergency_contact jsonb;
  ALTER TABLE people ADD COLUMN IF NOT EXISTS dietary text;
  CREATE TABLE IF NOT EXISTS identity_details (
    person_id   text PRIMARY KEY REFERENCES people(id),
    sealed      text NOT NULL,
    changed_at  timestamptz NOT NULL DEFAULT now(),
    changed_by  text NOT NULL DEFAULT ''
  );
  `,
  // Grades by skill (ADR 0234), which took the level's place: under each skill in small letters, 1 to 5, or 0 where a grade
  // was cleared. Empty on everyone until graded; an old level stands in until then (gradeOf), so nothing is rewritten here.
  `ALTER TABLE people ADD COLUMN IF NOT EXISTS skill_grades jsonb NOT NULL DEFAULT '{}';`,
  // The lowest grade that suits a call's role (ADR 0234, step 3), 2 Junior to 5 Lead; none is any. It only orders who the
  // Offer form suggests: nobody is refused by it.
  `ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS grade_needed smallint CHECK (grade_needed BETWEEN 2 AND 5);`,
  // What a link's emails and wrong codes add up to in a day (audit of 3 December 2026, S2): each code sent, each wrong code
  // typed and each lost link emailed, under the link it was for, so a day's cap and a lock outlast the one waiting code,
  // and a new link from the office starts clean. Rows older than two days are cleared as new ones are written.
  `
  CREATE TABLE IF NOT EXISTS link_code_events (
    person_id  text NOT NULL,
    link_hash  text NOT NULL,
    kind       text NOT NULL,
    at         timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS link_code_events_person ON link_code_events (person_id, at);
  `,
  // About when a call's day ends (ADR 0250), as HH:MM like its call time; none is not known. Only the office's rest check
  // reads it: nothing sent to crew says it.
  `ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS finish_time text;`,
  // When someone who'd said yes was asked again, as their call moved to days they never answered for (ADR 0260). Their own
  // invite for a day they'd said yes to then goes out afresh, so the old Yes doesn't stand on it. Cleared by their answer.
  `ALTER TABLE offers ADD COLUMN IF NOT EXISTS asked_again_at timestamptz;`,
  // The grade someone is on a role at for one job (ADR 0266), 1 Trainee to 5 Lead, set by the office as it offers; none is
  // not set. The office's own, so never sent to crew.
  `ALTER TABLE offers ADD COLUMN IF NOT EXISTS grade smallint CHECK (grade BETWEEN 1 AND 5);`,
  // Freelancers signed in to their own page with an emailed code (ADR 0312): the browsers signed in, each by a hash of its
  // cookie's secret and held to the address the code went to, and the one code waiting for each person, by its hash too.
  `
  CREATE TABLE IF NOT EXISTS crew_sessions (
    id            text PRIMARY KEY,
    person_id     text NOT NULL,
    email         text NOT NULL,
    device        text NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_seen_at  timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS crew_sessions_person ON crew_sessions (person_id);
  CREATE TABLE IF NOT EXISTS crew_sign_in_codes (
    person_id   text PRIMARY KEY,
    email       text NOT NULL,
    code_hash   text NOT NULL,
    sent_at     timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    tries       integer NOT NULL DEFAULT 0
  );
  `,
  // The days of a call that start at another time than its call time (ADR 0344), by day: {"2027-01-16": "09:00"}. None is
  // every day at the call time, as every call before this.
  `ALTER TABLE crew_calls ADD COLUMN IF NOT EXISTS call_times jsonb;`,
  // The warehouse is a role again (ADR 0351): kit and stock, and the rest as staff crew.
  `
  ALTER TABLE people DROP CONSTRAINT IF EXISTS people_role_check;
  ALTER TABLE people ADD CONSTRAINT people_role_check CHECK (role IN ('director', 'office', 'head', 'warehouse', 'crew', 'freelancer'));
  `,
  // What a combined person's row holds once their old link is stopped is made new for each, as a link is (person.newLink).
  `UPDATE person_merges SET link_token = 'stopped:' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') WHERE link_token LIKE 'stopped:%';`,
]

export const CREW: Module = { versionTable: 'crew_schema_version', migrations: MIGRATIONS }

export function migrateCrew(db: Db, upTo?: number) {
  return runMigrations(db, CREW, upTo)
}
