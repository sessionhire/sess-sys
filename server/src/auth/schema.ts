import type { Db } from '../db.ts'
import { runMigrations, type Module } from '../migrations.ts'

/**
 * Staff accounts and their sessions. Versioned on their own
 * (auth_schema_version), like the crew tables.
 *
 * A session row keeps a hash of the cookie's secret, never the secret
 * itself, so a copy of the database can't be used to sign in. Sessions are
 * not in the export for the same reason; accounts are.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS users (
    id              text PRIMARY KEY,
    google_sub      text NOT NULL UNIQUE,
    email           text NOT NULL,
    name            text NOT NULL,
    picture         text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    last_sign_in_at timestamptz NOT NULL DEFAULT now(),
    disabled        boolean NOT NULL DEFAULT false
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id           text PRIMARY KEY,
    user_id      text NOT NULL REFERENCES users(id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    user_agent   text NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
  `,
  // The screen the app opens on for each person (ADR 0122): null is Home, the default.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS start_screen text;`,
  // The company's Google accounts beside the app's staff (ADR 0221): a director connects once, letting the app read the
  // Workspace's list of accounts. One row, its key locked as the calendar's and the mailbox's are. The list itself is read
  // from Google each time it's looked at and never kept.
  `
  CREATE TABLE IF NOT EXISTS company_accounts_link (
    id             text PRIMARY KEY,
    state          text NOT NULL CHECK (state IN ('off', 'on', 'reconnect')),
    account_email  text,
    account_sub    text,
    refresh_token  text,
    problem        text,
    connected_by   text,
    connected_at   timestamptz
  );
  `,
  // Accounts let in as staff on Crew rather than by the company's Workspace (ADR 0226): their sessions hold only while
  // someone on Crew is staff with that address, so archiving them, making them a freelancer or taking it off signs them out.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS outside boolean NOT NULL DEFAULT false;`,
  // Sign-ins ended on purpose (ADR 0350), by what the server keeps of their cookie: so a device that comes back with one
  // can be told its sign-in was ended, apart from one that only ran out. Kept as long as a cookie can last.
  `
  CREATE TABLE IF NOT EXISTS ended_sessions (
    id        text PRIMARY KEY,
    ended_at  timestamptz NOT NULL DEFAULT now()
  );
  `,
]

export const AUTH: Module = { versionTable: 'auth_schema_version', migrations: MIGRATIONS }

export function migrateAuth(db: Db, upTo?: number) {
  return runMigrations(db, AUTH, upTo)
}
