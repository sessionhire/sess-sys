import type { Module } from '../migrations.ts'

/**
 * Claude inside the app (ADR 0096): a row for each time Claude was asked,
 * for the monthly limit and Admin › Status. Only what it was and what it
 * cost are kept: not the words sent, not what came back, and not who
 * asked, so there is nothing of anyone's here to erase. Versioned on its
 * own (assistant_schema_version), backed up and exported like the rest.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS assistant_uses (
    id             bigserial PRIMARY KEY,
    at             timestamptz NOT NULL DEFAULT now(),
    kind           text NOT NULL,
    model          text NOT NULL,
    input_tokens   integer NOT NULL DEFAULT 0,
    output_tokens  integer NOT NULL DEFAULT 0,
    cost_cents     integer NOT NULL DEFAULT 0,
    ok             boolean NOT NULL DEFAULT true
  );
  CREATE INDEX IF NOT EXISTS assistant_uses_at ON assistant_uses (at);
  `,
  // Claude's to-do lists for the office and directors (ADR 0097): what it wrote and which were ticked done. Kept two
  // weeks, and all dropped when anyone is erased, since what it wrote can name people from a job's notes.
  `
  CREATE TABLE IF NOT EXISTS assistant_lists (
    id        bigserial PRIMARY KEY,
    made_at   timestamptz NOT NULL DEFAULT now(),
    how       text NOT NULL CHECK (how IN ('morning', 'asked')),
    summary   text NOT NULL DEFAULT '',
    items     jsonb NOT NULL DEFAULT '[]'
  );
  `,
  // The operations mailbox (ADR 0098). The connection: one row, its Google key locked as the calendar's is. Each thread
  // Claude read: what it was, the job it's about, and the lines Claude last drafted, so a quote nobody has changed since
  // is kept up to date. What it read (the subject, who from, the summary, what to ask, what it suggests) is kept apart
  // in mail_notes, which erasing anyone empties; the mail itself stays in Gmail, read again when the thread grows.
  `
  CREATE TABLE IF NOT EXISTS assistant_mailbox (
    id             text PRIMARY KEY,
    state          text NOT NULL CHECK (state IN ('off', 'on', 'reconnect')),
    account_email  text,
    account_sub    text,
    refresh_token  text,
    problem        text,
    connected_by   text,
    connected_at   timestamptz,
    read_after     timestamptz,
    looked_at      timestamptz
  );
  CREATE TABLE IF NOT EXISTS mail_threads (
    id             text PRIMARY KEY,
    project_id     text REFERENCES projects(id) ON DELETE SET NULL,
    kind           text NOT NULL CHECK (kind IN ('enquiry', 'job', 'other')),
    messages       integer NOT NULL DEFAULT 0,
    last_at        timestamptz NOT NULL,
    last_outside   boolean NOT NULL DEFAULT false,
    drafted_lines  jsonb,
    read_at        timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS mail_threads_project ON mail_threads (project_id);
  CREATE TABLE IF NOT EXISTS mail_notes (
    thread_id  text PRIMARY KEY REFERENCES mail_threads(id) ON DELETE CASCADE,
    subject    text NOT NULL DEFAULT '',
    sender     text NOT NULL DEFAULT '',
    summary    text NOT NULL DEFAULT '',
    questions  jsonb NOT NULL DEFAULT '[]',
    advice     jsonb
  );
  CREATE TABLE IF NOT EXISTS mail_seen (
    id         text PRIMARY KEY,
    thread_id  text NOT NULL,
    at         timestamptz NOT NULL DEFAULT now()
  );
  `,
  // What Google let the app do with the mailbox when it was connected (ADR 0101): read, and perhaps send. A connection
  // made before this, to read only, has none listed and can't send until it's connected again.
  `
  ALTER TABLE assistant_mailbox ADD COLUMN IF NOT EXISTS scopes text[] NOT NULL DEFAULT '{}';
  `,
  // A thread Claude couldn't read (ADR 0199): how many times in a row, at how many mails, and why, in words with no
  // names in them. After three tries it's set aside until new mail comes on it, so one thread can't hold the rest
  // back or be paid for every five minutes.
  `
  CREATE TABLE IF NOT EXISTS mail_failures (
    thread_id  text PRIMARY KEY,
    messages   integer NOT NULL DEFAULT 0,
    tries      integer NOT NULL DEFAULT 0,
    problem    text NOT NULL DEFAULT '',
    at         timestamptz NOT NULL DEFAULT now(),
    set_aside  boolean NOT NULL DEFAULT false
  );
  `,
  // Claude's log (ADR 0200): each time a thread was read, what Claude decided and why, what it made or changed, what it
  // cost, and any problem. Its subject, sender and reason can name anyone, so erasing anyone empties it, as mail_notes;
  // kept 90 days. No mail text.
  `
  CREATE TABLE IF NOT EXISTS mail_reads (
    id          bigserial PRIMARY KEY,
    at          timestamptz NOT NULL DEFAULT now(),
    thread_id   text NOT NULL,
    subject     text NOT NULL DEFAULT '',
    sender      text NOT NULL DEFAULT '',
    messages    integer NOT NULL DEFAULT 0,
    decision    text NOT NULL CHECK (decision IN ('enquiry', 'job', 'other', 'skipped', 'failed', 'set-aside')),
    project_id  text,
    reason      text NOT NULL DEFAULT '',
    did         jsonb NOT NULL DEFAULT '[]',
    cost_cents  integer NOT NULL DEFAULT 0,
    problem     text
  );
  CREATE INDEX IF NOT EXISTS mail_reads_at ON mail_reads (at);
  `,
  // Claude's questions go on the to-do list as tasks (ADR 0287): whether a thread's have been put there, so the ones asked
  // before that are listed once and one taken off the list by hand isn't put back.
  `
  ALTER TABLE mail_notes ADD COLUMN IF NOT EXISTS on_list boolean NOT NULL DEFAULT false;
  `,
  // A piece of Claude's work taken by one server at a time (work.ts): a thread being read ("mail:" and its id) or a
  // morning's list being made ("list:" and its day), held until a time, with the job a new enquiry's reading has made
  // so far. Two servers run side by side during a deploy. Nothing about anyone: ids only.
  `
  CREATE TABLE IF NOT EXISTS assistant_work (
    id      text PRIMARY KEY,
    holder  text NOT NULL,
    until   timestamptz NOT NULL,
    made    text
  );
  `,
]

export const ASSISTANT: Module = { versionTable: 'assistant_schema_version', migrations: MIGRATIONS }
