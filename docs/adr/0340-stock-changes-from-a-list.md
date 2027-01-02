# ADR 0340: Stock changes from a list

- **Status:** accepted; the card says its columns and the five words for Change at rest, gives an empty sheet and takes pasted rows, by [ADR 0384](0384-a-3d-plans-page-in-cards-and-a-freelancers-data-in-words.md)
- **Date:** 28 December 2026
- **Asked for by:** Colly, 28 December 2026, before the first stock take: shown a page of suggested changes to the stock
  list (products typed in twice, entries that were never stock, what gets a label each and what is counted), "Go with
  all those suggestions".
- **Builds on:** [ADR 0204](0204-replacement-values-from-a-list.md) (values from a list),
  [ADR 0231](0231-combining-products-typed-in-twice.md) (combining products) and [ADR 0195](0195-codes-that-say-what-something-is.md) (product numbers).

## Context

Getting the list ready to count and label means well over a hundred small decisions: this product is that one, this was
only a test, these get a label each. Each can be made on a product's page, a few presses at a time, which is slow, and a
slip combines two products for good. The decisions are better made in one go, on a list, by someone looking at the whole.
What was missing was a way to bring the answers in.

## Decision

Admin › Data has **Stock changes from a list**, for those who may combine products (office and directors).

- It takes a sheet saved as CSV with the columns Number, Product, Change, Into number and Into. A change is one of:
  Combine into, Take out, Own label, Counted or Department.
- **A product is matched by its number and its name together.** Combining and taking out can't be undone, a number alone
  is one wrong digit from another product, and a name alone can be two (a 5 m and a 10 m cable). A row where they don't
  agree is left alone and says what the number is here now.
- Every change shows before any is made, and so does every row that can't be done, with why: different lengths, numbered
  items on something to be counted, kit on a job. Nothing is guessed.
- One press and one question make them all, combining first. Each is the same command the product's own page sends, with
  the same checks on the server and the same line in the history. There is no new command.
- The sheet can be chosen again. What's done is counted as "already as the list says", so if the phone goes flat halfway the
  same file finishes the job.
- A case to be counted stops being marked a case, and the row says so, as a case always has its own number.

## Consequences

- A round of tidying is agreed in a sheet and made in a minute, by a person who has seen every line.
- Combined and removed products still can't be brought back in one go; the question says how many of the changes those are.
- A sheet can't rename a product, change a count or add one. Those stay on the product's page, in a count and in the import.
