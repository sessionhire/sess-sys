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
 * The switch is the `phone_push` column on the settings' "push" row. Versioned on its own (push_schema_version),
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
]

export const PUSH: Module = { versionTable: 'push_schema_version', migrations: MIGRATIONS }
