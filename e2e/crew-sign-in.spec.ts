import { expect, test } from './test.js'

/**
 * Freelancers signing in to their own page with a code (ADR 0312): the office's switch, the page it opens, the way to it
 * from the app's own sign-in, and where someone is signed in, on their page on Crew. The codes themselves are the server's
 * (server/test/crew-sign-in.test.ts), as no mailbox is connected here.
 */

test.afterEach(async ({ request }) => {
  await request.post('/api/sync/push', {
    data: { clientId: 'e2e-crew-sign-in', mutations: [{ id: `off-${Date.now()}`, name: 'links.signIn', args: { on: false }, createdAt: new Date().toISOString() }] },
  })
})

test('the office lets freelancers sign in, and signs one out everywhere', async ({ page, request }) => {
  await page.goto('/signin')
  await expect(page.getByText("isn't switched on")).toBeVisible()

  await page.goto('/#admin/company/crew-sign-in')
  const card = page.getByRole('region', { name: 'Freelancers signing in' })
  // The switch turns once the change is kept, a moment after the press: press it, then wait for it.
  const signIn = card.getByRole('switch', { name: /Let freelancers sign in with a code/ })
  await signIn.click()
  await expect(signIn).toBeChecked()
  await expect(card.getByRole('link', { name: /\/signin$/ })).toBeVisible()
  await expect(page.locator('.conn')).toHaveText('Up to date')

  // The page it opens: something that isn't an email is said beside the field, and kept.
  await page.goto('/signin')
  await page.getByLabel('Your email').fill('dara')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByRole('alert')).toContainText('look like an email')
  await expect(page.getByLabel('Your email')).toHaveValue('dara')
  await page.getByLabel('Your email').fill('dara@example.com')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByText(/can't send codes just now/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // Where someone is signed in, played here as nobody can be.
  const id = `signs-${Date.now().toString(36)}`
  await request.post('/api/sync/push', {
    data: { clientId: `e2e-${id}`, mutations: [{ id: `e2e-${id}`, name: 'person.upsert', args: { id, name: `Dara ${id}`, kind: 'freelancer', email: `${id}@example.com`, phone: null, skills: [], dayRateCents: null, notes: '' }, createdAt: new Date().toISOString() }] },
  })
  let devices = [{ device: 'Safari on iPhone', since: new Date().toISOString(), lastUsed: new Date().toISOString() }]
  await page.route(`**/api/people/${id}/crew-sign-ins`, (route) => route.fulfill({ json: { devices } }))
  await page.route(`**/api/people/${id}/crew-sign-out`, (route) => {
    devices = []
    return route.fulfill({ json: { ended: 1 } })
  })
  await page.goto(`/#crew/person/${id}/details`)
  const signedIn = page.getByRole('region', { name: 'Signed in to their page' })
  await expect(signedIn).toContainText('Safari on iPhone')
  // It signs them out of every phone they use: drawn as a loss before it's pressed, as its yes is (ADR 0239, 0381).
  await expect(signedIn.getByRole('button', { name: 'Sign out everywhere' })).toHaveClass(/\bdanger\b/)
  await signedIn.getByRole('button', { name: 'Sign out everywhere' }).click()
  await signedIn.getByRole('button', { name: 'Sign out everywhere' }).click()
  await expect(signedIn).toContainText('Not signed in anywhere')
})

test("the app's own sign-in shows freelancers the way to theirs, or to their page", async ({ page }) => {
  let crew: string | undefined = 'on'
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { auth: 'google', error: 'Sign in first.', crew } }))
  await page.route(/\/api\/sync\/(push|pull)/, (route) => route.fulfill({ status: 401, json: { error: 'Sign in first.' } }))
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Sign in as freelance crew' })).toHaveAttribute('href', '/signin')
  const google = page.getByRole('link', { name: 'Sign in as staff with Google' })
  await expect(google).toHaveClass(/primary/)
  // Signed in already: their page comes first and is the filled button, and Google is a plain one under it.
  crew = 'in'
  await page.reload()
  await expect(page.getByRole('link', { name: 'Open my page' })).toHaveAttribute('href', '/f/me')
  await expect(page.locator('.signin .button')).toHaveText(['Open my page', 'Sign in as staff with Google'])
  await expect(page.getByRole('link', { name: 'Open my page' })).toHaveClass(/primary/)
  await expect(google).not.toHaveClass(/primary/)
  crew = undefined
  await page.reload()
  await expect(page.getByRole('button', { name: /Google/ }).or(page.getByRole('link', { name: /Google/ }))).toBeVisible()
  await expect(page.getByText('Sign in as freelance crew')).toHaveCount(0)
})
