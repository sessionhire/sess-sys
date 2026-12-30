/**
 * A block of seats as it's drawn and counted (ADR 0347): rows a fixed depth apart, the front row on the block's own
 * floor, and each row behind a step higher where the block rises towards the back.
 */

/** How deep a row of seats is, front to back, in metres. */
export const SEAT_ROW = 0.9
/** How far apart seats are along a row. */
export const SEAT_ACROSS = 0.55
/** How high a seated person's eyes and ears are over the floor under them. */
export const SEATED_HEAD = 1.2

/** How many rows a block this deep has. */
export const seatRows = (depth: number) => Math.max(1, Math.floor(depth / SEAT_ROW))

/** How far the floor of a row is over the front row's: `rise` at the back row, in even steps. Rows count from 0 at the front. */
export const rowRise = (rise: number, rows: number, row: number) => (rise && rows > 1 ? (rise * Math.min(rows - 1, Math.max(0, row))) / (rows - 1) : 0)

/** The same for a place `along` of the way from the front edge of a block to its back, 0 to 1: the row that place is in. */
export function riseAt(rise: number, depth: number, along: number): number {
  const rows = seatRows(depth)
  return rowRise(rise, rows, Math.floor(along * rows))
}
