# ADR 0279: A run of labels remembers what it printed, and "sent" is checked against the printer

- **Status:** accepted
- **Date:** 12 December 2026
- **Asked for by:** Colly, 12 December 2026: "Work through all 7", of the steps the labelling review of that day
  offered. This is step 2, "know what printed".
- **Builds on:** [ADR 0015](0015-printing-labels.md) (numbers set aside a run at a time),
  [ADR 0178](0178-printing-on-the-zebra-zt411.md) (the label printer's own language) and
  [ADR 0191](0191-the-label-printer-over-the-internet.md) (the printer connects out to the app).

## Context

The review found two ways a day of labelling goes wrong without anyone seeing it.

A run knew which numbers it had set aside and how many were on items, but not which had been printed. Its From box
always opened on the first number. After a jam at label 40 of 100, the natural retry printed 1 to 100 again, and the
warehouse held two labels for each of 39 numbers. Two labels with one number, on two items, is the one mistake labelling
can't take back.

And a printer whose plug was pulled, or whose Wi-Fi dropped, said nothing as it went. Its connection could look open to
the server for a long while, its last "Ready" stayed on show, and labels written to that dead connection were called
sent.

## Decision

1. **A run keeps how far it has been printed.** `labelRun.printed` is how many of its labels, counted from the first,
   have gone to a printer or into a file for one. The command `labels.printed { id, upTo }` only ever moves it further,
   so two phones printing parts of a run can't set it back. It is kept by the server (`label_runs.printed_to`) and
   synced like the rest of the run, so every device sees it.
2. **Every way of printing a run says so.** The label printer over the internet, through Browser Print and over the
   Wi-Fi; the file downloaded for it; the device's own print dialog; and the spreadsheet for a label maker, which counts
   as the whole run. A send that fails part way says how far it got, so the run carries on from there.
3. **From opens on the next label not printed.** How many opens on what's left. As labels are printed, here or on another
   phone, the boxes move on. The run's facts say "Printed: 40, as far as SH-000140".
4. **Printing a number again is asked about first.** A range that takes in numbers printed already says which, says why
   it matters, and holds Print until "Print them again, to replace labels that spoilt" is ticked. A tick rather than a
   dialog: it sits where the range is chosen, and replacing a spoilt label is ordinary work, not an alarm.
5. **A printer that doesn't answer isn't called ready.** The server's regular ask (every minute) that goes unanswered
   takes "Ready" away; two running, and the connection is let go, so every screen says "Not connected". The printer
   connects again by itself when it's back. The printer's own pings aren't relied on: nothing here has seen whether a
   ZD421 answers the server's pings, and a wrong guess would drop a healthy printer every minute.
6. **Nothing is sent to a printer that says nothing.** Before labels go, a printer that hasn't answered in the last 20
   seconds is asked how it is. No answer: nothing is sent, the person is told, and the connection is let go.
7. **The printer's own count says the labels came out.** Its status now carries `odometer.total_label_count`, every
   label it has printed in its life. After labels are sent over the internet the screen asks every few seconds and says
   how many have come out, then "The printer says all 30 labels came out", or, if the count stops short, how many did
   and to check the printer.

## Consequences

- A run from before this reads as not printed, whatever was printed from it. Its first print opens at its first number
  as before.
- "Printed" means sent to a printer or made into a file, not seen on a label. Labels sent and then lost in a jam leave
  the run further on than the roll: the person reprints those with the tick. That errs towards a missing label, which
  is seen at once, and away from a duplicate, which isn't.
- The count of labels out is the printer's whole count, so labels someone else prints at the same moment are counted
  too. It is a check on "sent", not a ledger.
- Over Browser Print and over the Wi-Fi the printer's count isn't read yet. The Wi-Fi way can read it (the same
  connection carries answers back), which is step 3.
- Not yet tried on a real printer: that the ZD421 answers `odometer.total_label_count`. If it doesn't, the count is
  left out and the screen says "sent" as before.
