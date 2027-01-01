# ADR 0358: A change, or a live line, comes from the app's own pages

- **Status:** accepted
- **Date:** 1 January 2027
- **Asked for by:** Colly, 1 January 2027, choosing what to fix next from the audit of 1 January 2027 (finding 10).
- **Builds on:** ADR 0105 (limits on the ways in), ADR 0312 (freelancers sign in with a code, which already asked this of its own
  forms).

## Context

Every change to the app's data is sent by one of Session Hire's own pages: the app, a freelancer's page, a client's quote, the
Apply form. A few systems send to it as well and are let in by a key of their own: a venue's feed, the label printers and their
relay, the vehicle trackers, the WhatsApp hook and a phone's Lock Screen card. Browsers say with each request which site the page
that sent it belongs to, so the server can hold every route to that in one place, whatever the route's author thought of.

## Decision

1. **A request that changes something, or opens a live line, is taken from the app's own pages only.** The server reads what the
   browser says about where the request came from (`Sec-Fetch-Site`, and the `Origin` header where that is absent) before anything
   else looks at it, sign-in included.
2. **One rule, in one place** (`fromAnotherSite` in `server/src/http.ts`, asked once in `server/src/app.ts`), so a new route is
   covered without its author thinking of it.
3. **Systems let in by their own key say so on their route** (`config.anySite`). They carry no sign-in, and each is checked by its
   key as before.
4. **Reading is untouched**: a link opened from an email, a calendar feed, a file, the QR code in a vehicle.
5. **Anything else is told plainly**: "That came from a page that isn't Session Hire's, so nothing was changed. Open Session Hire
   and do it there." Nothing is changed, and the server's log notes it.

## Consequences

- The phone apps are unaffected: they show the app from its own address.
- Programs that aren't browsers (the printers' relay, the trackers, Google's and Meta's servers) are unaffected: they say nothing
  about a page, and are checked by their keys.
- A tool of ours that posts to the app from another address in a browser would be turned away, and would need its route marked.
  There is none today.
- If the app's address changes, nothing here changes: "its own pages" is whatever address it is served from.
