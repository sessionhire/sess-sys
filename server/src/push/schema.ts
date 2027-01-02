import type { Module } from '../migrations.ts'

/**
 * Phone notifications (ADR 0267, ADR 0270): the apps and browsers that may be sent one, and the hand-overs each was sent for.
 *
 * - `push_devices`: one row a phone or browser, by the token its push service gave it (Apple's, Firebase's, or a
 *   browser's address with `web_keys`), with the account signed in on it. A device that someone else signs in on becomes
 *   theirs; the service saying a token is no longer good takes its row away.
 * - `push_keys`: the server's own key for writing to browsers, made the first time one is turned on.
 * - `push_sent`: one row for each hand-over the server has dealt with, sent or not and why, so none goes twice and
 *   none waits to go out once the switch is turned on.
 *
 * - `day_cards`: one row for each day of a booking whose call went to its person's phone (ADR 0345), with what it said.
 * - `live_cards`: each of those cards on a phone that draws it live (ADR 0346), by the phone's token, with what Apple
 *   gave to change it by, until it's taken down.
 * - `push_health`: one row for each way of sending (Apple's, Google's, the web's), with how it has been going (ADR 0363).
 *
 * The switches are the `phone_push` and `day_cards` columns on the settings' "push" row. Versioned on its own (push_schema_version),
 * after the accounts and the settings it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS push_devices (
    token     text PRIMARY KEY,
    platform  text NOT NULL DEFAULT 'ios' CHECK (platform IN ('ios', 'android')),
    user_id   text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    made_at   timestamptz NOT NULL DEFAULT now(),
    seen_at   timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS push_devices_user ON push_devices (user_id);
  CREATE TABLE IF NOT EXISTS push_sent (
    id          text PRIMARY KEY,
    person_id   text NOT NULL,
    project_id  text,
    state       text NOT NULL CHECK (state IN ('sent', 'off', 'moved', 'no-phone', 'failed')),
    said        text NOT NULL DEFAULT '',
    phones      integer NOT NULL DEFAULT 0,
    problem     text,
    at          timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS push_sent_at ON push_sent (at);
  ALTER TABLE settings ADD COLUMN IF NOT EXISTS phone_push boolean;
  `,
  // ADR 0270: the Android app and browsers too. A browser's "token" is the address its push service gave it, with the
  // keys to write to it; the server's own key for browsers is kept once made.
  `
  ALTER TABLE push_devices DROP CONSTRAINT IF EXISTS push_devices_platform_check;
  ALTER TABLE push_devices ADD CONSTRAINT push_devices_platform_check CHECK (platform IN ('ios', 'android', 'web'));
  ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS web_keys jsonb;
  CREATE TABLE IF NOT EXISTS push_keys (
    id           text PRIMARY KEY,
    public_key   text NOT NULL,
    private_key  text NOT NULL,
    made_at      timestamptz NOT NULL DEFAULT now()
  );
  `,
  // ADR 0345: a freelancer's phone or browser too, by the sign-in on it (crew_sessions), so it's a staff account's or a
  // freelancer's and never both. The sign-ins aren't backed up, so it names one without a foreign key and is only sent
  // to while that sign-in counts. And a row for each day of a booking whose card went, so none goes twice.
  `
  ALTER TABLE push_devices ALTER COLUMN user_id DROP NOT NULL;
  ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS person_id text;
  ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS crew_session text;
  ALTER TABLE push_devices ADD CONSTRAINT push_devices_whose CHECK ((user_id IS NULL) <> (person_id IS NULL) AND (person_id IS NULL) = (crew_session IS NULL));
  CREATE INDEX IF NOT EXISTS push_devices_person ON push_devices (person_id) WHERE person_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS day_cards (
    id          text PRIMARY KEY,
    offer_id    text NOT NULL,
    person_id   text NOT NULL,
    day         date NOT NULL,
    state       text NOT NULL CHECK (state IN ('up', 'over', 'off')),
    card        jsonb NOT NULL,
    phones      integer NOT NULL DEFAULT 0,
    problem     text,
    sent_at     timestamptz NOT NULL DEFAULT now(),
    changed_at  timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS day_cards_up ON day_cards (state) WHERE state = 'up';
  CREATE INDEX IF NOT EXISTS day_cards_person ON day_cards (person_id, day);
  ALTER TABLE settings ADD COLUMN IF NOT EXISTS day_cards boolean;
  `,
  // ADR 0346: the live card. A phone whose app can draw one says so with `live`: on an iPhone the token Apple starts one
  // by, on Android just 'yes'. And a row for each card on each such phone, till it's taken down.
  `
  ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS live text;
  CREATE TABLE IF NOT EXISTS live_cards (
    card_id     text NOT NULL,
    token       text NOT NULL,
    platform    text NOT NULL CHECK (platform IN ('ios', 'android')),
    key_hash    text UNIQUE,
    live_token  text,
    until       timestamptz NOT NULL,
    PRIMARY KEY (card_id, token)
  );
  CREATE INDEX IF NOT EXISTS live_cards_until ON live_cards (until);
  `,
  // ADR 0363: how sending is going by each way of sending (the run of failures since the last that worked, and what was
  // said), for Admin › Status and the directors' bell; and a call that reached no phone through the service's own trouble
  // is tried again before its time: how often it has been, and when it's next due.
  `
  CREATE TABLE IF NOT EXISTS push_health (
    platform   text PRIMARY KEY,
    failures   integer NOT NULL DEFAULT 0,
    ok_at      timestamptz,
    failed_at  timestamptz,
    problem    text
  );
  ALTER TABLE day_cards ADD COLUMN IF NOT EXISTS tries integer NOT NULL DEFAULT 0;
  ALTER TABLE day_cards ADD COLUMN IF NOT EXISTS retry_at timestamptz;
  `,
  // A card that said it's off is looked at again while its day lasts, in case the job is put back (day-cards.ts): found by
  // its day, as the ones that are up are found by being up.
  `
  CREATE INDEX IF NOT EXISTS day_cards_off ON day_cards (day) WHERE state = 'off';
  `,
]

export const PUSH: Module = { versionTable: 'push_schema_version', migrations: MIGRATIONS }
