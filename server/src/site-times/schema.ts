import type { Module } from '../migrations.ts'

/**
 * Hours on site (ADR 0284): when each person booked on a job got there and left, a booking a day. Versioned on its own
 * (site_times_schema_version), after the bookings and the people it names.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS site_times (
    id          text PRIMARY KEY,
    offer_id    text NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    day         date NOT NULL,
    arrived     text CHECK (arrived IS NULL OR arrived ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    "left"      text CHECK ("left" IS NULL OR "left" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    by_person   text REFERENCES people(id),
    saved_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (offer_id, day)
  );
  CREATE INDEX IF NOT EXISTS site_times_offer ON site_times (offer_id);
  `,
]

export const SITE_TIMES: Module = { versionTable: 'site_times_schema_version', migrations: MIGRATIONS }
