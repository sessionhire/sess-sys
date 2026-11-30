import type { Module } from '../migrations.ts'

/**
 * Achievements (ADR 0225): which of them each person has been shown, so an
 * unlock pops up once, on whichever device they're on, and never again. The
 * counts themselves are never kept: they're read from the history and the
 * bookings each time. A row names an account (`''` while the app runs with
 * no sign-in). Versioned on its own (achievements_schema_version).
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS achievements_seen (
    user_id  text NOT NULL,
    key      text NOT NULL,
    seen_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
  );
  `,
]

export const TROPHIES: Module = { versionTable: 'achievements_schema_version', migrations: MIGRATIONS }
