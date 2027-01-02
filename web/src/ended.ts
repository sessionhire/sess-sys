import { whenEnded } from './auth.ts'
import { forgetPlans } from './planShelf.ts'
import { client } from './sync.ts'
import { tabRole } from './tabs.ts'
import { forgetTyped } from './typed.ts'

/**
 * A sign-in ended on purpose takes this device's copy with it (ADR 0350): the server says so the next time the device
 * reaches it, and what it holds of the company's data goes, as it does when someone signs out themselves. What this
 * person did here that hasn't gone up is theirs and is kept: it goes once they sign in again.
 *
 * The tab doing the writing clears it (tabs.ts); another tab shows the sign-in page over what it loaded, and holds
 * nothing once it's closed or opened again.
 */
whenEnded(async () => {
  if (tabRole() !== 'writer' || !client.holdsCopy()) return
  // Loaded when wanted: these belong to screens, which mustn't be pulled in ahead of the shell that draws them.
  const [{ forgetCountDraft }, { forgetRecent }] = await Promise.all([import('./stock/Counts.tsx'), import('./recent.ts')])
  forgetCountDraft()
  forgetRecent()
  forgetTyped()
  await forgetPlans().catch(() => undefined)
  await client.forgetCopy()
})
