import type { Module } from '../migrations.ts'

/**
 * Phone notifications (ADR 0267): the iPhone apps that may be sent one, and the hand-overs each was sent for.
 *
 * - `push_devices`: one row a phone, by the token Apple gave the app for it, with the account signed in on it. A phone
 *   that someone else signs in on becomes theirs; Apple saying a token is no longer good takes its row away.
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
]

export const PUSH: Module = { versionTable: 'push_schema_version', migrations: MIGRATIONS }
