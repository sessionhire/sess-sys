# ADR 0375: A client's second request for changes is kept beside the first

- **Status:** accepted
- **Date:** 2 January 2027
- **Asked for by:** Colly, 2 January 2027: "You can continue working through that list", the audit of 1 January 2027
  (finding 31).
- **Amends:** [ADR 0121](0121-the-client-accepts-a-quote-online.md) (the client's page for a quote) and the request
  for changes added to it on 14 December 2026 (version 1.379.0).

## Context

A client can ask for changes on their quote's link: what they want changed, and their name. It is kept on that
version, shown on the Quote tab, and To do has "Amend the quote" until a new version goes to them. Once they had
asked, the page offered **Ask for more changes**. Sending that replaced the first request: on their page, on the Quote
tab and on To do. The history kept that someone had asked, without the words. So a client who wrote "take the second
screen off" in the morning and "and move the get-in" in the afternoon left the office with only the afternoon's, and
nothing to say a first request had ever been made.

## Decision

1. **More, not instead.** Each request is kept on the version with who asked and when. The newest is still the one
   named on To do's line; the earlier ones are kept beside it, oldest first.
2. **Everyone reads all of them.** The client's page lists what was asked, numbered, with each name and time. The Quote
   tab does the same for the office. To do's line says how many times and gives each in the client's words, shortened
   to fit.
3. **The form says so before it is sent.** Once something has been asked, the hint under the box says the new request
   is added to what they have asked already.
4. **The history keeps the words.** The entry for a request ends with what was asked, shortened, so the job's history
   reads on its own. It is an entry about a quote, so it is shown to the roles that are sent quotes, as before.
5. **There is a most.** A version keeps twenty requests. Past that the page asks the client to ring or email with this
   one, so it isn't lost, and nothing already kept is dropped.

## Consequences

- One new column on a quote, holding the earlier requests. The names in it are a client contact's, so it is on the
  list of places a contact's details are kept, with the newest request's.
- A new version of the quote starts clean, as before: the requests belong to the version they were made on.

## Left out

- Letting the office tick each request off. The answer to a request is a new version, which is already how they are
  closed.
