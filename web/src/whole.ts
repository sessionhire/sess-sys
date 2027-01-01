import { numberTyped } from '@sh/shared'

/**
 * A number box's text read as a whole number from `min` to `max`, or undefined. Number boxes keep what was typed, not a number,
 * so the box can be emptied to type another: a box held as a number turns empty into 0 and "2" typed after it into "02" (Colly,
 * 14 November 2026). The number is read when the form is sent, and a refusal says so on the box.
 *
 * Its own file, not required.ts: that one is in the page's first script, where the shared code must not run (noEval.ts).
 */
export function wholeIn(typed: string, min: number, max: number): number | undefined {
  if (!typed.trim()) return undefined
  const n = numberTyped(typed)
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined
}
