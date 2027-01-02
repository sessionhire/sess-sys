# ADR 0367: After a fresh start, the stored files wait as long as the backup made first

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing "All of reliability" from the audit of 1 January 2027 (finding 20).
- **Amends:** [ADR 0019](0019-made-up-data-and-starting-fresh.md) (starting fresh) and
  [ADR 0029](0029-documents.md) (documents: "Starting fresh puts every document's file on the list before it deletes the
  rest"), which had the files go at once.
- **Builds on:** [ADR 0004](0004-backups.md) (backups, kept 35 days and then one a month for a year).

## Context

Start fresh makes a backup first, where backups are set up, and its card said "A backup is made first, so it can be put
back if need be." A backup holds the details and not the files: people's documents and photos, venues' plans, products'
and jobs' photos and vehicles' papers are in the storage, which the backup doesn't copy (ADR 0029). Start fresh put every
one of those files on the list to delete at once, and the server deleted them straight after. Putting that backup back
would have brought back every record with none of its files.

## Decision

1. **With a backup made first, the files wait 35 days**, which is how long that backup is kept. They go on the list to
   delete as before, each due 35 days on. A file already due sooner keeps its time.
2. **With backups off, they go at once**, as before: nothing could put the details back, and the card has always said it
   can't be undone.
3. **The card says which.** With backups: "A backup is made first, so it can be put back if need be. Documents, plans and
   photos aren't in a backup, so they're kept for 35 days, as long as that backup is, and then deleted." Without: "Backups
   are off, so it can't be undone. Download everything first, above, to keep a copy of the details. Documents, plans and
   photos aren't in that download, and are deleted straight away."
4. **One number.** The 35 days is the backups' own (`BACKUP_KEPT_DAYS`), so the two can't drift apart.

## Consequences

- The backup made before a fresh start, put back within its 35 days, finds its files. The list of files to delete is in
  that backup as it stood before, so the restored copy doesn't delete them.
- The storage holds the cleared files for 35 days, made-up ones too. They are small beside a year of real ones.
- Someone whose details were cleared by a fresh start has their files in the storage for the same 35 days their details
  are in the backups ([ADR 0027](0027-erasing-a-person-on-request.md) already says backups age out that way).
- The monthly backups kept for a year outlast the files, as they outlast any file removed since: a record put back from
  one says its file isn't in the storage any more and to send it again (ADR 0029).
