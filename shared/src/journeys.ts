import { screenWords, VISIT_IDLE_MS } from './use.ts'

/**
 * The journeys the app was drawn for, set beside the ones people take
 * (ADR 0218). Each is a piece of work done in one sitting, written as the
 * steps the app expects in order: a screen opened, or a thing done (a
 * command the history already keeps). They come from the map of user
 * flows of 13 November 2026 (docs/user-flows-2026-11-13.md); a route there
 * that changes is changed here.
 *
 * What is read against them is the record of screens opened (ADR 0215)
 * with the history's actions placed among them by device and time, a
 * visit at a time. So a journey is counted, never a person.
 */

/** One step: any of these screens opened, or any of these things done. A screen ending in `*` is it and all below it. */
export interface JourneyStep {
  label: string
  screens?: readonly string[]
  did?: readonly string[]
}

export interface Journey {
  key: string
  name: string
  /** Who the flows map says does it. */
  who: string
  /** Where it is on the flows map. */
  from: string
  steps: readonly JourneyStep[]
}

const JOBS_VIEWS = ['#jobs', '#jobs/board', '#jobs/calendar', '#jobs/plan*'] as const

export const JOURNEYS: readonly Journey[] = [
  {
    key: 'new-job',
    name: 'Start a job',
    who: 'Office, directors',
    from: 'The job, start to finish › New',
    steps: [
      { label: 'Opened Jobs', screens: JOBS_VIEWS },
      { label: 'Made the job', did: ['project.create'] },
      { label: 'Opened the job', screens: ['#jobs/:id*'] },
    ],
  },
  {
    key: 'kit',
    name: 'Put kit on a job',
    who: 'Office, heads of department',
    from: 'Kit, vans and the warehouse › Plan',
    steps: [
      { label: 'Opened the job’s Kit', screens: ['#jobs/:id/kit'] },
      { label: 'Added kit', did: ['kit.add', 'kit.fromNotes'] },
    ],
  },
  {
    key: 'quote',
    name: 'Make a quote and send it',
    who: 'Office',
    from: 'Quoting and the client › Start, Draft, Send',
    steps: [
      { label: 'Opened the quote', screens: ['#jobs/:id/quote', '#quotes/new'] },
      { label: 'Saved the quote', did: ['quote.save'] },
      { label: 'Sent it, or made its PDF', did: ['quote.sent'] },
    ],
  },
  {
    key: 'answer',
    name: 'Record the client’s answer',
    who: 'Office',
    from: 'Quoting and the client › Answer',
    steps: [
      { label: 'Opened To follow up', screens: ['#jobs/money/follow-up'] },
      { label: 'Opened the job’s quote', screens: ['#jobs/:id/quote'] },
      { label: 'Recorded the answer', did: ['quote.answer'] },
    ],
  },
  {
    key: 'crew',
    name: 'Ask crew for a job',
    who: 'Office, heads of department',
    from: 'Booking crew › Ask',
    steps: [
      { label: 'Opened the job’s Crew', screens: ['#jobs/:id/crew'] },
      { label: 'Added a role', did: ['call.create'] },
      { label: 'Offered it', did: ['offer.send'] },
    ],
  },
  {
    key: 'pick',
    name: 'Scan a job’s kit out or back',
    who: 'Warehouse, heads of department',
    from: 'Kit, vans and the warehouse › Out, Back',
    steps: [
      { label: 'Opened the pick list', screens: ['#jobs/:id/pick'] },
      // One journey for both ways: the screen is the same, and which way was meant can't be read from opening it.
      { label: 'Scanned or counted kit out or back', did: ['move.record:out', 'move.record:in'] },
    ],
  },
  {
    key: 'count',
    name: 'Count stock',
    who: 'Warehouse, heads of department',
    from: 'Side flows › Stock and catalogue',
    steps: [
      { label: 'Opened Counting', screens: ['#stock/count'] },
      { label: 'Began a count', did: ['count.begin'] },
      { label: 'Counted something', did: ['count.record'] },
      { label: 'Finished the count', did: ['count.end'] },
    ],
  },
  {
    key: 'add-product',
    name: 'Add a product',
    who: 'Office, heads of department, warehouse',
    from: 'Side flows › Stock and catalogue',
    steps: [
      { label: 'Opened Add', screens: ['#stock/add'] },
      { label: 'Added it', did: ['model.create', 'model.add'] },
    ],
  },
  {
    key: 'leave',
    name: 'Ask for time off',
    who: 'Staff crew',
    from: 'Side flows › Leave',
    steps: [
      { label: 'Opened Leave', screens: ['#crew/leave'] },
      { label: 'Asked', did: ['leave.request', 'lieu.log'] },
    ],
  },
]

/** Every thing done that some journey has as a step: what the server reads from the history for them. */
export const JOURNEY_ACTIONS: readonly string[] = [...new Set(JOURNEYS.flatMap((j) => j.steps.flatMap((s) => s.did ?? [])))]

/** One thing in a visit: a screen opened (its shape) or a thing done (the command's name). */
export interface UseEvent {
  at: number
  kind: 'screen' | 'did'
  what: string
}

const onScreen = (pattern: string, screen: string) => (pattern.endsWith('*') ? screen === pattern.slice(0, -1) || screen.startsWith(`${pattern.slice(0, -1)}/`) : screen === pattern)
const fits = (step: JourneyStep, e: UseEvent) => (e.kind === 'screen' ? (step.screens ?? []).some((p) => onScreen(p, e.what)) : (step.did ?? []).includes(e.what))

/** How one visit went against a journey; nothing when the visit never started it. */
export interface JourneyWalk {
  /** The last step reached, from 0. The journey was finished when it is the last. */
  reached: number
  /** Milliseconds from the first step to the last reached. */
  took: number
  /** Unfinished: the screen opened next that wasn't the step stopped at; `null` when the visit ended there. */
  next?: string | null
  /** Screens opened on the way that are no step of the journey. */
  aside: string[]
}

/** Walk one visit's events, in order, along a journey: the first time it is started, as far as it got. */
export function walkJourney(journey: Journey, events: readonly UseEvent[]): JourneyWalk | undefined {
  const start = events.findIndex((e) => fits(journey.steps[0]!, e))
  if (start < 0) return undefined
  const last = journey.steps.length - 1
  let reached = 0
  let reachedAt = start
  const aside = new Set<string>()
  for (let i = start + 1; i < events.length && reached < last; i++) {
    const e = events[i]!
    if (fits(journey.steps[reached + 1]!, e)) {
      reached++
      reachedAt = i
    } else if (e.kind === 'screen' && !journey.steps.some((s) => fits(s, e))) aside.add(e.what)
  }
  const walk: JourneyWalk = { reached, took: events[reachedAt]!.at - events[start]!.at, aside: [...aside] }
  if (reached < last) {
    const here = journey.steps[reached]!
    walk.next = events.slice(reachedAt + 1).find((e) => e.kind === 'screen' && !fits(here, e))?.what ?? null
  }
  return walk
}

/** What was seen of one journey over a stretch of days. */
export interface JourneySeen {
  key: string
  name: string
  who: string
  from: string
  /** Each step in order, with how many visits got that far. The first is how many started. */
  steps: { label: string; reached: number }[]
  /** Minutes from the first step to the last, for the visit in the middle of those that finished. */
  minutes: number | null
  /** Where the visits that didn't finish stopped, by the last step reached, and the screen each opened next (`null`: the visit ended). */
  stops: { step: number; count: number; next: { screen: string | null; count: number }[] }[]
  /** Screens opened on the way that the journey doesn't have, by how many visits opened them, the most first. */
  aside: { screen: string; count: number }[]
}

export interface UseJourneys {
  days: number
  /** Visits by staff in the stretch that any of this was read from. */
  visits: number
  journeys: JourneySeen[]
}

const most = <K>(counts: Map<K, number>, top: number) => [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, top)

/** Read every visit against every journey. */
export function journeysSeen(visits: readonly (readonly UseEvent[])[], journeys: readonly Journey[] = JOURNEYS): JourneySeen[] {
  return journeys.map((journey) => {
    const walks = visits.map((v) => walkJourney(journey, v)).filter((w): w is JourneyWalk => !!w)
    const last = journey.steps.length - 1
    const took = walks.filter((w) => w.reached === last).map((w) => w.took).sort((a, b) => a - b)
    const aside = new Map<string, number>()
    for (const w of walks) for (const s of w.aside) aside.set(s, (aside.get(s) ?? 0) + 1)
    const stops = journey.steps.slice(0, last).flatMap((_, step) => {
      const here = walks.filter((w) => w.reached === step)
      if (!here.length) return []
      const next = new Map<string | null, number>()
      for (const w of here) next.set(w.next ?? null, (next.get(w.next ?? null) ?? 0) + 1)
      return [{ step, count: here.length, next: most(next, 4).map(([screen, count]) => ({ screen, count })) }]
    })
    return {
      key: journey.key,
      name: journey.name,
      who: journey.who,
      from: journey.from,
      steps: journey.steps.map((s, i) => ({ label: s.label, reached: walks.filter((w) => w.reached >= i).length })),
      minutes: took.length ? Math.round(took[Math.floor((took.length - 1) / 2)]! / 6000) / 10 : null,
      stops,
      aside: most(aside, 5).map(([screen, count]) => ({ screen, count })),
    }
  })
}

/**
 * Put the history's actions among a device's screens: each goes to the
 * visit of the last screen that device opened before it, when that was
 * within the time a visit lasts. An action with no screen near it (sent
 * from a link, or before screens were recorded) belongs to no visit.
 */
export function visitsOf(screens: readonly { at: number; visit: string; client: string | null; screen: string }[], actions: readonly { at: number; client: string; name: string }[]): Map<string, UseEvent[]> {
  const visits = new Map<string, UseEvent[]>()
  const byClient = new Map<string, { at: number; visit: string }[]>()
  for (const s of [...screens].sort((a, b) => a.at - b.at)) {
    const events = visits.get(s.visit) ?? []
    if (!events.length) visits.set(s.visit, events)
    events.push({ at: s.at, kind: 'screen', what: s.screen })
    if (s.client) {
      const list = byClient.get(s.client) ?? []
      if (!list.length) byClient.set(s.client, list)
      list.push({ at: s.at, visit: s.visit })
    }
  }
  for (const a of actions) {
    const list = byClient.get(a.client)
    if (!list) continue
    // The last screen at or before the action.
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[mid]!.at <= a.at) lo = mid + 1
      else hi = mid
    }
    const before = list[lo - 1]
    if (!before || a.at - before.at > VISIT_IDLE_MS) continue
    visits.get(before.visit)!.push({ at: a.at, kind: 'did', what: a.name })
  }
  // A screen and an action at the same moment: the screen was there first.
  for (const events of visits.values()) events.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === 'screen' ? -1 : 1))
  return visits
}

const sentence = (word: string) => word[0]!.toUpperCase() + word.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()

/** A thing done, in words for the download: "offer.send" is "Offer: send". The name itself stays beside it. */
export function actionWords(name: string): string {
  const [thing = '', act = ''] = name.split('.')
  return act ? `${sentence(thing)}: ${act.replace(':', ' ').replace(/([A-Z])/g, ' $1').toLowerCase()}` : name
}

/** One event in words, whichever kind it is. */
export const eventWords = (e: Pick<UseEvent, 'kind' | 'what'>) => (e.kind === 'screen' ? screenWords(e.what) : actionWords(e.what))
