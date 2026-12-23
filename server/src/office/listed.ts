import { emailsOf, QUOTE_SETTINGS_ID, TODO_SETTING_ID, whatsappDigits, WHATSAPP_SETTING_ID, type Person, type WorkDay } from '@sh/shared'
import { readLink } from '../calendar/store.ts'
import type { Queryable } from '../db.ts'
import { getQuoteSettings } from '../finance/store.ts'
import { emit, type Ctx } from '../kernel.ts'
import { getSetting, whatsappSetting } from './store.ts'

/**
 * The settings that list people: who is copied in on every quote email and whose working day differs (ADR 0289), by their
 * record, and who a switch is being tried on, by their number (ADR 0125) or address (ADR 0153). They're lists inside a row,
 * so no column says a person and nothing that asks the database where people are finds them (ADR 0305). Combining two
 * people, erasing one (ADR 0027) and the file of everything kept on someone (ADR 0308) each ask here.
 */

/** Combining people (ADR 0055): on a list as one of the others, they're on it as the one kept, once. A working day of the kept one's own stands. */
export async function combineInSettings(ctx: Ctx, intoId: string, ids: readonly string[]): Promise<void> {
  const cc = (await getQuoteSettings(ctx.tx))?.quoteCc
  if (cc?.some((id) => ids.includes(id))) await saveCopiedIn(ctx, [...new Set(cc.map((id) => (ids.includes(id) ? intoId : id)))])
  const day = await workDayOf(ctx.tx)
  const other = day && ids.find((id) => id in day.people)
  if (day && other) await saveWorkDay(ctx, { ...day, people: { [intoId]: day.people[other]!, ...without(day.people, ids) } })
}

/**
 * Erasing someone (ADR 0027): off every list by their record or their number. Their address goes with the calendar's own
 * (erasure/places.ts). Back come their numbers as typed on the list, for the history to lose them however they were written.
 */
export async function forgetInSettings(ctx: Ctx, personId: string, phones: readonly string[]): Promise<string[]> {
  const cc = (await getQuoteSettings(ctx.tx))?.quoteCc
  if (cc?.includes(personId)) await saveCopiedIn(ctx, cc.filter((id) => id !== personId))
  const day = await workDayOf(ctx.tx)
  if (day && personId in day.people) await saveWorkDay(ctx, { ...day, people: without(day.people, [personId]) })
  const { testTo } = await whatsappSetting(ctx.tx)
  const theirs = testTo.filter((n) => phones.some((p) => sameNumber(p, n)))
  if (!theirs.length) return []
  await ctx.tx.query('UPDATE settings SET whatsapp_test_to = $2, updated_at = now() WHERE id = $1', [WHATSAPP_SETTING_ID, testTo.filter((n) => !theirs.includes(n))])
  await emit(ctx, 'setting', WHATSAPP_SETTING_ID, await getSetting(ctx.tx, WHATSAPP_SETTING_ID))
  return theirs
}

/** What the lists say of someone, for the file they download. */
export async function listedInSettings(q: Queryable, person: Person) {
  const emails = emailsOf(person)
  return {
    copiedInOnQuoteEmails: !!(await getQuoteSettings(q))?.quoteCc?.includes(person.id),
    minutesInYourWorkingDay: (await workDayOf(q))?.people[person.id] ?? null,
    whatsappOffersTriedOnYou: (await whatsappSetting(q)).testTo.some((n) => sameNumber(person.phone, n)),
    invitesTriedOnYou: !!(await readLink(q))?.tellTo.some((e) => emails.includes(e.trim().toLowerCase())),
  }
}

/** The same mobile, however each was typed. */
const sameNumber = (a: string | null, b: string) => whatsappDigits(a) !== undefined && whatsappDigits(a) === whatsappDigits(b)
const workDayOf = async (q: Queryable): Promise<WorkDay | undefined> => (await getSetting(q, TODO_SETTING_ID))?.workDay
const without = (people: WorkDay['people'], ids: readonly string[]) => Object.fromEntries(Object.entries(people).filter(([id]) => !ids.includes(id)))

async function saveCopiedIn(ctx: Ctx, people: string[]) {
  await ctx.tx.query('UPDATE quote_settings SET quote_cc = $2 WHERE id = $1', [QUOTE_SETTINGS_ID, people])
  await emit(ctx, 'quoteSettings', QUOTE_SETTINGS_ID, await getQuoteSettings(ctx.tx))
}
async function saveWorkDay(ctx: Ctx, day: WorkDay) {
  await ctx.tx.query('UPDATE settings SET work_day = $2, updated_at = now() WHERE id = $1', [TODO_SETTING_ID, JSON.stringify(day)])
  await emit(ctx, 'setting', TODO_SETTING_ID, await getSetting(ctx.tx, TODO_SETTING_ID))
}
