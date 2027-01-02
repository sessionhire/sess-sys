import { swipe } from './finger.js'
import { expect, test, type Page } from './test.js'
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

/**
 * A venue in 3D (ADR 0311), end to end: the office adds a floor plan as a
 * DXF on a venue's page and sees the hall stood up at its real size, saves
 * the file and an MVR of it, and finds it in the show pack, or is told
 * it's missing with no signal. A venue's DWG is added as it was sent (ADR
 * 0327); a damaged one and a PDF are refused in words. A phone scan too
 * large to keep is made to fit and turned square (ADR 0329). The
 * 3D library isn't fetched until then. Uses the made-up data (ADR 0019),
 * so it starts fresh before and after.
 */

const fresh = { data: { confirm: 'delete everything' } }

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
  expect((await request.post('/api/data/made-up')).ok()).toBe(true)
})
test.afterEach(async ({ request }) => {
  expect((await request.post('/api/data/start-fresh', fresh)).ok()).toBe(true)
})

/** A hall 40 m by 24 m drawn in millimetres, with a stage 12 m by 8 m, as CAD writes one. */
const box = (layer: string, x: number, y: number, w: number, d: number) =>
  ['0', 'LWPOLYLINE', '8', layer, '90', '4', '70', '1', ...[[x, y], [x + w, y], [x + w, y + d], [x, y + d]].flatMap(([a, b]) => ['10', String(a), '20', String(b)])]
const DXF = Buffer.from(['0', 'SECTION', '2', 'ENTITIES', ...box('WALLS', 0, 0, 40_000, 24_000), ...box('STAGE', 14_000, 15_000, 12_000, 8_000), '0', 'ENDSEC', '0', 'EOF', ''].join('\n'))

/** A model of one triangle with a picture on it, which the page reads from a blob: address. */
function glb() {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOYmWYMAALOATPI8hgrAAAAAElFTkSuQmCC', 'base64')
  const at = Buffer.from(new Float32Array([0, 0, 0, 20, 0, 0, 0, 6, -10]).buffer)
  const uv = Buffer.from(new Float32Array([0, 0, 1, 0, 0, 1]).buffer)
  const bin = Buffer.concat([at, uv, PNG, Buffer.alloc((4 - (PNG.length % 4)) % 4)])
  let json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 2, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, -10], max: [20, 6, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
      { buffer: 0, byteOffset: 60, byteLength: PNG.length },
    ],
    buffers: [{ byteLength: bin.length }],
  })
  json += ' '.repeat((4 - (json.length % 4)) % 4)
  const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer)
  return Buffer.concat([u32(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a), Buffer.from(json), u32(bin.length, 0x004e4942), bin])
}

/**
 * A room 20 m by 12 m by 5 m, open at the front and top, as a phone scans one: too large to keep, at an angle, its faces
 * finely cut and each on its own piece of one photograph. The floor is red, the back green and the sides blue.
 */
function scan() {
  const side = 3200
  const rows = Buffer.alloc(side * (side * 3 + 1))
  let seed = 7
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const face = Math.min(2, Math.floor((x / side) * 4))
      for (let k = 0; k < 3; k++) rows[y * (side * 3 + 1) + 1 + x * 3 + k] = (k === face ? 130 : 10) + ((seed = (seed * 16807) % 2147483647) % 90)
    }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(side, 0)
  head.writeUInt32BE(side, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
  const [at, uv, order]: [number[], number[], number[]] = [[], [], []]
  const [c, s] = [Math.cos(0.6), Math.sin(0.6)]
  const faces: [number, number, (u: number, v: number) => [number, number, number]][] = [
    [20, 12, (u, v) => [u, 0, v]],
    [20, 5, (u, v) => [u, v, 0]],
    [12, 5, (u, v) => [0, v, u]],
    [12, 5, (u, v) => [20, v, u]],
  ]
  faces.forEach(([a, b, place], f) => {
    const [m, n, first] = [a * 20, b * 20, at.length / 3]
    for (let i = 0; i <= m; i++)
      for (let j = 0; j <= n; j++) {
        const [x, y, z] = place((i / m) * a, (j / n) * b)
        at.push(x * c + z * s + 3, y - 1.4, z * c - x * s + 5)
        uv.push((f + 0.02 + (i / m) * 0.96) / 4, j / n)
      }
    for (let i = 0; i < m; i++)
      for (let j = 0; j < n; j++) {
        const o = first + i * (n + 1) + j
        order.push(o, o + 1, o + n + 1, o + 1, o + n + 2, o + n + 1)
      }
  })
  const parts = [Buffer.from(new Float32Array(at).buffer), Buffer.from(new Float32Array(uv).buffer), Buffer.from(new Uint32Array(order).buffer), Buffer.concat([png, Buffer.alloc((4 - (png.length % 4)) % 4)])]
  const bin = Buffer.concat(parts)
  let start = 0
  let json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    materials: [{ doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 3, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: at.length / 3, type: 'VEC3', min: [-99, -99, -99], max: [99, 99, 99] },
      { bufferView: 1, componentType: 5126, count: uv.length / 2, type: 'VEC2' },
      { bufferView: 2, componentType: 5125, count: order.length, type: 'SCALAR' },
    ],
    bufferViews: parts.map((p) => ({ buffer: 0, byteOffset: (start += p.length) - p.length, byteLength: p.length })),
    buffers: [{ byteLength: bin.length }],
  })
  json += ' '.repeat((4 - (json.length % 4)) % 4)
  const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer)
  return Buffer.concat([u32(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a), Buffer.from(json), u32(bin.length, 0x004e4942), bin])
}

const NAME = 'Northbank Conference Centre'

async function documentsOf(page: Page) {
  await page.goto('/#jobs/venues')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('link', { name: new RegExp(`^${NAME}`) }).click()
  await page.getByRole('tab', { name: 'Documents' }).click()
  return page.getByRole('region', { name: 'Documents' })
}

async function add(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  const form = page.getByRole('form', { name: `Add a file for ${NAME}` })
  await form.getByLabel('What is it').selectOption('plan-3d')
  await form.getByLabel('The file').setInputFiles(file)
  await form.getByRole('button', { name: 'Add file' }).click()
  return form
}

test("a venue's floor plan is seen in 3D on its page, and saved for the other apps", async ({ browser }) => {
  // Proves: none of the 3D code comes with the app; a 3D plan is for the crew unless that's unticked (ADR 0330) and isn't offered as a link; a damaged DWG and a PDF are refused in words with nothing kept; a DXF is drawn at its real size and looked at from three sides; its file is a venue file with the venue's name and its MVR a zip; Close puts it away.
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const fetched: string[] = []
  page.on('request', (r) => fetched.push(r.url()))
  const threeD = () => fetched.filter((u) => /\/assets\/(three|venue|Venue3D|importVenue)-/.test(u))
  const docs = await documentsOf(page)
  expect(threeD()).toEqual([])

  await docs.getByRole('button', { name: 'Add a link' }).click()
  await expect(docs.getByRole('form', { name: `Add a link for ${NAME}` }).getByLabel('What is it').locator('option', { hasText: '3D plan' })).toHaveCount(0)
  await docs.getByRole('button', { name: 'Close' }).click()

  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = await add(page, { name: 'hall.dwg', mimeType: 'application/octet-stream', buffer: Buffer.from('AC1032') })
  await expect(form.getByLabel('Crew can see it')).toBeChecked()
  await expect(form.getByText('rigging points and their load limits, power, doors and the load-in')).toBeVisible()
  await expect(form.getByRole('alert')).toContainText('Save it as a DXF')
  await add(page, { name: 'hall.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await expect(form.getByRole('alert')).toContainText('Choose a .dwg or .dxf drawing')
  await expect(docs.locator('.row.doc', { hasText: '3D plan' })).toHaveCount(0)
  await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  // Its form is put away, and its line is where the page has gone.
  await expect(form).toBeHidden()

  const row = docs.locator('.row.doc', { hasText: '3D plan' })
  await expect(row).toContainText(/3D plan · venue file, \d+ KB$|venue file, \d+ KB/)
  await expect(row).toContainText('Crew see it')
  await row.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const scene = plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D: 40 m wide, 24 m deep, [\\d.]+ m high`) })
  await expect(scene.locator('canvas')).toBeVisible()
  for (const look of ['From above', 'From the audience', 'At an angle']) {
    await plan.getByRole('button', { name: look }).click()
    await expect(plan.getByRole('button', { name: look })).toHaveAttribute('aria-pressed', 'true')
  }
  expect(threeD().length).toBeGreaterThan(0)

  const saving = page.waitForEvent('download')
  // The file and the MVR are two choices behind one button, in the page's last card (audit of 1 January 2027).
  await plan.getByRole('region', { name: 'The file' }).getByRole('button', { name: 'Download' }).click()
  await plan.getByRole('menuitem', { name: 'The file, as it was put here' }).click()
  const saved = await saving
  expect(saved.suggestedFilename()).toBe(`${NAME} - 3D plan.venue.json`)
  expect(JSON.parse(readFileSync((await saved.path())!, 'utf8'))).toMatchObject({ format: 'letissier/venue', version: 1, venue: { name: NAME, kind: 'plan', metresPerUnit: 0.001 } })
  const making = page.waitForEvent('download')
  await plan.getByRole('region', { name: 'The file' }).getByRole('button', { name: 'Download' }).click()
  await plan.getByRole('menuitem', { name: 'As MVR' }).click()
  const mvr = await making
  expect(mvr.suggestedFilename()).toBe(`${NAME}.mvr`)
  expect(Object.keys(unzipSync(readFileSync((await mvr.path())!)))).toContain('GeneralSceneDescription.xml')

  // Drawn once, it has a small picture of itself, kept on this device for its line in the list.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sh.thumbs')?.includes('data:image') ?? false)).toBe(true)
  // The way up goes back to the venue's documents, where its line still is, with its file under More.
  await page.getByRole('link', { name: new RegExp(`^(‹ )?${NAME}$`) }).click()
  await expect(row).toBeVisible()
  await expect(row.locator('.doc-mark img')).toBeVisible()
  if (process.env.SHOTS) await docs.screenshot({ path: `${process.env.SHOTS}/1b-thumb.png` })
  const again = page.waitForEvent('download')
  await row.getByRole('button', { name: `More for ${NAME}'s 3D plan` }).click()
  await row.getByRole('menuitem', { name: 'Download the file' }).click()
  expect((await again).suggestedFilename()).toBe(`${NAME} - 3D plan.venue.json`)
})

test('a plan is measured, cut through and taken apart by layers', async ({ browser }) => {
  // Proves (ADR 0333): two presses near the hall's back corners say how far apart they are; the cut moves by a key and says where it is; a layer goes and comes back.
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage()
  await page.goto('/#jobs/venues')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('link', { name: new RegExp(`^${NAME}`) }).click()
  await page.getByRole('tab', { name: 'Documents' }).click()
  const docs = page.getByRole('region', { name: 'Documents' })
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = docs.getByRole('form', { name: `Add a file for ${NAME}` })
  await form.getByLabel('What is it').selectOption('plan-3d')
  await form.getByLabel('The file').setInputFiles({ name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await form.getByRole('button', { name: 'Add file' }).click()
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const scene = plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D`) })
  await expect(scene.locator('canvas')).toBeVisible()
  await scene.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  // The tape measure from one back corner of the hall to the other, near each being enough; then a cut, and a layer off (ADR 0333).
  await plan.getByRole('button', { name: 'From above' }).click()
  await plan.getByRole('button', { name: 'Measure' }).click()
  const over = (await scene.boundingBox())!
  // From above it fills the view's height by its own diagonal, so its corners are at the same place in any width.
  const metre = await scene.evaluate((el) => el.clientHeight / (2 * Math.tan((20 * Math.PI) / 180) * (Math.hypot(40, 24, 4) / 2 / Math.sin((20 * Math.PI) / 180))))
  for (const x of [-20, 20]) await page.mouse.click(over.x + over.width / 2 + x * metre, over.y + over.height / 2 - 12 * metre)
  await expect(plan.locator('.venue-tools-said')).toContainText('40.00 m')
  await expect(plan.locator('.venue-length')).toHaveText('40.00 m')
  await plan.getByRole('button', { name: 'Clear lengths' }).click()
  await expect(plan.locator('.venue-length')).toHaveCount(0)
  await plan.getByRole('button', { name: 'Measure' }).click()
  await plan.getByRole('button', { name: 'Cut through' }).click()
  await expect(plan.getByText('Cut 2.50 m up')).toBeVisible()
  await plan.getByRole('slider').press('ArrowDown')
  await expect(plan.getByText('Cut 2.45 m up')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/3-cut.png` })
  // One tool's panel at a time: Layers puts the cut's away with the cut still on, its button says so, and brings it back as it was.
  const cutButton = plan.getByRole('button', { name: 'Cut through' })
  await expect(plan.getByRole('group', { name: 'Cut it from' }).getByRole('button')).toHaveText(['Top', 'Front', 'Side'])
  await plan.getByRole('button', { name: 'Layers' }).click()
  await expect(plan.getByRole('slider')).toBeHidden()
  await expect(cutButton).toHaveAttribute('data-on', '')
  await cutButton.click()
  await expect(plan.getByText('Cut 2.45 m up')).toBeVisible()
  await expect(plan.getByRole('button', { name: 'From the top' })).toHaveAttribute('aria-pressed', 'true')
  await expect(plan.getByRole('checkbox', { name: 'WALLS' })).toBeHidden()
  await cutButton.click()
  await expect(cutButton).not.toHaveAttribute('data-on')
  await plan.getByRole('button', { name: 'Layers' }).click()
  await plan.getByRole('checkbox', { name: 'WALLS' }).uncheck()
  await plan.getByRole('button', { name: 'At an angle' }).click()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/4-layers.png` })
  await plan.getByRole('checkbox', { name: 'WALLS' }).check()
  await plan.getByRole('button', { name: 'Layers' }).click()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/5-angle.png` })

})

test('measuring with a finger takes the corner beside it, and an end is dragged to another', async ({ browser }) => {
  // Proves: a tap beside a corner, off the building, takes the corner; an end moves under a finger without turning the view, and takes the next corner; the length and the words follow.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  const page = await context.newPage()
  const docs = await documentsOf(page)
  await docs.getByRole('button', { name: 'Add a file' }).click()
  await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  await plan.getByRole('button', { name: 'Open full screen' }).click()
  const whole = plan.getByRole('dialog')
  await whole.getByRole('button', { name: 'From above' }).click()
  const scene = whole.getByRole('img', { name: new RegExp(`^${NAME} in 3D`) })
  // On a screen held upright the width is what it has to fit. Measure's words then take some of the height, and it's as much smaller.
  const before = (await scene.boundingBox())!
  const up = Math.tan((20 * Math.PI) / 180)
  const far = Math.hypot(40, 24, 4) / 2 / Math.sin(Math.atan(up * (before.width / before.height)))
  await whole.getByRole('button', { name: 'Measure' }).click()
  const box = (await scene.boundingBox())!
  const metre = box.height / (2 * up * far)
  const at = (x: number, z: number) => ({ x: box.width / 2 + x * metre, y: box.height / 2 + z * metre })
  const [left, right] = [at(-20, -12), at(20, -12)]
  await scene.locator('canvas').tap({ position: { x: left.x - 8, y: left.y - 10 } })
  await expect(whole.getByText('On a corner. Tap the other end.')).toBeVisible()
  await scene.locator('canvas').tap({ position: { x: right.x + 6, y: right.y - 12 } })
  await expect(whole.locator('.venue-length')).toHaveText('40.00 m')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/8-measure.png` })
  const ends = whole.locator('.venue-end')
  const first = await ends.first().evaluate((e) => e.style.transform)
  const down = at(20, 12)
  await swipe(page, scene, [right.x / box.width, right.y / box.height], [(down.x + 6) / box.width, (down.y - 8) / box.height])
  await expect(whole.locator('.venue-length')).toHaveText('46.65 m')
  await expect(whole.locator('.venue-tools-said')).toContainText(/(40\.00 m by 24\.00|24\.00 m by 40\.00) m, square to the walls/)
  await expect(ends).toHaveCount(2)
  expect(await ends.first().evaluate((e) => e.style.transform)).toBe(first)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/9-dragged.png` })
  await context.close()
})

test("full screen on a phone opens on the plan: the layers of a big drawing wait for Layers, and the tools take half the screen at most", async ({ browser }) => {
  // Proves: a panel put away is away on the whole screen too, so the plan opens at its full height; with forty layers listed the
  // tools take half the screen at most, the foot is what scrolls, and the last layer is reached and switched off.
  const layers = Array.from({ length: 40 }, (_, i) => `A-LAYER-${String(i + 1).padStart(2, '0')}`)
  const many = Buffer.from(['0', 'SECTION', '2', 'ENTITIES', ...box('WALLS', 0, 0, 40_000, 24_000), ...layers.flatMap((l, i) => box(l, 1_000 + i * 900, 2_000, 600, 600)), '0', 'ENDSEC', '0', 'EOF', ''].join('\n'))
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  const page = await context.newPage()
  const docs = await documentsOf(page)
  await docs.getByRole('button', { name: 'Add a file' }).click()
  await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: many })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  await plan.getByRole('button', { name: 'Open full screen' }).click()
  const whole = plan.getByRole('dialog')
  const scene = whole.getByRole('img', { name: new RegExp(`^${NAME} in 3D`) })
  const high = async () => (await scene.boundingBox())!.height
  const foot = whole.locator('.whole-foot')
  // Opened: no layer is listed until Layers is pressed, and the plan has most of the screen.
  await expect(whole.getByRole('button', { name: 'Layers' })).toHaveAttribute('aria-expanded', 'false')
  await expect(whole.getByRole('checkbox')).toHaveCount(0)
  await expect(whole.locator('.venue-tools-layers')).toBeHidden()
  expect(await high()).toBeGreaterThan(844 * 0.55)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/10-whole-phone.png` })
  // Layers: all forty-one are there, the plan keeps its half, and the foot scrolls to the last.
  await whole.getByRole('button', { name: 'Layers' }).click()
  await expect(whole.getByRole('checkbox')).toHaveCount(41)
  expect((await foot.boundingBox())!.height).toBeLessThanOrEqual(844 / 2)
  expect(await high()).toBeGreaterThan(844 * 0.4)
  expect(await foot.evaluate((el) => [getComputedStyle(el).overflowY, el.scrollHeight > el.clientHeight, getComputedStyle(el.querySelector('.venue-tools-layers')!).overflowY])).toEqual(['auto', true, 'visible'])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/11-whole-phone-layers-top.png` })
  const last = whole.getByRole('checkbox', { name: 'A-LAYER-40' })
  await last.scrollIntoViewIfNeeded()
  await last.uncheck()
  await expect(last).not.toBeChecked()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/11-whole-phone-layers.png` })
  // Put away again, the plan has its room back.
  await foot.evaluate((el) => el.scrollTo(0, 0))
  await whole.getByRole('button', { name: 'Layers' }).click()
  await expect(whole.locator('.venue-tools-layers')).toBeHidden()
  expect(await high()).toBeGreaterThan(844 * 0.55)
  await context.close()
})

test('a plan of the wrong size is put right from one measurement, and the one before can be gone back to', async ({ browser }) => {
  // Proves (ADR 0334): measuring says what to type; the whole plan follows; the earlier file is listed with why it went, and comes back; a building seen before is there with no signal.
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  const page = await context.newPage()
  const docs = await documentsOf(page)
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const scene = (wide: number) => plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D: ${wide} m wide`) })
  await expect(scene(40).locator('canvas')).toBeVisible()
  await expect(plan.getByText('Wrong size? Press Measure')).toBeVisible()
  await scene(40).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await plan.getByRole('button', { name: 'From above' }).click()
  await plan.getByRole('button', { name: 'Measure' }).click()
  const over = (await scene(40).boundingBox())!
  const metre = await scene(40).evaluate((el) => el.clientHeight / (2 * Math.tan((20 * Math.PI) / 180) * (Math.hypot(40, 24, 4) / 2 / Math.sin((20 * Math.PI) / 180))))
  for (const x of [-20, 20]) await page.mouse.click(over.x + over.width / 2 + x * metre, over.y + over.height / 2 - 12 * metre)
  const size = plan.getByRole('form', { name: "Set the plan's size" })
  await size.getByRole('button', { name: "Set the plan's size" }).click()
  await expect(plan.getByRole('alert')).toContainText('Type how long it really is')
  await size.getByLabel('40.00 m on the plan is really, in metres').fill('30')
  await expect(size).toContainText('1.33 times smaller')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/6-size.png` })
  await size.getByRole('button', { name: "Set the plan's size" }).click()
  await expect(scene(30).locator('canvas')).toBeVisible()

  await plan.getByRole('button', { name: 'Earlier files of it' }).click()
  const before = plan.locator('.plan-versions .row')
  await expect(before).toHaveCount(1)
  await expect(before).toContainText('until its size or layers were put right')
  await before.getByRole('button', { name: `Go back to ${NAME}'s 3D plan of` }).click()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/7-versions.png`, fullPage: true })
  await before.getByRole('group').getByRole('button', { name: 'Go back to it' }).click()
  await expect(scene(40).locator('canvas')).toBeVisible()
  await expect(before).toContainText('until an earlier file was put back')

  await page.getByRole('link', { name: new RegExp(`^(‹ )?${NAME}$`) }).click()
  await context.setOffline(true)
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  await expect(scene(40).locator('canvas')).toBeVisible()
})

test("a job shows its venue's 3D plan, and leads to adding one", async ({ browser, request }) => {
  // Proves: a job at a venue with no 3D plan offers one, which opens the venue's own form on 3D plan, once; a drawing picked on the job is refused by saying where it goes; once added, the job shows it in 3D with no way to change it there; Close is at the head of the form it closes.
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await page.goto('/#jobs/venues')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByRole('link', { name: new RegExp(`^${NAME}`) }).click()
  await expect(page).toHaveURL(/#jobs\/venues\/[^/]+/)
  const venueId = new URL(page.url()).hash.split('/')[2]!
  const job = `pack-${Date.now().toString(36)}`
  const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  const made = [
    ['project.create', { id: job, name: 'Launch night', clientId: null, venueId, status: 'confirmed', notes: '' }],
    ['phase.add', { id: `${job}-show`, projectId: job, name: 'Show', start: day, end: day, venueId: null, notes: '' }],
  ] as const
  const res = await request.post('/api/sync/push', { data: { clientId: job, mutations: made.map(([name, args], i) => ({ id: `${job}-${i}`, name, args, createdAt: new Date().toISOString() })) } })
  expect(((await res.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(['applied', 'applied'])
  await page.goto(`/#jobs/${job}/pack`)
  const docs = page.getByRole('region', { name: 'Documents' })

  await docs.getByRole('button', { name: 'Add a file' }).click()
  const panel = docs.locator('.fold', { has: page.getByLabel('What is it') })
  const [close, kind] = [(await panel.getByRole('button', { name: 'Close' }).boundingBox())!, (await panel.getByLabel('What is it').boundingBox())!]
  expect(close.y + close.height).toBeLessThanOrEqual(kind.y)
  await panel.getByLabel('The file').setInputFiles({ name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await panel.getByRole('button', { name: 'Add file' }).click()
  await expect(panel.getByRole('alert')).toContainText('kept on the venue')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/1-job-none-yet.png`, fullPage: true })
  await panel.getByRole('button', { name: 'Close' }).click()

  await docs.getByRole('link', { name: `Add a 3D plan of ${NAME}, on its page` }).click()
  const form = page.getByRole('form', { name: `Add a file for ${NAME}` })
  await expect(form.getByLabel('What is it')).toHaveValue('plan-3d')
  await form.getByLabel('The file').setInputFiles({ name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await form.getByRole('button', { name: 'Add file' }).click()
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()

  await page.goto(`/#jobs/${job}/pack`)
  const row = docs.locator('.row.doc', { hasText: `${NAME}: 3D plan` })
  await expect(row).toBeVisible()
  await expect(row.getByRole('button', { name: /^(Change|Remove)/ })).toHaveCount(0)
  await row.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  await expect(plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D: 40 m wide`) }).locator('canvas')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/2-job-in-3d.png`, fullPage: true })

  await plan.getByRole('link', { name: `${NAME}'s page` }).click()
  await expect(page.getByRole('region', { name: 'Documents' }).getByRole('button', { name: 'Add a file' })).toBeVisible()
})

test("a venue's DWG is added as it was sent, and what reads it comes only then", async ({ browser }) => {
  // Proves: in the built app, where joining the reader's files up is what can break it, a DWG saved by AutoCAD is read under the page's policy with no error and drawn; the reader isn't fetched with the app or for a DXF; its stated inches make it 2.8 m across, which no building is, and that is said with the size it would be in feet.
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage()
  const wrong: string[] = []
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
  page.on('pageerror', (e) => wrong.push(e.message))
  const reader: string[] = []
  page.on('request', (r) => /\/assets\/(venue-reader-)?dwg-/.test(r.url()) && reader.push(r.url()))
  const docs = await documentsOf(page)
  await docs.getByRole('button', { name: 'Add a file' }).click()
  await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await expect(docs.locator('.row.doc', { hasText: '3D plan' })).toHaveCount(1)
  expect(reader).toEqual([])
  // The second is another room, so it's named first. The form went as the first was added.
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const second = page.getByRole('form', { name: `Add a file for ${NAME}` })
  await second.getByLabel('What is it').selectOption('plan-3d')
  await second.getByLabel('Which room or level').fill('Annex')
  const form = await add(page, { name: 'hall.dwg', mimeType: 'application/octet-stream', buffer: readFileSync(new URL('./fixtures/saved-by-autocad.dwg', import.meta.url)) })
  await expect(docs.locator('.row.doc', { hasText: '3D plan' })).toHaveCount(2)
  await expect(form.getByRole('alert')).toHaveCount(0)
  // A sample drawing, not a building: the units it states can't be right, and it's asked about, not changed.
  await expect(page.getByText('This drawing says it is in inches, which makes it 2.8 m across. Drawn in feet it would be 33 m. Check the size below.')).toBeVisible()
  expect(reader).toHaveLength(1)
  await docs.getByRole('link', { name: `See ${NAME}'s Annex` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  await expect(plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D: `) }).locator('canvas')).toBeVisible()
  expect(wrong).toEqual([])
})

test("a model with pictures in it draws under the page's policy, and goes in the show pack when there's signal", async ({ browser, request }) => {
  // Proves: a GLB with a picture on it is drawn with nothing turned down by the policy and no error; the pack of a job there has the venue file; with the server out of reach a building seen before is still in it, and one that hasn't been is said to be missing.
  type Row = { entity: string; id: string; data: { name?: string; venueId?: string } }
  const { changes } = (await (await request.get('/api/sync/pull?after=0')).json()) as { changes: Row[] }
  const venue = changes.find((c) => c.entity === 'venue' && c.data.name === NAME)!
  const job = changes.find((c) => c.entity === 'project' && c.data.venueId === venue.id)!

  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  const wrong: string[] = []
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
  page.on('pageerror', (e) => wrong.push(e.message))
  const docs = await documentsOf(page)
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = await add(page, { name: 'arena.glb', mimeType: 'model/gltf-binary', buffer: glb() })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  // Its form is put away, and its line is where the page has gone.
  await expect(form).toBeHidden()
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  await expect(plan.getByRole('img', { name: /20 m wide, 10 m deep, 6 m high/ }).locator('canvas')).toBeVisible()
  expect(wrong).toEqual([])

  await page.goto(`/#jobs/${job.id}/pack`)
  const pack = page.getByRole('region', { name: 'Show pack' }).last()
  const getting = page.waitForEvent('download')
  await pack.getByRole('button', { name: 'Download show pack' }).click()
  const files = unzipSync(readFileSync((await (await getting).path())!))
  expect(JSON.parse(Buffer.from(files['venue-1.venue.json']!).toString())).toMatchObject({ format: 'letissier/venue', venue: { kind: 'model' } })

  // Opened on this device before, so it's in the pack with no signal too (ADR 0334); on one that hasn't, the pack says what it's without.
  await page.route('**/api/attachments/*/file', (r) => r.abort())
  const kept = page.waitForEvent('download')
  await pack.getByRole('button', { name: 'Download show pack' }).click()
  expect(Object.keys(unzipSync(readFileSync((await (await kept).path())!)))).toContain('venue-1.venue.json')
  await page.evaluate(() => new Promise((done) => (indexedDB.deleteDatabase('session-hire-plans').onsuccess = done)))
  const again = page.waitForEvent('download')
  await pack.getByRole('button', { name: 'Download show pack' }).click()
  expect(Object.keys(unzipSync(readFileSync((await (await again).path())!)))).not.toContain('venue-1.venue.json')
  await expect(pack).toContainText(`without the 3D plan of ${NAME}. It needs signal`)
})

test('a phone scan too large to keep is made to fit on the phone, square and at its real size', async ({ browser }) => {
  // Proves: on a phone the picker takes any file; a scan over 24 MB with a photograph on it is made to fit under the page's policy, and says what that took; it's seen turned square, at its size and in its own colours; the file kept is a GLB, packed small; what another scanning app saves says to export a GLB.
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const wrong: string[] = []
  page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
  page.on('pageerror', (e) => wrong.push(e.message))
  const room = scan()
  expect(room.length).toBeGreaterThan(25 * 1024 * 1024)
  const docs = await documentsOf(page)
  await docs.getByRole('button', { name: 'Add a file' }).click()
  const form = await add(page, { name: 'Hall.usdz', mimeType: 'model/vnd.usdz+zip', buffer: Buffer.from('PK') })
  await expect(form.getByRole('alert')).toContainText('as a GLB')
  await expect(form.getByLabel('The file')).not.toHaveAttribute('accept')
  const shots = process.env.SHOTS
  if (shots) await form.screenshot({ path: `${shots}/1-form-phone.png` })
  await add(page, { name: 'Hall.glb', mimeType: 'model/gltf-binary', buffer: room })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible({ timeout: 30_000 })
  await expect(docs.getByText(/^The model was made smaller, from \d+ MB to \d+ MB\. Its size is the same, but details smaller than about \d+ cm are gone and its pictures are less sharp\.$/)).toBeVisible()
  if (shots) await docs.screenshot({ path: `${shots}/2-added-phone.png` })

  const row = docs.locator('.row.doc', { hasText: '3D plan' })
  await row.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const scene = plan.getByRole('img', { name: `${NAME} in 3D` })
  // Reading and drawing 10 MB takes a busy machine with no graphics card longer than the usual five seconds.
  await expect(scene.locator('canvas')).toBeVisible({ timeout: 30_000 })
  await expect(scene).toHaveAccessibleName(/: 20 m wide, 12 m deep, 5 m high\.$/)
  if (shots) await scene.screenshot({ path: `${shots}/3-seen-phone.png` })
  const saving = page.waitForEvent('download')
  await plan.getByRole('region', { name: 'The file' }).getByRole('button', { name: 'Download' }).click()
  await plan.getByRole('menuitem', { name: 'The file, as it was put here' }).click()
  const got = await saving
  expect(got.suggestedFilename()).toBe(`${NAME} - 3D plan.glb`)
  const kept = readFileSync((await got.path())!)
  expect(kept.length).toBeLessThanOrEqual(24 * 1024 * 1024)
  // One photograph, now a JPEG, still on the model.
  const said = kept.toString('utf8', 20, 20 + kept.readUInt32LE(12))
  expect(said).toContain('"mimeType":"image/jpeg"')
  expect(said).toContain('"letissier/venue"')
  expect(said).toContain('EXT_meshopt_compression')
  expect(wrong).toEqual([])
})

test('a job is laid out in one of its venue\'s rooms, from its quote or by hand', async ({ browser, request }) => {
  // Proves (ADR 0335): with two rooms the job says which, and the other is folded away; a stage put in by a tap and a truss by typing are drawn, listed in words and changed; a truss with no weight says so; the next job there starts as a copy; the show pack has the job's room only, with the layout as lines a Crewbox draws.
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const docs = await documentsOf(page)
  await expect(page).toHaveURL(/#jobs\/venues\/[^/]+/)
  const venueId = new URL(page.url()).hash.split('/')[2]!
  await docs.getByRole('button', { name: 'Add a file' }).click()
  // The second is a second one even before the first has come back from the server.
  await page.route('**/api/sync/pull**', (r) => r.abort())
  const form = await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await expect(docs.getByText('Added 3D plan.')).toBeVisible()
  await docs.getByRole('button', { name: 'Add a file' }).click()
  await add(page, { name: 'hall.dxf', mimeType: 'application/dxf', buffer: DXF })
  await expect(form.getByRole('alert')).toContainText('Say which room or level it is')
  await page.unroute('**/api/sync/pull**')
  await form.getByLabel('Which room or level').fill('Balcony')
  await form.getByRole('button', { name: 'Add file' }).click()
  await expect(docs.getByText('Added Balcony.')).toBeVisible()

  const stamp = Date.now().toString(36)
  const [first, second] = [`gala-${stamp}`, `next-${stamp}`]
  const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  const made = [first, second].flatMap((id, i) => [
    ['project.create', { id, name: i ? 'Second night' : 'Winter gala', clientId: null, venueId, status: 'confirmed', notes: '' }] as const,
    ['phase.add', { id: `${id}-show`, projectId: id, name: 'Show', start: day, end: day, venueId: null, notes: '' }] as const,
  ])
  const res = await request.post('/api/sync/push', { data: { clientId: first, mutations: made.map(([name, args], i) => ({ id: `${first}-${i}`, name, args, createdAt: new Date().toISOString() })) } })
  expect(((await res.json()) as { results: { status: string }[] }).results.map((r) => r.status)).toEqual(made.map(() => 'applied'))

  await page.goto(`/#jobs/${first}/pack`)
  const rooms = docs.getByRole('group', { name: /Which room is it in/ })
  await rooms.getByRole('button', { name: '3D plan' }).click()
  await expect(rooms.getByRole('button', { name: '3D plan' })).toHaveAttribute('aria-pressed', 'true')
  await expect(docs.getByRole('button', { name: "The venue's other room" })).toBeVisible()
  await expect(docs.locator('.row.doc', { hasText: 'Balcony' })).toHaveCount(0)

  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  const plan = page.getByRole('region', { name: '3D plan', exact: true })
  const scene = plan.getByRole('img', { name: new RegExp(`^${NAME} in 3D`) })
  await expect(scene.locator('canvas')).toBeVisible()
  await plan.getByRole('button', { name: 'Add a stage deck' }).click()
  const deck = plan.getByRole('form', { name: 'Add a stage deck' })
  await deck.getByRole('button', { name: 'Save stage deck', exact: true }).click()
  await expect(deck.getByRole('alert')).toContainText('Say where it goes first')
  await scene.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await scene.click()
  await expect(deck.getByLabel('Metres to the right, facing the stage')).not.toHaveValue('')
  await deck.getByRole('button', { name: 'Save stage deck', exact: true }).click()
  const laid = plan.getByRole('group', { name: "This job's layout" })
  await expect(laid).toContainText('6 m by 4 m, 0.6 m high')

  await plan.getByRole('button', { name: 'Add a truss' }).click()
  const truss = plan.getByRole('form', { name: 'Add a truss' })
  await truss.getByLabel('Metres to the right, facing the stage').fill('0')
  await truss.getByLabel('Metres away from the stage').fill('-3')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/8-layout-form.png`, fullPage: true })
  await truss.getByRole('button', { name: 'Save truss', exact: true }).click()
  await expect(laid).toContainText('10 m long · hung, 4 m up · weight not known')
  for (const name of ['Stage deck', 'Truss']) await expect(plan.locator('.venue-pin', { hasText: name })).toBeVisible()
  await laid.getByRole('button', { name: 'Change Truss' }).click()
  const change = plan.getByRole('form', { name: 'Change Truss' })
  await change.getByLabel('Its weight, in kg').fill('180')
  await change.getByRole('button', { name: 'Save changes' }).click()
  await expect(laid).toContainText('180 kg')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/9-layout.png`, fullPage: true })

  // Back on the job, its show pack has the building with the layout in it.
  await page.getByRole('link', { name: /^(‹ )?Winter gala$/ }).click()
  const zip = page.waitForEvent('download')
  await page.getByRole('region', { name: 'Show pack' }).getByRole('button', { name: 'Download show pack' }).click()
  const plans = Object.entries(unzipSync(readFileSync((await (await zip).path())!))).filter(([n]) => n.endsWith('.venue.json'))
  expect(plans).toHaveLength(1)
  const venue = JSON.parse(new TextDecoder().decode(plans[0]![1])) as { plan: { name: string; lines: unknown[] }[] }
  expect(venue.plan.find((l) => l.name === 'Job layout')?.lines).toHaveLength(2)

  await page.goto(`/#jobs/${second}/pack`)
  await docs.getByRole('link', { name: `See ${NAME}'s 3D plan` }).click()
  await plan.getByRole('button', { name: "Copy Winter gala's 2 things" }).click()
  await expect(laid).toContainText("Winter gala's layout is on this job too")
  await expect(laid).toContainText('180 kg')
})
