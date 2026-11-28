import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test'

/** Past this, catching up was slow enough to say why: it takes about a tenth of a second, and two more when the first try fails. */
const SLOW_MS = 3000

/** What the page notes for itself from the moment it's asked to: when it heard the signal was back, and the longest it went without running at all. */
type Account = { heard?: number; longest: number; last: number }

/**
 * The signal comes back and the page catches up: the bar says "Up to date".
 *
 * That takes about a tenth of a second. It is given 20 all the same, as the older tests of this give it: on 28 November
 * 2026 main's run failed in the item log test with the bar still saying "No signal" after five, the page having answered
 * the test once in that time where it answers nine times, and nothing was kept to say what it was doing. So that the
 * next time isn't a guess, the page keeps an account from here on (when it heard the signal was back, and the longest it
 * went without running at all) and the test notes each request that fails. A catch-up that never comes says all three in
 * its failure; one that comes, but slowly, says them on the run's output and passes.
 */
export async function signalBack(context: BrowserContext, page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { signalBack?: Account; signalBackWatched?: true }
    w.signalBack = { longest: 0, last: Date.now() }
    if (w.signalBackWatched) return
    w.signalBackWatched = true
    addEventListener('online', () => w.signalBack && (w.signalBack.heard ??= Date.now()))
    setInterval(() => {
      const account = w.signalBack
      if (!account) return
      const now = Date.now()
      account.longest = Math.max(account.longest, now - account.last)
      account.last = now
    }, 50)
  })
  const failed: string[] = []
  const note = (r: Request) => void failed.push(`${r.method()} ${new URL(r.url()).pathname} (${r.failure()?.errorText ?? 'failed'})`)
  page.on('requestfailed', note)
  const started = Date.now()
  await context.setOffline(false)
  const gaveUp = await expect(page.locator('.conn'))
    .toHaveText('Up to date', { timeout: 20_000 })
    .then(
      () => undefined,
      (err: Error) => err
    )
  page.off('requestfailed', note)
  const took = Date.now() - started
  if (!gaveUp && took < SLOW_MS) return

  // What the page says for itself, if it will answer at all.
  const account = await Promise.race([
    page.evaluate(() => (window as unknown as { signalBack?: Account }).signalBack),
    new Promise<undefined>((done) => setTimeout(done, 2000)),
  ]).catch(() => undefined)
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
  const said = [
    `That was ${seconds(took)} after the signal was given back.`,
    account
      ? `The page ${account.heard === undefined ? 'never heard it was back' : `heard it was back ${seconds(Math.max(0, account.heard - started))} in`}, and the longest it went without running was ${seconds(account.longest)}.`
      : 'The page did not answer when asked what it had seen.',
    failed.length ? `Requests that failed since: ${failed.join('; ')}.` : 'No request failed since.',
  ].join(' ')
  if (gaveUp) {
    gaveUp.message += `\n\n${said}`
    throw gaveUp
  }
  console.warn(`Slow to catch up once the signal was back, though it did (${test.info().title}). ${said}`)
}
