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
  // The leaderboard (ADR 0227): who asked to be left off it, and a director's switch for the whole board, on unless turned off.
  `
  ALTER TABLE users ADD COLUMN IF NOT EXISTS off_board boolean;
  CREATE TABLE IF NOT EXISTS achievements_board (
    id   text PRIMARY KEY,
    off  boolean NOT NULL DEFAULT false
  );
  `,
  // The hidden games' boards (ADR 0236): each account's best score at each game, and when it was set.
  `
  CREATE TABLE IF NOT EXISTS game_scores (
    user_id  text NOT NULL,
    game     text NOT NULL,
    best     integer NOT NULL,
    at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, game)
  );
  `,
]

export const TROPHIES: Module = { versionTable: 'achievements_schema_version', migrations: MIGRATIONS }
