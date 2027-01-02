import { expect, test, type APIRequestContext, type Locator, type Page } from './test.js'
import { keepsAtLargerText } from './larger-text.ts'

/**
 * Ways of getting a venue in, and what it looks like (ADR 0337), end to end: its rooms scanned with an iPhone (its scanner
 * stood in for here) and kept until they're sent, the way that suits picked, and a 360 photo and a splat put on the plan and
 * opened by the office and by the crew. Uses the made-up data (ADR 0019).
 */

const fresh = { data: { confirm: 'delete everything' } }
test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

type Row = { entity: string; id: string; data: Record<string, string> }
const rows = async (request: APIRequestContext) => ((await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Row[] }).changes
/** The venue on Dara's booking, and the way to that call sheet. */
async function booking(request: APIRequestContext) {
  const all = await rows(request)
  const find = (entity: string, is: (d: Row['data'], id: string) => boolean) => all.findLast((c) => c.entity === entity && !!c.data && is(c.data, c.id))!
  const dara = find('person', (d) => d.name === 'Dara Quinn')
  const booked = find('offer', (d) => d.personId === dara.id && (d.status === 'confirmed' || d.status === 'accepted'))
  const call = find('crewCall', (_, id) => id === booked.data.callId)
  const phase = find('phase', (_, id) => id === call.data.phaseId)
  const venueId = phase?.data.venueId ?? find('project', (_, id) => id === call.data.projectId).data.venueId!
  return { venueId, name: find('venue', (_, id) => id === venueId).data.name!, sheet: `/f/${dara.data.linkToken}/sheet/${call.id}` }
}

/** A room 8 m by 6 m by 3 m with a door in it, as the phone tells it. */
const stood = (x: number, y: number, z: number, deg = 0) => {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0, 0, -Math.sin(a), 0, Math.cos(a), 0, x, y, z, 1]
}
const ROOM = {
  format: 'sessionhire/rooms',
  version: 1,
  rooms: 1,
  surfaces: [
    { is: 'wall', size: [8, 3, 0], at: stood(0, 1.5, -3), story: 0 },
    { is: 'wall', size: [8, 3, 0], at: stood(0, 1.5, 3), story: 0 },
    { is: 'wall', size: [6, 3, 0], at: stood(-4, 1.5, 0, 90), story: 0 },
    { is: 'wall', size: [6, 3, 0], at: stood(4, 1.5, 0, 90), story: 0 },
    { is: 'door', size: [1.8, 2.1, 0], at: stood(2, 1.05, -3), story: 0 },
  ],
  objects: [{ is: 'table', size: [1.6, 0.75, 0.8], at: stood(0, 0.375, 0), story: 0 }],
}

/** Makes the page the iPhone app's, with a scanner that finds that room. */
const anIPhone = (page: Page) =>
  page.addInitScript((room) => {
    const w = window as unknown as Record<string, unknown>
    const text = JSON.stringify(room)
    w.webkit = { messageHandlers: { bridge: { postMessage: () => undefined } } }
    w.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
      PluginHeaders: [{ name: 'VenueScan', methods: ['ways', 'scan', 'read', 'done'].map((name) => ({ name, rtype: 'promise' })) }],
      nativePromise: async (plugin: string, method: string, o: { at: number; length: number }) => {
        if (plugin !== 'VenueScan') return {}
        if (method === 'ways') return { rooms: true, several: true, shape: true }
        if (method === 'scan') return { bytes: text.length, rooms: 1 }
        if (method === 'read') return { data: btoa(text.slice(o.at, o.at + o.length)) }
        return {}
      },
    }
  }, ROOM)

/** The same room as a splat: a floor and four walls of small coloured discs, y down as the apps write them. */
function splat() {
  const at: [number, number, number, number[]][] = []
  for (let x = -4; x <= 4; x += 0.1) for (let z = -3; z <= 3; z += 0.1) at.push([x, 0, z, (Math.floor(x + 8) + Math.floor(z + 8)) % 2 ? [150, 110, 70] : [110, 76, 44]])
  for (let y = 0; y <= 3; y += 0.1) {
    for (let x = -4; x <= 4; x += 0.1) at.push([x, y, -3, [180, 40, 40]], [x, y, 3, [200, 190, 170]])
    for (let z = -3; z <= 3; z += 0.1) at.push([-4, y, z, [60, 110, 160]], [4, y, z, [60, 140, 90]])
  }
  const bytes = Buffer.alloc(at.length * 32)
  at.forEach(([x, y, z, paint], i) => {
    ;[x, -y, z, 0.07, 0.07, 0.07].forEach((n, k) => bytes.writeFloatLE(n, i * 32 + k * 4))
    ;[...paint, 255, 255, 128, 128, 128].forEach((n, k) => (bytes[i * 32 + 24 + k] = n))
  })
  return bytes
}
/** A whole 360 photo, with each way named in it. */
const photo = async (page: Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 2048, height: 1024 })
      const g = c.getContext('2d')!
      ;['#345', '#543', '#354', '#435'].forEach((fill, i) => {
        g.fillStyle = fill
        g.fillRect(i * 512, 0, 512, 1024)
        g.fillStyle = '#fff'
        g.font = '90px sans-serif'
        g.fillText(['Behind', 'Left', 'Ahead', 'Right'][i]!, i * 512 + 100, 540)
      })
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]!
    }),
    'base64'
  )

async function documentsOf(page: Page, name: string) {
  await page.goto('/#jobs/venues')
  await expect(page.getByRole('status').first()).toHaveText('Up to date')
  await page.getByRole('link', { name: new RegExp(`^${name}`) }).click()
  await page.getByRole('tab', { name: 'Documents' }).click()
  return page.getByRole('region', { name: 'Documents' })
}
const shot = async (page: Page, name: string, of?: Locator) => {
  if (!process.env.SHOTS) return
  await of?.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${process.env.SHOTS}/looks-${name}.png` })
}
/** How many different colours are on it: one means nothing was drawn. */
const colours = async (canvas: Locator) => {
  const png = await canvas.screenshot()
  return canvas.page().evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]))
    const g = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }).getContext('2d')!
    g.drawImage(img, 0, 0, 60, 60)
    const d = g.getImageData(0, 0, 60, 60).data
    return new Set(Array.from({ length: 3600 }, (_, i) => `${d[i * 4]! >> 4},${d[i * 4 + 1]! >> 4},${d[i * 4 + 2]! >> 4}`)).size
  }, png.toString('base64'))
}

test('with no way to scan here, the form says why', async ({ browser, request }) => {
  // Proves: a browser, a copy of the iPhone app from before scanning, one on a phone with no lidar and one whose scanner fails each say what to do, and none shows a scan button.
  const { name } = await booking(request)
  const shell = (platform: string, ways?: 'none' | 'fails') =>
    [
      ({ platform, ways }: { platform: string; ways?: string }) => {
        const w = window as unknown as Record<string, unknown>
        w.webkit = { messageHandlers: { bridge: { postMessage: () => undefined } } }
        w.Capacitor = {
          isNativePlatform: () => true,
          getPlatform: () => platform,
          PluginHeaders: ways ? [{ name: 'VenueScan', methods: ['ways', 'scan', 'read', 'done'].map((name) => ({ name, rtype: 'promise' })) }] : [],
          nativePromise: async (plugin: string) => {
            if (plugin !== 'VenueScan') return {}
            if (ways === 'fails') throw new Error('no')
            return { rooms: false, several: false, shape: false }
          },
        }
      },
      { platform, ways },
    ] as const
  for (const [as, says] of [
    [undefined, 'open this in the Session Hire app on an iPhone Pro'],
    [shell('ios'), 'Update Session Hire in TestFlight'],
    [shell('ios', 'none'), 'This phone has no lidar'],
    [shell('ios', 'fails'), "The phone's scanner didn't answer"],
  ] as const) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    if (as) await page.addInitScript(as[0], as[1])
    const docs = await documentsOf(page, name)
    await docs.getByRole('button', { name: 'Add a file' }).click()
    const form = page.getByRole('form', { name: `Add a file for ${name}` })
    await form.getByLabel('What is it').selectOption('plan-3d')
    await expect(form.locator('.phone-scan > .hint')).toContainText(says)
    await expect(form.getByRole('button', { name: /^Scan the/ })).toBeHidden()
    if (says.startsWith('Update')) await shot(page, '0-why', form.locator('.phone-scan'))
    await context.close()
  }
})

test('a venue is scanned with an iPhone, waits on the phone, then goes on with its door marked', async ({ browser, request }) => {
  // Proves: the guide answers for the space asked about; the phone's scan is made into the plan on the phone; it outlives the page closing before it's sent; sending it puts it on the venue with the door it found, and nothing's left waiting.
  const { venueId, name } = await booking(request)
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage()
  await anIPhone(page)
  const open = async () => {
    const docs = await documentsOf(page, name)
    await docs.getByRole('button', { name: 'Add a file' }).click()
    const form = page.getByRole('form', { name: `Add a file for ${name}` })
    await form.getByLabel('What is it').selectOption('plan-3d')
    return form
  }
  let form = await open()
  await expect(form.getByRole('button', { name: 'Scan the rooms' })).toBeVisible()
  await form.getByRole('button', { name: 'Which way is best?' }).click()
  const best = form.locator('.which-way-best')
  await expect(best).toContainText('Best: ')
  const first = await best.textContent()
  await shot(page, '1-which-way', best)
  await form.getByRole('button', { name: 'A hall, stage or outdoors' }).click()
  await expect(best).not.toHaveText(first!)
  await form.getByRole('button', { name: 'Rooms up to 9 m' }).click()
  await form.getByRole('button', { name: 'Close' }).first().click()

  await form.getByRole('button', { name: 'Scan the rooms' }).first().click()
  await expect(form.getByText('Your scan is ready to add.')).toBeVisible()
  await expect(form).toContainText('1 room, 8 m by 6 m, with 1 door.')
  await shot(page, '2-scanned', form.getByText('Your scan is ready to add.'))

  // One it has doesn't also ask for a file, and a file can still be used.
  await expect(form.getByLabel('The file')).toBeHidden()
  await form.getByRole('button', { name: 'Use a file instead' }).click()
  await expect(form.getByLabel('The file')).toBeVisible()

  await page.reload()
  form = await open()
  await expect(form.getByText(/A scan made .* hasn't been added\./)).toBeVisible()
  await form.getByRole('button', { name: 'Use this scan' }).click()
  await form.getByRole('button', { name: 'Add file' }).click()
  const docs = page.getByRole('region', { name: 'Documents' })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await expect(docs).toContainText('Its door is marked on it, as the phone measured it.')
  await expect.poll(async () => (await rows(request)).filter((r) => r.entity === 'attachment' && r.data?.ownerId === venueId && r.data.kind === 'plan-3d').length).toBe(1)
  await expect.poll(async () => (await rows(request)).filter((r) => r.entity === 'venueMark' && r.data?.kind === 'door').map((r) => r.data)).toMatchObject([{ width: 1.8, high: 2.1 }])
  await page.reload()
  form = await open()
  await expect(form.getByRole('button', { name: 'Scan the rooms' })).toBeVisible()
  await expect(form.getByText(/hasn't been added/)).toBeHidden()
})

for (const colorScheme of ['light', 'dark'] as const)
  test(`a 360 photo and a splat go on a venue's plan and the crew open both (${colorScheme})`, async ({ browser, request }) => {
    // Proves: both are added where they were taken and drawn, not blank; the crew's page opens each under its own policy with nothing turned down; Escape and Close come back; nothing runs off the side of a phone.
    const { venueId, name, sheet } = await booking(request)
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme })).newPage()
    const wrong: string[] = []
    const listen = (p: Page) => {
      p.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
      p.on('pageerror', (e) => wrong.push(e.message))
    }
    listen(page)
    const box = (x: number, y: number, w: number, d: number) => ({ points: [x, y, x + w, y, x + w, y + d, x, y + d], closed: true })
    const plan = { format: 'letissier/venue', version: 1, venue: { id: 'room', name: 'Room', kind: 'plan', fileName: 'room.dxf', metresPerUnit: 0.001, origin: [4_000, 3_000], zUp: false, layers: [{ name: 'WALLS', use: 'walls', height: 3 }] }, plan: [{ name: 'WALLS', lines: [box(0, 0, 8_000, 6_000)] }] }
    const q = new URLSearchParams({ client: 'e2e', owner: 'venue', ownerId: venueId, kind: 'plan-3d', title: '3D plan', link: '', crew: '1' })
    const put = await request.post(`/api/attachments/room/file?${q}`, { headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(JSON.stringify(plan)) })
    expect(put.ok(), await put.text()).toBe(true)

    await documentsOf(page, name)
    if (colorScheme === 'light') await page.getByRole('button', { name: 'Switch to light' }).click()
    await page.getByRole('link', { name: /^See .*'s 3D plan$/ }).click()
    const looks = page.getByRole('region', { name: 'What it looks like' })
    await looks.getByRole('button', { name: 'Add a 360 photo' }).click()
    let form = looks.getByRole('form', { name: 'Add a 360 photo' })
    await form.getByLabel('The photo').setInputFiles({ name: 'mix.jpg', mimeType: 'image/jpeg', buffer: await photo(page) })
    await form.getByLabel('Name').fill('Mix position')
    await form.getByLabel('Metres to the right').fill('0')
    await form.getByLabel('Metres away from the stage').fill('2')
    await shot(page, `3-photo-form-${colorScheme}`, form)
    await form.getByRole('button', { name: 'Save 360 photo' }).click()
    await expect(looks.getByText('Mix position is on the plan.')).toBeVisible()

    await looks.getByRole('button', { name: 'Add a scan of how it looks' }).click()
    form = looks.getByRole('form', { name: 'Add a scan of how it looks' })
    await form.getByLabel('The scan').setInputFiles({ name: 'room.splat', mimeType: 'application/octet-stream', buffer: splat() })
    await expect(form.getByText(/About 8(\.\d)? m by 6(\.\d)? m as it came\./)).toBeVisible()
    await page.waitForTimeout(500)
    await shot(page, `4-scan-form-${colorScheme}`, page.locator('canvas').first())
    await form.getByLabel('Name').fill('As it was in May')
    await form.getByRole('button', { name: 'Save scan' }).click()
    await expect(looks.getByText('As it was in May is on the plan.')).toBeVisible()
    await looks.getByRole('button', { name: 'Show As it was in May in 3D' }).click()
    await expect(looks.getByRole('button', { name: 'Show As it was in May in 3D' })).toHaveAttribute('aria-pressed', 'true')
    const canvas = page.locator('canvas').first()
    await canvas.scrollIntoViewIfNeeded()
    await expect.poll(() => colours(canvas)).toBeGreaterThan(20)
    await shot(page, `5-scan-${colorScheme}`, canvas)

    await looks.getByRole('button', { name: 'Look round from Mix position' }).click()
    const round = page.getByRole('dialog')
    await expect(round).toBeVisible()
    await expect.poll(() => colours(round.locator('canvas'))).toBeGreaterThan(2)
    await shot(page, `6-round-${colorScheme}`)
    await page.keyboard.press('Escape')
    await expect(round).toBeHidden()

    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme })).newPage()
    listen(phone)
    await phone.goto(`${sheet}/venue/room`)
    await expect(phone.getByRole('img', { name: /in 3D/ })).toBeVisible()
    await keepsAtLargerText(phone, "the venue's plan on a call sheet")
    const crew = phone.locator('#sights')
    await crew.getByRole('button', { name: 'As it was in May' }).click()
    await expect(crew.getByRole('button', { name: 'As it was in May' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => colours(phone.locator('#plan-scene canvas'))).toBeGreaterThan(20)
    await shot(phone, `7-crew-scan-${colorScheme}`, phone.locator('#plan-scene canvas'))
    await shot(phone, `8-crew-list-${colorScheme}`, crew)
    await crew.getByRole('button', { name: 'Mix position' }).click()
    await expect(phone.getByRole('dialog')).toBeVisible()
    await expect.poll(() => colours(phone.getByRole('dialog').locator('canvas'))).toBeGreaterThan(2)
    await shot(phone, `9-crew-round-${colorScheme}`)
    await phone.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(phone.getByRole('dialog')).toBeHidden()
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(wrong).toEqual([])
  })
