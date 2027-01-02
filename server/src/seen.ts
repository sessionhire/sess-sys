import { checkedOf, namesInWords, readFor, sameValue, type Mutation } from '@sh/shared'
import type { Queryable } from './db.ts'
import { Refused } from './kernel.ts'

/**
 * An edit made against an old copy isn't saved over a newer one (audit, 18
 * October 2026). Changes used to apply in the order they arrived, so a job
 * sheet typed on a phone with no signal on Monday replaced the office's
 * version from Tuesday when the phone came back, and neither said so.
 *
 * A device now says how far its copy had read the feed when the person made
 * the change (`seen`). For each field the change sets, the feed says whether
 * anyone else changed it after that:
 *
 * - nobody did: the change applies, as before;
 * - someone did, and it's already what this change sets: nothing to lose;
 * - someone did, and this change leaves it as the person saw it (a whole
 *   record saved from a form, a venue or a person): theirs is kept;
 * - someone did, and this change sets something else: the whole change is
 *   turned down as a conflict, in words, and the device keeps what was
 *   typed for the person to copy.
 *
 * A field is settled together with what travels with it (`with` in
 * shared/src/checked.ts): a place with the room and the drawing it was given
 * on, a screen's width with its panels across. Kept or turned down as one,
 * so a record is never left half one person's and half the other's (audit,
 * 1 January 2027).
 *
 * The device's own earlier changes, in the feed after what it had read,
 * are what it was showing, so they never count against it. A change from an
 * older version of the app says nothing, and applies in arrival order as it
 * always did.
 *
 * A record someone else took away since the device's copy isn't brought back by a save of that copy (ADR 0366; audit of
 * 1 January 2027): most saves make the record when it isn't there, so a rigging point, a task or a supplier removed by one
 * person came back, answered as saved, when another saved what they still had open. Such a save is turned down in words.
 * One the device itself took away, or took away before the copy it was looking at, is the person's to put back.
 *
 * Which fields each command sets, and what they're called, is in
 * shared/src/checked.ts, with every command that has none and why. A form
 * left open while the device heard of someone else's change is the device's
 * own to catch, before it sends (ADR 0304): by then its copy has read past it.
 */

type Data = Record<string, unknown>

/**
 * What others have done to a record since a device's copy of it: each field as the person was looking at it (the copy, with
 * this device's own changes over it), which of them someone else has changed, and as they are now. Nothing when nobody else
 * has been at it, which is nearly always and one indexed look, or when it has gone, which the command's own check says.
 */
async function sinceTheirCopy(tx: Queryable, clientId: string, seen: number, at: { entity: string; id: string }, fields: readonly string[], read: (d: Data | null | undefined) => Data | undefined) {
  const { rows: since } = await tx.query<{ data: Data | null; own: boolean }>(
    `SELECT c.data, coalesce(m.client_id = $3, false) AS own
       FROM changes c LEFT JOIN mutations m ON m.id = c.mutation_id
      WHERE c.entity_id = $2 AND c.entity = $1 AND c.seq > $4
      ORDER BY c.seq`,
    [at.entity, at.id, clientId, seen]
  )
  if (!since.some((r) => !r.own)) return undefined
  const { rows: before } = await tx.query<{ data: Data | null }>(`SELECT data FROM changes WHERE entity_id = $2 AND entity = $1 AND seq <= $3 ORDER BY seq DESC LIMIT 1`, [at.entity, at.id, seen])
  let now = read(before[0]?.data)
  const saw: Data = Object.fromEntries(fields.map((f) => [f, now?.[f]]))
  const theirs = new Set<string>()
  for (const r of since) {
    const next = read(r.data)
    for (const f of fields) {
      if (sameValue(now?.[f], next?.[f])) continue
      if (r.own) saw[f] = next?.[f]
      else theirs.add(f)
    }
    now = next
  }
  return now && { saw, theirs, now }
}

/**
 * Turns a save down when someone else has taken its record away since the device's copy of it: the newest word on it in the
 * feed, after what the device had read, is that it went, and not by this device. Only for a save that would make the record
 * again (`removedBy`); the rest say it has gone themselves.
 */
async function refuseIfRemovedSince(tx: Queryable, clientId: string, seen: number, checked: NonNullable<ReturnType<typeof checkedOf>>, id: string) {
  const { rows } = await tx.query<{ op: string; own: boolean }>(
    `SELECT c.op, coalesce(m.client_id = $3, false) AS own
       FROM changes c LEFT JOIN mutations m ON m.id = c.mutation_id
      WHERE c.entity_id = $2 AND c.entity = $1 AND c.seq > $4
      ORDER BY c.seq DESC LIMIT 1`,
    [checked.entity, id, clientId, seen]
  )
  if (rows[0]?.op !== 'delete' || rows[0].own) return
  const { rows: was } = await tx.query<{ data: Data | null }>(`SELECT data FROM changes WHERE entity_id = $2 AND entity = $1 AND op = 'put' ORDER BY seq DESC LIMIT 1`, [checked.entity, id])
  throw new Refused({ code: 'conflict', message: removedSince(checked.what(was[0]?.data ?? undefined)) })
}

/** Said to whoever saved a copy of something that someone else had removed. `what` is the record in words: "the task “Order gaffer”". */
export const removedSince = (what: string) => `Someone removed ${what} on another device before your change got here, so it wasn't put back. Add it again if it's still wanted.`

/**
 * The change's arguments as they should be applied: as sent, or with a field
 * the person didn't touch given what someone else has put there since.
 * Throws `Refused` when the person changed a field someone else changed too.
 */
export async function notOverwriting<A extends Data>(tx: Queryable, clientId: string, m: Pick<Mutation, 'name' | 'seen'>, args: A, opts: { seesRates: boolean }): Promise<A> {
  const checked = checkedOf(m.name)
  const { seen } = m
  const id = checked?.idOf ? checked.idOf(args) : args.id
  if (!checked || seen === undefined || typeof id !== 'string') return args
  // A draft's save that says what it began from is merged with what changed since, line by line (ADR 0113), not turned down.
  if (m.name === 'quote.save' && args.base !== undefined) return args
  if (checked.removedBy) await refuseIfRemovedSince(tx, clientId, seen, checked, id)
  const fields = Object.keys(checked.fields).filter((f) => args[f] !== undefined && (f !== 'dayRateCents' || opts.seesRates))
  if (!fields.length) return args

  const out: Data = { ...args }
  const clash: string[] = []
  // A field with what travels with it: one thing to the person who set them, so one thing here. One the change doesn't
  // carry (an app from before it existed) is left as the record has it, which the command does itself.
  const withIts = (f: string) => [f, ...((checked.with as Record<string, readonly string[]> | undefined)?.[f] ?? []).filter((c) => args[c] !== undefined)]
  const settle = (of: readonly string[], since: Awaited<ReturnType<typeof sinceTheirCopy>>) => {
    if (!since) return
    for (const f of of) {
      const all = withIts(f)
      if (!all.some((g) => since.theirs.has(g)) || all.every((g) => sameValue(args[g], since.now[g]))) continue
      if (all.some((g) => !sameValue(args[g], since.saw[g]))) clash.push(checked.fields[f]!)
      else
        for (const g of all) {
          if (since.now[g] === undefined) delete out[g]
          else out[g] = since.now[g]
        }
    }
  }
  let record: Data | undefined
  // The one field a record may keep with another: a certificate's card, its day.
  if (checked.elsewhere) {
    const { rows } = await tx.query<{ data: Data | null }>(`SELECT data FROM changes WHERE entity_id = $2 AND entity = $1 ORDER BY seq DESC LIMIT 1`, [checked.entity, id])
    record = rows[0]?.data ?? undefined
    const at = checked.elsewhere({ ...record, ...args })
    if (at && fields.includes(at.field)) {
      fields.splice(fields.indexOf(at.field), 1)
      settle([at.field], await sinceTheirCopy(tx, clientId, seen, at, [at.field], (d) => (d ? { [at.field]: at.read(d) } : undefined)))
    }
  }
  const watched = [...new Set(fields.flatMap(withIts))]
  const since = await sinceTheirCopy(tx, clientId, seen, { entity: checked.entity, id }, watched, (d) => readFor(checked, d, args))
  settle(fields, since)
  if (clash.length)
    throw new Refused({
      code: 'conflict',
      message: `Someone changed the ${namesInWords(clash)} ${checked.joined ?? 'of'} ${checked.what(since?.now ?? record)} on another device before your change got here, so it wasn't saved over theirs. Check what's there now and make your change again.`,
    })
  return out as A
}
