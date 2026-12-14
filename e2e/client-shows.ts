import type { Locator } from '@playwright/test'

/**
 * Shows the client every line and its price each (ADR 0295), as every quote printed before the choice: a job's first quote
 * shows each group's total alone until the office turns these on, on the draft's Client side.
 */
export async function showEveryLine(draft: Locator) {
  const shows = draft.getByRole('group', { name: 'What the client sees' })
  await shows.getByRole('switch', { name: /^Line items/ }).check()
  await shows.getByRole('switch', { name: /^Price each/ }).check()
}
