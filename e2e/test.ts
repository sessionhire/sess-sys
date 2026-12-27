import { test as base } from '@playwright/test'

export * from '@playwright/test'

/**
 * Playwright's own `test`, which also closes every window a test opened for itself with `browser.newContext()`. Playwright
 * closes only the one it gives, and the tests share one browser, so the rest stayed open and live, 3D and all, over a
 * hundred of them by the end of a run, and the last tests went slow enough to fail. Every test file takes `test` from here.
 */
export const test = base.extend<{ windows: void }>({
  windows: [
    async ({ browser }, use) => {
      await use()
      await Promise.all(browser.contexts().map((c) => c.close()))
    },
    { auto: true },
  ],
})
