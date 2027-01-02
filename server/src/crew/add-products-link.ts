import {
  addArgsOf,
  alikeProducts,
  blankDraft,
  DEPARTMENT_LABELS,
  DEPARTMENTS,
  draftOf,
  FILE_HEAD_BYTES,
  fileTypeOf,
  fillOf,
  fillWords,
  MAX_FILE_BYTES,
  MOST_PRODUCT_PHOTOS,
  newId,
  type Department,
  type Person,
  type PhotoItem,
  type ProductDraft,
  type ProductReading,
} from '@sh/shared'
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { NoAnswer } from '../assistant/claude.ts'
import { productReadStatus, readProduct } from '../assistant/products.ts'
import type { Assistant } from '../assistant/routes.ts'
import { applyMutation } from '../commands.ts'
import type { Db } from '../db.ts'
import { describeDevice } from '../devices.ts'
import type { DocumentFiles } from '../documents/files.ts'
import { NotAForm, readForm } from '../documents/form.ts'
import type { Who } from '../documents/actions.ts'
import { addProductPhoto, putProductPhoto } from '../documents/photos.ts'
import { ownPagePath, publicOrigin } from '../http.ts'
import { Refused } from '../kernel.ts'
import { reportError } from '../monitoring.ts'
import { officeFor } from '../office/store.ts'
import { getModel } from '../stock/store.ts'
import { renderAddCheck, renderAddSeveral, renderAddStart, type SeveralRow } from './add-products-page.ts'
import { renderGone } from './page.ts'
import { personByToken } from './store.ts'

/**
 * Add products from a private link (ADR 0203): the routes for the two pages
 * in add-products-page.ts. A photo sent to be read is kept in the server's
 * memory, by the form's id, until the product is added or an hour has gone,
 * so it can go on the product as its photo without being sent twice. A
 * restart forgets it, and the product is added without one.
 *
 * A photo of several things (ADR 0219) is held the same way, as what Claude
 * read of each, for the page that lists them; each is added, said to be one
 * on the list (filled in where it has nothing), or left out, in one go.
 * The page doesn't cut each one's part out of the photo, so what's added
 * from it goes without a photo, and the office can put one on.
 */

/** Three photos made small on the phone, and room for one that sends them larger. */
const ROUTE_LIMIT = 16 * 1024 * 1024
const HELD_MS = 60 * 60 * 1000
/** At most this many photos (or lists from one) wait at once across every link, the oldest let go first. */
const MOST_HELD = 200
/**
 * What waits is counted by its size as well (ADR 0359): this much across every link, and one send's worth for each
 * link, the oldest let go first. A photo let go is one the product is added without, as after a restart.
 */
const MOST_HELD_BYTES = 96 * 1024 * 1024
const MOST_HELD_A_LINK = ROUTE_LIMIT
/**
 * The most forms one link sends here in ten minutes (ADR 0359): a product every ten seconds, which nobody keeps up,
 * and few enough that a link passed on can't keep the server busy.
 */
const MOST_SENDS = 120
const SENDS_MS = 10 * 60 * 1000
const TOO_FAST = "That's a lot in a short while, so that one wasn't taken. Wait a few minutes, then carry on."

type Req = FastifyRequest<{ Params: { token: string }; Querystring: { m?: string; p?: string; k?: string; s?: string } }>
type Form = URLSearchParams

const isJpeg = (b: Buffer) => {
  const found = fileTypeOf(b.subarray(0, FILE_HEAD_BYTES))
  return !('refused' in found) && found.type === 'jpeg'
}

/** The form as typed, read into the draft the page draws again when it's refused. */
export function draftFromForm(form: { get(name: string): string | null }): ProductDraft {
  const get = (name: string) => (form.get(name) ?? '').slice(0, 2000)
  const department = get('department')
  const isCase = get('isCase') === 'yes'
  return {
    ...blankDraft(),
    name: get('name').trim(),
    otherNames: get('otherNames'),
    department: DEPARTMENTS.includes(department as Department) ? (department as Department) : 'other',
    category: get('category'),
    tracking: !isCase && get('tracking') === 'bulk' ? 'bulk' : 'serialised',
    isCase,
    length: get('length'),
    value: get('value'),
    weight: get('weight'),
    power: get('power'),
    rackMount: get('rackMount') === 'yes',
    units: get('units'),
    depth: get('depth'),
    pat: get('pat') === 'yes',
    notes: get('notes'),
  }
}

export function registerAddProductsLink(app: FastifyInstance, { db, files, assistant, onChange }: { db: Db; files: DocumentFiles; assistant: Assistant; onChange: () => void }) {
  const noStore = (reply: FastifyReply) => reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex')
  const base = (req: FastifyRequest, token: string) => `${publicOrigin(req)}${ownPagePath(req, token)}`
  const held = new Map<string, { personId: string; photos: Buffer[]; draft?: ProductDraft; until: number }>()
  /** Photos read as several things (ADR 0219): what Claude read of each, by the list's id, for the hour. */
  const groups = new Map<string, { personId: string; items: PhotoItem[]; drafts: ProductDraft[]; until: number }>()
  /** What each link added this hour, to say on the first page. */
  const done = new Map<string, { name: string; already: boolean; at: number }[]>()
  /** When each link sent a form here, for the ten minutes (ADR 0359). */
  const sends = new Map<string, number[]>()
  /** Whether this link has sent its ten minutes' worth; counts this send when it hasn't. */
  const tooFast = (personId: string, now = Date.now()) => {
    const recent = (sends.get(personId) ?? []).filter((t) => t > now - SENDS_MS)
    const over = recent.length >= MOST_SENDS
    if (!over) recent.push(now)
    sends.set(personId, recent)
    return over
  }
  const bytesOf = (v: { photos: Buffer[] }) => v.photos.reduce((n, p) => n + p.length, 0)
  /** Lets go of the oldest photos, of one link or of all, until what's held is within `most` (ADR 0359). What was read of each stays. */
  const letGo = (most: number, personId?: string) => {
    const theirs = [...held.values()].filter((v) => !personId || v.personId === personId)
    let total = theirs.reduce((n, v) => n + bytesOf(v), 0)
    for (const v of theirs) {
      if (total <= most) break
      total -= bytesOf(v)
      v.photos = []
    }
  }
  const tidy = (now = Date.now()) => {
    for (const [k, v] of held) if (v.until < now) held.delete(k)
    // Counted in photos, as an item can hold a few (ADR 0233).
    const photosHeld = () => [...held.values()].reduce((n, v) => n + Math.max(1, v.photos.length), 0)
    while (held.size && photosHeld() > MOST_HELD) held.delete(held.keys().next().value!)
    letGo(MOST_HELD_BYTES)
    for (const [k, v] of sends) if (!v.some((t) => t > now - SENDS_MS)) sends.delete(k)
    for (const [k, v] of groups) if (v.until < now) groups.delete(k)
    while (groups.size > MOST_HELD) groups.delete(groups.keys().next().value!)
    for (const [k, v] of done) {
      const kept = v.filter((d) => d.at > now - HELD_MS)
      if (kept.length) done.set(k, kept)
      else done.delete(k)
    }
  }
  const did = (person: Person, name: string, already: boolean) => done.set(person.id, [{ name, already, at: Date.now() }, ...(done.get(person.id) ?? [])].slice(0, 20))

  const models = async () => {
    const { rows } = await db.reads.query<{ id: string; name: string; department: Department; category: string; aliases: string[]; mistake: boolean; length_m: number | null }>(
      'SELECT id, name, department, category, aliases, mistake, length_m::float8 AS length_m FROM models WHERE NOT mistake'
    )
    return rows.map((r) => ({ id: r.id, name: r.name, department: r.department, category: r.category, aliases: r.aliases ?? [], mistake: r.mistake, lengthM: r.length_m }))
  }
  const what = (m: { department: Department; category: string; lengthM: number | null }) =>
    [DEPARTMENT_LABELS[m.department], m.category, m.lengthM ? `${m.lengthM} m` : ''].filter(Boolean).join(', ')

  const checkPage = async (
    req: FastifyRequest,
    person: Person,
    o: { id: string; draft: ProductDraft; reading?: ProductReading; unread?: string; again?: boolean; flash?: { ok: boolean; text: string } }
  ) => {
    const all = await models()
    const r = o.reading
    const alike = alikeProducts(all, { name: r?.name || o.draft.name, maker: r?.maker, model: r?.model, sameAs: r?.sameAs, lengthM: r?.lengthM ?? null })
    return renderAddCheck({
      base: base(req, person.linkToken),
      id: o.id,
      hasPhoto: !!held.get(o.id)?.photos.length,
      draft: o.draft,
      reading: r,
      unread: o.unread,
      again: o.again,
      alike: alike.map((m) => ({ id: m.id, name: m.lengthM ? `${m.name} (${m.lengthM} m)` : m.name, what: what(m) })),
      categories: [...new Set(all.map((m) => m.category.trim()).filter(Boolean))],
      office: await officeFor(db),
      flash: o.flash,
    })
  }

  app.get('/f/:token/add', async (req: Req, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return reply.code(404).type('text/html').send(renderGone())
    tidy()
    let flash: { ok: boolean; text: string } | undefined
    const { m, p, k, s } = req.query
    if (m === 'several' && s) flash = { ok: true, text: `${s.slice(0, 300)}. On to the next.` }
    if (m === 'slow') flash = { ok: false, text: TOO_FAST }
    if ((m === 'added' || m === 'already') && p) {
      const model = await getModel(db.reads, p)
      if (model) {
        flash = { ok: true, text: m === 'added' ? `${model.name} is on the stock list. Thanks: on to the next.` : `${model.name} is on the list already, so it wasn't added again.` }
        // Said once, however often the page is opened again; what it was missing is filled in, and its photo put on when it has none (ADR 0219).
        const kept = m === 'already' && k ? held.get(k) : undefined
        if (kept && kept.personId === person.id) {
          held.delete(k!)
          const filled = await fillIn(req, person, model, kept.draft, kept.photos)
          if (filled.length) flash = { ok: true, text: `${model.name} is on the list already, so it wasn't added again. Filled in ${inWords(filled)}.` }
          did(person, model.name, true)
        }
      }
    }
    const status = await productReadStatus(assistant)
    const enough = status.ok ? assistant.pace.enough(reader(person)) : undefined
    return reply.type('text/html').send(
      // Why it can't is said only when it is theirs (as many as a day allows): how the office has Claude set up, switched or
      // limited is for the office's own screens (audit of 1 January 2027).
      renderAddStart({ base: base(req, person.linkToken), reads: status.ok && !enough, why: enough, office: await officeFor(db), flash, added: done.get(person.id) })
    )
  })

  /** Whose reads a link's are counted as (ADR 0359). */
  const reader = (person: Person) => `link:${person.id}`
  const slow = (reply: FastifyReply, person: Person) => reply.redirect(`/f/${person.linkToken}/add?m=slow`, 303)

  const inWords = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

  /**
   * A product on the list that a photo showed (ADR 0219): what the form says that it has nothing for is filled in, and the photo goes
   * on it when it has none, both waiting for the office to look over. Says what was filled in; nothing when nothing was.
   */
  const fillIn = async (req: FastifyRequest, person: Person, model: NonNullable<Awaited<ReturnType<typeof getModel>>>, draft?: ProductDraft, photos: Buffer[] = []) => {
    const words: string[] = []
    const made = draft && addArgsOf(draft, model.id)
    const fill = made && made.reason === undefined ? fillOf(model, made.args) : {}
    const device = describeDevice(req.headers['user-agent'])
    if (Object.keys(fill).length) {
      const result = await applyMutation(db, `link:${person.id}`, { id: newId(), name: 'model.fill', args: { id: model.id, ...fill }, createdAt: new Date().toISOString() }, { via: 'link', device })
      if (result.status !== 'rejected') words.push(...fillWords(fill))
    }
    if (photos.length && files.on && !model.photo) {
      const put = await putPhotos(model.id, photos, { link: person.id, device })
      if (put) words.push(put === 1 ? 'a photo' : `${put} photos`)
    }
    if (words.length) onChange()
    return words
  }

  /**
   * An item's photos put on its product, the first as its cover (ADR 0233), all waiting for the office to look over. How many went up:
   * none when it had a photo already or they couldn't go.
   */
  const putPhotos = async (id: string, photos: Buffer[], who: Who) => {
    let put = 0
    try {
      await putProductPhoto(db, files, id, photos[0]!, 'jpeg', who, true)
      put++
      for (const p of photos.slice(1)) {
        await addProductPhoto(db, files, id, p, 'jpeg', who, true)
        put++
      }
    } catch (err) {
      // It had a photo already, or one couldn't go up: the product is added all the same, and the office can put a photo on it.
      if (!(err instanceof Refused)) reportError(err, { route: '/f/:token/add', method: 'POST' })
    }
    return put
  }

  /** The page listing what a photo showed (ADR 0219). */
  const severalPage = async (req: FastifyRequest, person: Person, g: string, flashed?: { ok: boolean; text: string }, choices?: Map<number, string>, names?: Map<number, string>) => {
    const group = groups.get(g)!
    const all = await models()
    const rows: SeveralRow[] = group.items.map((r, n) => {
      const alike = alikeProducts(all, { name: r.name, maker: r.maker, model: r.model, sameAs: r.sameAs, lengthM: r.lengthM })
      const named = r.sameAs.trim().toLowerCase()
      const same = named ? alike.find((m) => m.name.trim().toLowerCase() === named) : undefined
      const choice = choices?.get(n) ?? (same ? `same:${same.id}` : r.known && group.drafts[n]!.name ? 'add' : 'skip')
      return {
        name: names?.get(n) ?? group.drafts[n]!.name,
        seen: r.seen,
        sure: r.sure,
        choice,
        alike: alike.map((m) => ({ id: m.id, name: m.lengthM ? `${m.name} (${m.lengthM} m)` : m.name })),
      }
    })
    return renderAddSeveral({ base: base(req, person.linkToken), id: g, rows, office: await officeFor(db), flash: flashed })
  }

  /** Whose link a form is being sent on, found before its body is read. */
  const sender = new WeakMap<FastifyRequest, Person>()

  // The first page's form: photos and what's typed (multipart from the photo form, plain from the typed one), read by Claude.
  const readPage = async (req: Req, person: Person, id: string, photos: Buffer[], typed: string): Promise<string> => {
    // Put last, as its newest, also when the same form is sent again.
    if (photos[0]) held.delete(id)
    if (photos[0]) held.set(id, { personId: person.id, photos, until: Date.now() + HELD_MS })
    // This link's older photos are let go for its new ones, and the oldest of all when there's too much (ADR 0359).
    letGo(MOST_HELD_A_LINK, person.id)
    tidy()
    const draft = { ...blankDraft('other'), name: typed }
    const status = await productReadStatus(assistant)
    if (!status.ok) return checkPage(req, person, { id, draft })
    // One at a time for each person, and so many in a day (ADR 0359): past that, it's filled in by hand.
    const paced = assistant.pace.begin(reader(person))
    if (paced) return checkPage(req, person, { id, draft, unread: paced.why, again: paced.wait })
    try {
      const r = await readProduct(assistant, { photos: photos.map((b) => ({ type: 'image/jpeg' as const, data: b.toString('base64') })), typed })
      const all = await models()
      const categories = [...new Set(all.map((x) => x.category.trim()).filter(Boolean))]
      // Several things in one photo (ADR 0219): listed together, the photo let go, as each goes without one.
      if (r.items.length > 1) {
        held.delete(id)
        groups.set(id, { personId: person.id, items: r.items, drafts: r.items.map((x) => draftOf(x, categories)), until: Date.now() + HELD_MS })
        return await severalPage(req, person, id)
      }
      const filled = draftOf(r.reading, categories)
      const kept = held.get(id)
      // What Claude found, to fill in a product on the list should it be one.
      held.set(id, { ...(kept ?? { personId: person.id, photos: [] }), draft: filled, until: Date.now() + HELD_MS })
      return await checkPage(req, person, { id, draft: { ...filled, name: filled.name || typed }, reading: r.reading })
    } catch (err) {
      if (!(err instanceof NoAnswer)) reportError(err, { route: '/f/:token/add/read', method: 'POST' })
      const unread = err instanceof NoAnswer ? err.message : 'Claude couldn’t read it just now.'
      return await checkPage(req, person, { id, draft, unread, again: true })
    } finally {
      assistant.pace.end(reader(person))
    }
  }
  /** A form being read now, by whose it is and its id: sent twice (a double tap), it is read once and both are answered with it. */
  const reading = new Map<string, Promise<string>>()
  const read = async (req: Req, reply: FastifyReply, person: Person, id: string, photos: Buffer[], typed: string) => {
    const key = `${person.id}:${id}`
    let page = reading.get(key)
    if (!page) {
      page = readPage(req, person, id, photos, typed).finally(() => reading.delete(key))
      reading.set(key, page)
    }
    return noStore(reply).type('text/html').send(await page)
  }

  void app.register(async (scope) => {
    scope.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: ROUTE_LIMIT }, (_req, body, done) => done(null, body))
    scope.post(
      '/f/:token/add/read',
      {
        bodyLimit: ROUTE_LIMIT,
        // The link is looked up before the body is read, so a made-up link never has photos read into the server's memory for it.
        onRequest: async (req: Req, reply) => {
          const person = await personByToken(db, req.params.token)
          if (!person) return reply.code(404).type('text/html').send(renderGone())
          // Said before the photos are read in, so a link sending again and again is turned away at the door (ADR 0359).
          if (tooFast(person.id)) return slow(reply, person)
          sender.set(req, person)
        },
        errorHandler: (err: FastifyError, req: Req, reply) => {
          if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.redirect(`/f/${encodeURIComponent(req.params.token)}/add`, 303)
          throw err
        },
      },
      async (req: Req, reply) => {
        const person = sender.get(req)!
        const type = String(req.headers['content-type'] ?? '')
        let id = ''
        let typed = ''
        let photos: Buffer[] = []
        if (type.startsWith('multipart/form-data')) {
          try {
            const form = readForm(req.body as Buffer, type, MOST_PRODUCT_PHOTOS)
            id = form.fields.id ?? ''
            typed = form.fields.typed ?? ''
            photos = form.files.filter((f) => f.length > 0 && f.length <= MAX_FILE_BYTES && isJpeg(f))
          } catch (err) {
            if (err instanceof NotAForm) return reply.redirect(`/f/${person.linkToken}/add`, 303)
            throw err
          }
        } else {
          const form = (req.body ?? new URLSearchParams()) as Form
          id = form.get('id') ?? ''
          typed = form.get('typed') ?? ''
        }
        typed = typed.replace(/\s+/g, ' ').trim().slice(0, 300)
        if (!/^[\w-]{8,40}$/.test(id)) id = newId()
        if (!photos.length && typed.length < 2) return reply.redirect(`/f/${person.linkToken}/add`, 303)
        return read(req, reply, person, id, photos, typed)
      }
    )
  })

  // One of several from a photo, opened on its own (ADR 0219): the usual form, its "already" and Add product as for one item.
  app.get('/f/:token/add/one', async (req: FastifyRequest<{ Params: { token: string }; Querystring: { g?: string; i?: string } }>, reply) => {
    noStore(reply)
    const person = await personByToken(db, req.params.token)
    if (!person) return reply.code(404).type('text/html').send(renderGone())
    tidy()
    const group = groups.get(req.query.g ?? '')
    const n = Number(req.query.i)
    if (!group || group.personId !== person.id || !Number.isInteger(n) || !group.drafts[n]) return reply.redirect(`/f/${person.linkToken}/add`, 303)
    const id = `${req.query.g}-${n}`
    held.set(id, { personId: person.id, photos: [], draft: group.drafts[n], until: Date.now() + HELD_MS })
    return reply.type('text/html').send(await checkPage(req, person, { id, draft: group.drafts[n]!, reading: group.items[n] }))
  })

  // The list's form (ADR 0219): each row added, said to be one on the list and filled in, or left out, in one go.
  app.post('/f/:token/add/several', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return reply.code(404).type('text/html').send(renderGone())
    if (tooFast(person.id)) return slow(reply, person)
    tidy()
    const form = (req.body ?? new URLSearchParams()) as Form
    const g = form.get('id') ?? ''
    const group = groups.get(g)
    if (!group || group.personId !== person.id) return reply.redirect(`/f/${person.linkToken}/add`, 303)
    const device = describeDevice(req.headers['user-agent'])
    const choices = new Map<number, string>()
    const names = new Map<number, string>()
    const problems: string[] = []
    let added = 0
    let already = 0
    const filledOn: string[] = []
    const left: number[] = []
    for (const [n, draft] of group.drafts.entries()) {
      const choice = form.get(`c${n}`) ?? 'skip'
      const name = (form.get(`n${n}`) ?? draft.name).replace(/\s+/g, ' ').trim().slice(0, 200)
      choices.set(n, choice)
      names.set(n, name)
      if (choice === 'skip') continue
      if (choice.startsWith('same:')) {
        const model = await getModel(db.reads, choice.slice(5))
        if (!model || model.mistake) {
          problems.push(`${name || 'One'}: that product isn't on the list any more.`)
          left.push(n)
          continue
        }
        const words = await fillIn(req, person, model, draft)
        if (words.length) filledOn.push(model.name)
        did(person, model.name, true)
        already++
        continue
      }
      const id = `${g}-${n}`
      if (await getModel(db.reads, id)) {
        added++
        continue
      }
      const made = addArgsOf({ ...draft, name }, id)
      if (made.reason !== undefined) {
        problems.push(`${name || 'One'}: ${made.reason}`)
        left.push(n)
        continue
      }
      const result = await applyMutation(db, `link:${person.id}`, { id: newId(), name: 'model.add', args: made.args, createdAt: new Date().toISOString() }, { via: 'link', device })
      if (result.status === 'rejected') {
        problems.push(`${name}: ${result.reason.message}`)
        left.push(n)
        continue
      }
      did(person, made.args.name, false)
      added++
    }
    if (added || already) onChange()
    const said = [added && `${added === 1 ? 'One product' : `${added} products`} added`, already && `${already} already on the list${filledOn.length ? `, with what ${filledOn.length === 1 ? 'it was' : 'they were'} missing filled in` : ''}`].filter(Boolean).join(', ')
    if (problems.length) {
      // What couldn't be added stays on the list, with why; the rest is done.
      group.items = left.map((n) => group.items[n]!)
      group.drafts = left.map((n) => ({ ...group.drafts[n]!, name: names.get(n)! }))
      const keep = new Map(left.map((n, at) => [at, choices.get(n)!]))
      const text = `${said ? `${said}. ` : ''}${problems.join(' ')}`
      return noStore(reply).code(422).type('text/html').send(await severalPage(req, person, g, { ok: false, text }, keep))
    }
    groups.delete(g)
    return reply.redirect(`/f/${person.linkToken}/add?${new URLSearchParams({ m: 'several', s: said || 'Nothing added: every one was left out.' })}`, 303)
  })

  // The second page's form: the product, added as anyone adds one, waiting for the office to look over, and the photo put on it.
  app.post('/f/:token/add', async (req: Req, reply) => {
    const person = await personByToken(db, req.params.token)
    if (!person) return reply.code(404).type('text/html').send(renderGone())
    if (tooFast(person.id)) return slow(reply, person)
    const form = (req.body ?? new URLSearchParams()) as Form
    const given = form.get('id') ?? ''
    const id = /^[\w-]{8,40}$/.test(given) ? given : newId()
    // Sent twice (a double tap, the browser sending it again): the first added it.
    if (await getModel(db.reads, id)) return reply.redirect(`/f/${person.linkToken}/add?${new URLSearchParams({ m: 'added', p: id })}`, 303)
    const draft = draftFromForm(form)
    const refuse = async (text: string) => noStore(reply).code(422).type('text/html').send(await checkPage(req, person, { id, draft, flash: { ok: false, text } }))
    const made = addArgsOf(draft, id)
    if (made.reason !== undefined) return refuse(made.reason)
    const result = await applyMutation(db, `link:${person.id}`, { id: newId(), name: 'model.add', args: made.args, createdAt: new Date().toISOString() }, { via: 'link', device: describeDevice(req.headers['user-agent']) })
    if (result.status === 'rejected') return refuse(result.reason.message)
    const photo = held.get(id)
    if (photo?.photos.length && photo.personId === person.id && files.on) await putPhotos(id, photo.photos, { link: person.id, device: describeDevice(req.headers['user-agent']) })
    held.delete(id)
    did(person, made.args.name, false)
    onChange()
    return reply.redirect(`/f/${person.linkToken}/add?${new URLSearchParams({ m: 'added', p: id })}`, 303)
  })
}
