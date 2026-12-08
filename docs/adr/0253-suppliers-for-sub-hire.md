# ADR 0253: Suppliers, the first step of sub-hire

- **Status:** accepted
- **Date:** 8 December 2026
- **Asked for by:** Colly, who on 8 December picked sub-hire as a process from the gap analysis of 6 December (gap 4,
  A5 on the work list), in four steps with suppliers first: suppliers, orders to them, booking their kit in and out,
  and an overview.
- **Builds on:** kit on jobs and how many of a line are subhired from whom ([ADR 0014](0014-kit-on-jobs.md)), hired-in
  cost on the quote ([ADR 0089](0089-availability-subhire-and-margin-on-quotes.md)), dry hire stock
  ([ADR 0075](0075-dry-hire-stock-and-the-rack-designer.md)), a client's page
  ([ADR 0032](0032-venue-and-client-pages-and-their-documents.md)).

## Context

A job's kit line already says how many are subhired and, in a typed box, who from; the quote's cost side says the same;
a dry hire product names its supplier. Nothing kept who that supplier is: who to ring, where their warehouse is, what
we usually get from them. On 8 December the live app had 11 subhired kit lines, and only one named a supplier.

Colly said sub-hired kit usually comes to our warehouse first and goes out with our own. The later steps (an order to
the supplier, booking their kit in, out and back) all need the supplier's details, so they come first.

## Decision

1. **A supplier is the details behind a name.** Name, contacts (as a client's: name, role, mobile, email), the address
   their kit is collected from, their website, what we usually hire from them, and notes, in a table of a new module,
   `suppliers` (sub-hire, `subhire_schema_version`), so the steps that follow add to it without touching the
   warehouse's list. Commands `supplier.upsert` (whole, as `client.upsert`) and `supplier.remove`, both needing `kit`:
   whoever sub-hires on a job's kit.
2. **Jobs keep naming suppliers by name.** `kit_lines.supplier`, a quote line's `supplier` and a product's `supplier`
   stay as they are, so nothing kept changes and older apps carry on. Names match however they're spelled in case
   and spaces (`supplierKey`). One name is one supplier: a second of the same name is refused, saying which.
3. **The list is everyone we've hired from.** A name a job's subhired kit or a dry hire product gives, with no details
   yet, is listed too, as "Only a name so far", with its own page at `#stock/suppliers/~<name>` and **Add details**.
   So the one live name ("Murt") is there on the first day without bringing anything in.
4. **Renaming renames the jobs.** Changing a supplier's name renames it on every kit line and dry hire product that
   gives the old name. Adding details to a name-only supplier under another spelling says the name it had (`from`), so
   its jobs follow. Quotes already sent keep the name they were sent with.
5. **Taking one off the list takes only its details.** The jobs that name it keep the name, so it stays listed with
   only a name. It's under More, in the loss tone, and asks first.
6. **Where it is.** Stock › Suppliers, beside Vehicles and the purchase list, laid out as every list page (title and
   New supplier, find, sort and filter: jobs coming up, has details). A supplier's page has its details, the jobs we
   hired from them for (the latest first, with what came from them) and the dry hire products they hire us. Every
   "From" box on a job's kit, a quote's cost side and a product suggests from the list.
7. **Nothing contacts a supplier.** Orders to them come next, as a PDF to send yourself; emailing one from the app will
   sit behind a switch, off until launch.

## Consequences

- The download of everything and the backups take the new table with the rest; the history says "Saved the supplier …".
- A supplier's contacts are business contacts, sent to every signed-in device as a client's are.
- Step 2 (orders to suppliers) adds to the sub-hire module.
