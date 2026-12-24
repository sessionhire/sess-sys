import { hereMessage, type UseHere } from '@sh/shared'

/**
 * Who has the app open this minute and on which screen (ADR 0318), as their
 * devices say on the live connection. In this server's memory and nowhere
 * else: it goes when the connection does, nothing of it is written down, and
 * after a restart each device says it again as it connects. Nothing here asks
 * anything of the database.
 */

interface Said {
  userId: string | null
  screen: string
  desk: boolean
  looking: boolean
  openedAt: number
}

/** Far longer than any message a device sends here. */
const LONGEST = 1_000

export class Here {
  private readonly said = new Map<object, Said>()

  constructor(private readonly now: () => number = Date.now) {}

  /** What a device sent on its live connection. Anything that isn't a screen is ignored: it's only ever a hint. */
  hear(socket: object, userId: string | null, raw: string) {
    if (raw.length > LONGEST) return
    let json: unknown
    try {
      json = JSON.parse(raw)
    } catch {
      return
    }
    const message = hereMessage.safeParse(json)
    if (!message.success) return
    const { screen, desk, looking, ago } = message.data
    if (screen === null) return this.gone(socket)
    this.said.set(socket, { userId, screen, desk, looking, openedAt: this.now() - ago })
  }

  gone(socket: object) {
    this.said.delete(socket)
  }

  /**
   * Each account with the app open and its screens, the ones being looked at
   * first, then the latest opened. The same screen in two tabs is one. With
   * sign-in off there's no account, so each connection stands alone.
   */
  people(): { userId: string | null; places: UseHere[] }[] {
    const now = this.now()
    const by = new Map<unknown, { userId: string | null; places: Map<string, Said> }>()
    for (const [socket, s] of this.said) {
      const key = s.userId ?? socket
      const person = by.get(key) ?? { userId: s.userId, places: new Map<string, Said>() }
      const place = `${s.screen} ${s.desk}`
      const was = person.places.get(place)
      if (!was || Number(s.looking) - Number(was.looking) > 0 || (s.looking === was.looking && s.openedAt > was.openedAt)) person.places.set(place, s)
      by.set(key, person)
    }
    return [...by.values()].map(({ userId, places }) => ({
      userId,
      places: [...places.values()]
        .sort((a, b) => Number(b.looking) - Number(a.looking) || b.openedAt - a.openedAt)
        .map((s) => ({ screen: s.screen, desk: s.desk, looking: s.looking, minutes: Math.max(0, Math.floor((now - s.openedAt) / 60_000)) })),
    }))
  }
}
