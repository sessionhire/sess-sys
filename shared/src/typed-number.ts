/**
 * A number that isn't money, as people type it into a box: how many, a weight, a length, a percentage (ADR 0354). The
 * app writes thousands with a comma ("from 1 to 10,000", "1,240 kg"), so a comma with three digits after it splits
 * thousands here as it does in a price (ADR 0023): "1,000" is a thousand and "12,500" twelve and a half thousand. Read
 * as a decimal point, a tonne of truss typed the way the app writes it was kept as one kilo, and a thousand of
 * something on a quote as one (audit, 1 January 2027, finding 4). Any other comma is still a decimal point, as people
 * with that habit type it: "1,5" is one and a half, "0,125" an eighth.
 *
 * Money has its own reader, `parseEuro`, which also takes a euro sign, spaces and a dot between thousands.
 */

/** Thousands split by commas, with or without a decimal point after them: "1,000", "12,500", "1,250,000", "1,250.5". */
const THOUSANDS = /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/

/**
 * What was typed, as a number: the commas that split thousands taken out, and any other comma read as a decimal point.
 * Not a number (NaN) for anything else, which each box refuses in its own words; nothing typed is 0, as `Number` has it,
 * so a box that allows being left empty looks for that first.
 */
export function numberTyped(text: string): number {
  const t = text.trim()
  return Number(THOUSANDS.test(t) ? t.replaceAll(',', '') : t.replace(',', '.'))
}
