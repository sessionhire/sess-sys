# ADR 0245: Kit that brings its accessories

- **Status:** accepted
- **Date:** 7 December 2026
- **Asked for by:** Colly, who on 7 December said to start on item A4 of the gap analysis of 6 December, and chose that
  each accessory says for itself whether it is included or charged.
- **Builds on:** the stock list ([ADR 0013](0013-warehouse-catalogue.md)), packages as a shortcut for their kit
  ([ADR 0116](0116-a-package-is-a-shortcut-for-its-kit.md)) and kit from the quote
  ([ADR 0102](0102-a-job-from-a-past-quote.md)).

## Context

A speaker goes out with a stand, a cable and a cover. Nothing in the app knew that, so each was added to a quote by
hand, and the ones forgotten were found at the pick list, where the warehouse now adds them (kit added at the pick
list, 3 December). The hire systems the office knows add a product's accessories with it. Packages are close but
different: a package is a set someone picks by name; an accessory belongs to one product and should come however that
product is added.

## Decision

1. **A product has accessories**: other products, each with how many go with one of it, whether it always comes or is
   only offered, and whether it is included in the product's price or charged at its own price from the price list.
   Included and always coming are the defaults. Up to 20, each once, never the product itself. They are kept on the
   product (`models.accessories`) and changed as one list from an Accessories card on its page, by whoever runs the
   stock. A product's page also says which products it goes out with.
2. **Put on a quote, the product brings the ones that always come**, as lines under its own, the way a package's kit
   is listed (ADR 0116): folded on screen, printed under it on paper. An included one is at nothing and reads
   "Included"; a charged one is at its price-list price, or asks for one where it has none. The product's line shows
   what it and its charged accessories come to.
3. **How many follows the product.** Each accessory line remembers how many go with one (`accessory` on the line).
   Change four speakers to six and the stands go from four to six, unless someone changed the stands by hand, in which
   case theirs stands. Removing the product's line removes them, and Undo brings them back.
4. **The rest are named under the line, each a press to add**: the ones that are only offered, and any that always come
   but aren't under the line (taken off, or the line was there before the product had accessories). So a quote written
   before today still says what its kit goes out with.
5. **Accessories are kit of their own.** Unlike what's built into a rack, which travels inside it, an accessory is
   picked and counted, so the quote's kit check, the job's kit list and the pick list all want it.
6. **One level.** An accessory's own accessories don't follow it, so nothing can go round in a circle and a line never
   brings more than its product's list.
7. **A product that leaves the stock list** (removed, marked as a mistake) leaves every list it was on. Combined into
   another, the kept one takes its place, and takes its accessories where it had none.

## Consequences

- Stock migration: `models.accessories`. No change to quotes' storage: a line's `accessory` is one more optional field.
- A phone on the version before this saves a draft without the new field, so an accessory line it touches reads as
  something built into its product until it's added again. The app updates itself, so this is a matter of minutes.
- Starting a quote from a past gig brings an accessory as a line of its own, priced from the price list.

## Step 2, 7 December 2026: everywhere kit is added

On Colly's "Proceed", the same list follows a product wherever else kit is added.

1. **Add kit on a job's Kit tab** lists what goes with the product chosen under "Goes with it", a tick each: the ones
   that always come start ticked (the default is that they come), the ones that are only offered start unticked. How
   many shows beside each and follows How many of the product. Ticked ones are added for the same days, onto a line
   already there for those days as the product is. A kit line doesn't remember what it came with: once added it is kit
   like any other, changed and removed on its own.
2. **Add kit at the pick list** does the same. Each is a line of its own, as kit added there is, its note saying the
   reason typed or, with none, "goes with" and the product, so the office sees why it's new on the job. A scanned item
   that isn't on the kit is added alone: what was scanned is what is in the picker's hand.
3. **A package brings what its products go out with** (`accessoriesWith`): the accessories that always come, each
   product once with how many in all, leaving out any product the package holds itself, since whoever built it chose
   how many. On a quote they are lines under the package with the rest, included unless a product charges for one, in
   which case it is charged on top of the package. On the kit list they are added with the package's kit, and the form
   says which before it's pressed. Offered accessories aren't brought by a package; the product's own line on a quote
   still names them.

## Step 3, 7 December 2026: a starter list from past quotes

On Colly's "go with step 3". Current RMS's quotes hold 661 accessory lines, each under the product it went out with,
and the server keeps a copy (ADR 0078). They are the nearest thing to a list of what goes with what, but a thin one: the
commonest pair (a speaker and its stand) is on 17 of the speaker's 448 quotes, because most quotes there listed stands
as lines of their own. So the history is evidence to offer, not a rule to load.

1. **The server reads its copy for pairs**: an accessory line and the product line it is under, both matched to the
   stock list by their id in Current RMS, then by name or another name they go by (`accessoryIdeas`). Anything not on
   the stock list says nothing. A pair seen on fewer than two quotes is left out.
2. **Each suggestion is set as the history reads**: how many for each one is the count most often written, at least
   one; it always comes where it was on at least half of the product's quotes and is offered otherwise; it's charged
   where most of those quotes charged for it. No price leaves the server, only that it was charged.
3. **The office answers each one**: Add puts it on the product's list as suggested, to change there afterwards; Not an
   accessory keeps the answer on the server (`rms_accessories_dropped`), so it isn't suggested again, with Undo beside
   it. Nothing is added on its own, unlike the starter packages (ADR 0117), which were a list Colly had read first.
4. **In two places**: on the product's own Accessories card, for whoever is on that product; and on Stock › Packages,
   every product's in one list, for going through the lot once. Neither is a notice on a main view: both say nothing
   with nothing to suggest, with no signal, or to a role that doesn't run the stock.

## Step 4, 7 December 2026: swapping a product, and what usually goes with it

On Colly's "Go with step 4".

1. **Swap product, on a product's own line of a quote.** The open line has it beside Product page; it asks for the
   other product in the picker Add kit uses. The line keeps what was decided for the job (how many, its days, its
   discount, its group where someone named one) and takes what belongs to the product (its name, its price and rule
   from the price list). What came with the old product goes (its accessories, what was built into a rack) and what
   comes with the new one takes its place, as if it had been added afresh. Hired-in counts, supplier and cost were the
   old product's, so they are cleared. Undo, beside the line, puts everything back as it was. Lines inside a package or
   a screen aren't swapped this way: they belong to their set.
2. **Usually with it, under a product's line.** Read from the app's own quotes (`usuallyWith`): every other job's
   quote that counts, the newest that isn't a draft. Another product is named where it was on at least three of the
   quotes this product was on and at least two in three of them; how many is what was most often quoted for each one
   of the product. Up to three, each a press to add as a line of its own at its price. Not offered: what is on this
   quote already, the product's own accessories (offered by the line above), and anything for a product that has been
   on fewer than four quotes, where there is no habit to read.
3. **Why not make these accessories too.** An accessory is the office's decision about a product and follows it onto
   kit lists and the pick list. What usually goes with it is only what quotes have tended to hold; it stays an offer on
   the quote, costs nothing to keep, and changes as quoting does.

## Consequences

- No storage changes in step 4: the swap is the draft's own lines changing, and the offers are sums over quotes the
  device already holds.
- Until the app has its own quotes to go by, Usually with it says nothing. The past quotes in Current RMS aren't read
  for it: they are on the server, not on every device, and step 3 already offers their accessory lines.

