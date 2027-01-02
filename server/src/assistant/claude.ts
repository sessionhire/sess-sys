import Anthropic from '@anthropic-ai/sdk'

/**
 * Asking Claude (ADR 0096), through Anthropic's API, for an answer in a
 * JSON schema. Only this file talks to Anthropic; the routes are given an
 * `Ask` so tests stand in for it without the network.
 */

export interface Asked {
  system: string
  /** What's sent as the person's turn: the enquiry or the quote and what was asked. */
  user: string
  schema: Record<string, unknown>
  maxTokens: number
  /** Photos sent before the words, read as Claude reads any picture (ADR 0203). */
  images?: { type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }[]
  /** How many web searches it may make (ADR 0203); none when left out. */
  searches?: number
  /**
   * The company's stock list, to pick kit from (ADR 0246): sent ahead of `system` and kept at Anthropic for the next
   * ask, as it reads the same until a product changes. Left out, or "", when there's none to send.
   */
  stock?: string
  /** The system prompt is the same from one ask to the next, so it's kept at Anthropic for the next, at a tenth of the price. */
  cacheSystem?: boolean
}

export interface Answer {
  /** The answer as JSON, read but not yet checked. */
  json: unknown
  model: string
  inputTokens: number
  outputTokens: number
  /** Web searches it made, each paid for on top of the words. */
  searches?: number
}

export type Ask = (a: Asked) => Promise<Answer>

/** Claude couldn't give an answer, with a reason for the office. What it cost is counted all the same. */
export class NoAnswer extends Error {
  override name = 'NoAnswer'
  constructor(
    message: string,
    readonly used?: Omit<Answer, 'json'>
  ) {
    super(message)
  }
}

/**
 * Claude couldn't be asked at all (ADR 0364): Anthropic not there, busy, or not taking the key. Nothing to do with what
 * was asked, so whoever asked hears the same words as before, while a reader working through mail stops and waits
 * instead of holding it against the mail in front of it.
 */
export class Unreachable extends NoAnswer {
  override name = 'Unreachable'
  constructor(
    /** Why, for Admin › Status. */
    readonly why: string,
    /** The key itself was turned down, which waiting won't mend. */
    readonly key = false
  ) {
    super('Claude didn’t answer. Try again in a minute.')
  }
}

/**
 * What went wrong asking, as not being reachable; undefined when Anthropic answered that this one ask can't be taken
 * (too long, badly made), which is the ask's own and would be the same next time.
 */
export function unreachable(err: unknown): Unreachable | undefined {
  if (err instanceof NoAnswer) return err instanceof Unreachable ? err : undefined
  const status = typeof (err as { status?: unknown } | null)?.status === 'number' ? (err as { status: number }).status : undefined
  const said = err instanceof Error ? err.message : String(err)
  if (status === 401 || status === 403) return new Unreachable(`Anthropic didn’t accept the key (${status}).`, true)
  // Out of credit comes back as a bad request, though nothing is wrong with what was asked.
  if (/credit balance/i.test(said)) return new Unreachable('Anthropic says the account is out of credit.', true)
  if (status === 429) return new Unreachable('Anthropic said it is being asked too often just now (429).')
  if (status !== undefined && status >= 500) return new Unreachable(`Anthropic is having trouble (${status}).`)
  if (status === 408 || status === 409) return new Unreachable(`Anthropic didn’t finish answering (${status}).`)
  if (status !== undefined) return undefined
  return new Unreachable(/tim(e|ed)[ -]?out/i.test(said) ? 'Anthropic took too long to answer.' : 'Anthropic couldn’t be reached.')
}

export interface ClaudeConfig {
  apiKey: string
  model: string
  /** What it may spend in a month, in US cents. */
  limitCents: number
  /** Stands in for Anthropic in tests. */
  ask?: Ask
}

/** Anthropic's API, asked once with a retry or two for a busy moment; a minute and a half at most. */
export function anthropicAsk(apiKey: string, model: string): Ask {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 90_000 })
  return async ({ system, user, schema, maxTokens, images, searches, cacheSystem, stock }) => {
    // Words alone go as they always did; photos go first, then the words.
    const content: string | Anthropic.ContentBlockParam[] = images?.length
      ? [...images.map((i): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: i.type, data: i.data } })), { type: 'text', text: user }]
      : user
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content }]
    const tools: Anthropic.ToolUnion[] = searches ? [{ type: 'web_search_20260209', name: 'web_search', max_uses: searches }] : []
    const used = { model, inputTokens: 0, outputTokens: 0, searches: 0 }
    let res: Anthropic.Message
    // A turn with searches can pause part way (pause_turn): it's sent back as it is to carry on, a few times at most.
    for (let turn = 0; ; turn++) {
      res = await client.messages.create({
        model,
        max_tokens: maxTokens,
        system: systemOf(system, cacheSystem, stock),
        messages,
        ...(tools.length ? { tools } : {}),
        // Low effort: reading an enquiry into lines is quick work, and the office is waiting on the screen.
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      })
      used.model = res.model
      used.inputTokens += res.usage.input_tokens + (res.usage.cache_creation_input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0)
      used.outputTokens += res.usage.output_tokens
      used.searches += res.usage.server_tool_use?.web_search_requests ?? 0
      if (res.stop_reason !== 'pause_turn' || turn >= 3) break
      messages.push({ role: 'assistant', content: res.content })
    }
    if (res.stop_reason === 'refusal') throw new NoAnswer('Claude wouldn’t answer that one.', used)
    if (res.stop_reason === 'max_tokens') throw new NoAnswer('Claude’s answer was too long to finish. Try a shorter enquiry, or part of it.', used)
    if (res.stop_reason === 'pause_turn') throw new NoAnswer('Claude took too long looking it up. Try again.', used)
    // With searches, the answer is the last text: what comes before it is Claude saying what it's looking for.
    const texts = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : []))
    const text = searches ? (texts.at(-1) ?? '') : texts.join('')
    try {
      return { ...used, json: JSON.parse(text) }
    } catch {
      throw new NoAnswer('Claude’s answer couldn’t be read. Try again.', used)
    }
  }
}

/** What Claude is told: the stock list first, kept for the next ask, then the rest, kept too when asked. */
function systemOf(system: string, cache: boolean | undefined, stock: string | undefined): string | Anthropic.TextBlockParam[] {
  const kept = { cache_control: { type: 'ephemeral' as const } }
  if (!stock) return cache ? [{ type: 'text', text: system, ...kept }] : system
  return [
    { type: 'text', text: stock, ...kept },
    { type: 'text', text: system, ...(cache ? kept : {}) },
  ]
}
