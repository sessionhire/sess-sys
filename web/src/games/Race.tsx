import { AT_ON_STAGE, placeName, raceTime, tableCode, TABLE_SEATS, type GameInfo, type TableAt, type TableSaid } from '@sh/shared'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { C, createRunner, type Phase, type Runner } from './engine.ts'
import { GIG_VENUES, makeGigRace } from './games-c.ts'
import { tellPlayed } from './played.ts'
import { keepSound, soundKept } from './store.ts'
import { joinTable, type TableEnd, type TableLink } from './table.ts'
import './games.css'

/**
 * Get to the gig, raced (ADR 0339): a table of two to six people, each on their own device, running the same venue at
 * once. This screen is the table (open one or join one by its code, see who's at it, start) and the race on it; the
 * server is the referee (server/src/achievements/tables.ts) and table.ts is the connection. The game is the one played
 * alone, told it's a race: the others are drawn where they last said they were, a moment behind, so a slow signal shows
 * as a late ghost and never as a stutter in your own run.
 */

/** How far behind the others are drawn: enough that there are nearly always two sayings of theirs to draw between. */
const BEHIND_MS = 160

interface Ghost {
  was: { t: number; x: number; y: number }
  now: { t: number; x: number; y: number }
  f: number
  step: number
  drawn: number
}

const ENDED: Record<TableEnd, { title: string; line: string }> = {
  gone: { title: 'That table has closed', line: 'Everyone left it, or the code isn’t one. Open a table and share its code.' },
  full: { title: 'That table is full', line: `${TABLE_SEATS} can race at one table. Open another and share its code.` },
  busy: { title: 'No table free', line: 'Too many are open just now. Try again in a minute.' },
  who: {
    title: 'Racing needs your own page',
    line: 'Open your own page on this phone and start any game from it, once. After that a table will know who you are.',
  },
  lost: { title: 'Lost the table', line: 'The signal was gone too long and your seat was given up. Open a table, or join again with the code.' },
  unreached: { title: 'Can’t reach the table', line: 'A race needs signal. Try again when you have some.' },
}

const addressOf = (code: string) => `${location.origin}${location.pathname}#play/gig/race/${code}`

function Seats({ table }: { table: TableSaid }) {
  return (
    <div className="table-seats">
      <h3 id="table-seats">At the table</h3>
      <ul className="rank-list" aria-labelledby="table-seats">
        {table.seats.map((s) => (
          <li key={s.n} className="rank-row table-seat" data-me={s.n === table.you ? '' : undefined} data-away={s.here ? undefined : ''}>
            <span className="table-dot" data-n={s.n} aria-hidden="true" />
            <span>
              {s.name}
              {s.n === table.you ? ' (you)' : ''}
              {s.n === table.host && table.seats.length > 1 ? ', starts the race' : ''}
              {!s.here ? ', away' : ''}
            </span>
            <span className="hint">{s.wins === 0 ? '' : s.wins === 1 ? '1 win' : `${s.wins} wins`}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Race({ info, guest, code: asked }: { info: GameInfo; guest: boolean; code: string }) {
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const runner = useRef<Runner | undefined>(undefined)
  const link = useRef<TableLink | undefined>(undefined)
  const [phase, setPhase] = useState<Phase>('ready')
  const [sound, setSound] = useState(soundKept)
  /** The code being joined, `new` for a table being opened, or none while choosing. */
  const [joining, setJoining] = useState<string | undefined>(asked || undefined)
  const [table, setTable] = useState<TableSaid | undefined>()
  const [live, setLive] = useState(true)
  const [ended, setEnded] = useState<TableEnd | undefined>()
  const [typed, setTyped] = useState('')
  const [refused, setRefused] = useState(false)
  const [shared, setShared] = useState('')
  /** Seconds to Go, while a race is counted in. */
  const [count, setCount] = useState<number | undefined>()

  // What the game is told and tells, for the race that's on. The runner makes its game from whatever is here at Start.
  const ghosts = useRef(new Map<number, Ghost>())
  const race = useRef({ no: 0, level: 1, seed: 0, doorsAt: 0, you: 0, names: new Map<number, string>(), stageAs: 0 })
  const hooks = useRef({
    get level() {
      return race.current.level
    },
    get seed() {
      return race.current.seed
    },
    others() {
      const at = performance.now() - BEHIND_MS
      const list: { x: number; y: number; f: number; step: number; name: string; col: string }[] = []
      const cols = [C.audio, C.light, C.video, C.good, C.pale, C.warn]
      for (const [n, g] of ghosts.current) {
        if (n === race.current.you) continue
        const span = g.now.t - g.was.t
        // A fall puts a runner back at a lamp: that's a jump, not a slide across the venue.
        const jumped = Math.abs(g.now.x - g.was.x) > 6
        const k = jumped || span <= 0 ? 1 : Math.max(0, Math.min(1, (at - g.was.t) / span))
        const x = g.was.x + (g.now.x - g.was.x) * k
        const y = g.was.y + (g.now.y - g.was.y) * k
        g.step = g.f & 2 ? g.step + Math.abs(x - g.drawn) * 2.3 : 0
        g.drawn = x
        list.push({ x, y, f: g.f, step: g.step, name: race.current.names.get(n) ?? '', col: cols[(n - 1) % cols.length]! })
      }
      return list
    },
    at(x: number, y: number, f: number) {
      link.current?.tell({ t: 'at', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, f })
      mine.current = x
    },
    done() {
      // Whoever was on stage already is ahead: the place this runner took is settled now.
      race.current.stageAs = 1 + [...ghosts.current].filter(([n, g]) => n !== race.current.you && g.f & AT_ON_STAGE).length
      link.current?.tell({ t: 'done' })
    },
    left: () => (race.current.doorsAt - performance.now()) / 1000,
    place(_metres: number, onStage: boolean) {
      const others = [...ghosts.current].filter(([n]) => n !== race.current.you).map(([, g]) => g)
      const place = onStage ? race.current.stageAs : 1 + others.filter((g) => g.f & AT_ON_STAGE || g.now.x > mine.current).length
      return `${placeName(place)} of ${Math.max(place, race.current.names.size)}`
    },
  })
  const mine = useRef(0)

  useEffect(() => {
    if (!canvas.current || !stage.current) return
    const r = createRunner(canvas.current, stage.current, {
      info,
      make: () => makeGigRace(hooks.current)(),
      // A race has places, not a score to beat.
      best: () => Infinity,
      kit: [],
      kitReal: false,
      onScore: () => undefined,
      onPhase: (p) => setPhase(p),
    })
    r.setMuted(!soundKept())
    runner.current = r
    return () => {
      r.destroy()
      runner.current = undefined
    }
  }, [info])

  // At a table: connected while one is being joined or sat at, and the seat given up on the way out.
  useEffect(() => {
    if (joining === undefined) return
    setEnded(undefined)
    setLive(true)
    const l = joinTable({
      guest,
      ...(joining === 'new' ? {} : { code: joining }),
      onTable(said) {
        setTable(said)
        // The address is the table's from here on: a reload sits back down, and it's the link to pass on.
        if (!location.hash.endsWith(`/${said.code}`)) history.replaceState(history.state, '', `#play/${info.id}/race/${said.code}`)
      },
      onAt(a: TableAt['a']) {
        const t = performance.now()
        for (const [n, x, y, f] of a) {
          const g = ghosts.current.get(n)
          if (g) Object.assign(g, { was: g.now, now: { t, x, y }, f })
          else ghosts.current.set(n, { was: { t, x, y }, now: { t, x, y }, f, step: 0, drawn: x })
        }
      },
      onLive: setLive,
      onEnd(why) {
        runner.current?.stop()
        setTable(undefined)
        setJoining(undefined)
        setEnded(why)
      },
    })
    link.current = l
    return () => {
      l.leave()
      link.current = undefined
    }
  }, [joining, guest, info.id])

  // What the table says about its race, acted on: counted in to the server's Go, and called when the doors open.
  const ran = useRef(0)
  const starting = useRef<{ ticking: ReturnType<typeof setInterval>; go: ReturnType<typeof setTimeout> } | undefined>(undefined)
  const notStarting = () => {
    clearInterval(starting.current?.ticking)
    clearTimeout(starting.current?.go)
    starting.current = undefined
  }
  useEffect(() => notStarting, [])
  useEffect(() => {
    if (!table) return
    const you = table.seats.find((s) => s.n === table.you)
    if (table.state === 'result' || table.state === 'lobby') {
      notStarting()
      runner.current?.stop()
      setCount(undefined)
      return
    }
    // Only a new race starts one: the table is said again for every coming and going.
    if (!table.race || !you?.racing || ran.current === table.race.no) return
    ran.current = table.race.no
    const heard = performance.now()
    ghosts.current.clear()
    mine.current = 0
    race.current = {
      no: table.race.no,
      level: table.race.level,
      seed: table.race.seed,
      doorsAt: heard + table.race.endsIn,
      you: table.you,
      names: new Map(table.seats.filter((s) => s.racing).map((s) => [s.n, s.n === table.you ? 'You' : s.name])),
      stageAs: 0,
    }
    // The game counts itself in for the last of it ("Ready", "Go"): it's started that much before the server's Go.
    const starts = Math.max(0, table.race.startsIn - 900)
    const tick = () => setCount(Math.max(1, Math.ceil((heard + starts - performance.now()) / 1000)))
    notStarting()
    tick()
    starting.current = {
      ticking: setInterval(tick, 200),
      go: setTimeout(() => {
        notStarting()
        setCount(undefined)
        runner.current?.start()
        tellPlayed(info.id, guest)
      }, starts),
    }
  }, [table, info.id, guest])

  // When the doors are moved (someone is on stage), the game's clock follows.
  useEffect(() => {
    if (table?.state === 'race' && table.race) race.current.doorsAt = performance.now() + table.race.endsIn
  }, [table])

  const leave = () => {
    link.current?.leave()
    link.current = undefined
    location.replace(`#play/${info.id}`)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) leave()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const toggleSound = () => {
    runner.current?.setMuted(sound)
    keepSound(!sound)
    setSound(!sound)
  }
  const join = (e: FormEvent) => {
    e.preventDefault()
    const code = tableCode(typed)
    setRefused(!code)
    if (code) setJoining(code)
  }
  const share = async () => {
    if (!table) return
    const url = addressOf(table.code)
    try {
      if (navigator.share) await navigator.share({ title: 'Race to the gig', text: `Race me to the gig. Table ${table.code}.`, url })
      else {
        await navigator.clipboard.writeText(url)
        setShared('Link copied.')
      }
    } catch (err) {
      // Shut without sharing: nothing to say. Anything else, the code is there to read out.
      if ((err as Error).name !== 'AbortError') setShared('That didn’t share. Read the code out instead.')
    }
  }

  const you = table?.seats.find((s) => s.n === table.you)
  const host = table?.seats.find((s) => s.n === table.host)
  const hosting = !!table && table.host === table.you
  const here = table?.seats.filter((s) => s.here).length ?? 0
  const nameOf = (n: number) => (n === table?.you ? 'You' : (table?.seats.find((s) => s.n === n)?.name ?? 'Someone who left'))
  const place = table?.places ? table.places.findIndex((p) => p.n === table.you) + 1 : 0
  const venue = table?.race ? GIG_VENUES[(table.race.level - 1) % GIG_VENUES.length] : undefined
  const startButton = (label: string) =>
    hosting ? (
      <>
        <button type="button" className="primary" disabled={here < 2} onClick={() => link.current?.tell({ t: 'start' })} autoFocus>
          {label}
        </button>
        {here < 2 && <p className="hint">A race needs two. Share the code and it can start when someone sits down.</p>}
      </>
    ) : (
      <p className="hint" role="status">
        Waiting for {host?.name ?? 'the table'} to start.
      </p>
    )
  const leaveButton = (
    <button type="button" onClick={leave}>
      Leave the table
    </button>
  )

  let veil: React.ReactNode = null
  if (ended)
    veil = (
      <section className="card game-sheet" aria-labelledby="table-ended">
        <h2 id="table-ended">{ENDED[ended].title}</h2>
        <p>{ENDED[ended].line}</p>
        <div className="game-actions">
          {ended !== 'who' && (
            <button type="button" className="primary" onClick={() => (ended === 'unreached' && asked ? setJoining(asked) : setJoining('new'))} autoFocus>
              {ended === 'unreached' ? 'Try again' : 'Open a table'}
            </button>
          )}
          <button type="button" onClick={leave}>
            Back to the game
          </button>
        </div>
      </section>
    )
  else if (joining === undefined)
    veil = (
      <section className="card game-sheet" aria-labelledby="table-choose">
        <h2 id="table-choose">Race to the gig</h2>
        <p>Two to six of you, each on your own phone or computer, run the same venue at once. First on stage wins.</p>
        <button type="button" className="primary" onClick={() => setJoining('new')} autoFocus>
          Open a table
        </button>
        <form className="table-join" onSubmit={join} noValidate>
          <label className="field">
            Or join one with its code
            <input
              value={typed}
              onChange={(e) => (setTyped(e.target.value.toUpperCase()), setRefused(false))}
              maxLength={8}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              aria-invalid={refused || undefined}
              aria-describedby={refused ? 'table-code-refused' : undefined}
            />
          </label>
          <button type="submit">Join</button>
          {refused && (
            <p className="hint field-refusal" id="table-code-refused" role="alert">
              A code is four letters, like the one on the screen of whoever opened the table.
            </p>
          )}
        </form>
        <button type="button" onClick={leave}>
          Back to the game
        </button>
      </section>
    )
  else if (!table)
    veil = (
      <section className="card game-sheet" aria-labelledby="table-joining">
        <h2 id="table-joining">{joining === 'new' ? 'Opening a table…' : `Joining table ${joining}…`}</h2>
        <button type="button" onClick={leave}>
          Back to the game
        </button>
      </section>
    )
  else if (table.state === 'lobby')
    veil = (
      <section className="card game-sheet" aria-labelledby="table-lobby">
        <h2 id="table-lobby">Race to the gig</h2>
        <p>Everyone at the table runs the same venue at once. First on stage wins. A fall costs you the run back from the last lamp.</p>
        <div className="table-code">
          <p>
            <span className="hint">Table code</span>
            <b data-testid="table-code">{table.code}</b>
          </p>
          <button type="button" onClick={share}>
            Share the link
          </button>
        </div>
        {shared && (
          <p className="hint" role="status">
            {shared}
          </p>
        )}
        <Seats table={table} />
        {startButton('Start the race')}
        {leaveButton}
      </section>
    )
  else if (table.state === 'result' && table.places)
    veil = (
      <section className="card game-sheet" aria-labelledby="table-result">
        <h2 id="table-result">{place === 1 ? 'You won' : place > 1 ? `You came ${placeName(place)}` : `${nameOf(table.places[0]?.n ?? 0)} won`}</h2>
        <ol className="rank-list" aria-label="How the race finished">
          {table.places.map((p, i) => (
            <li key={p.n} className="rank-row" data-me={p.n === table.you ? '' : undefined}>
              <b>{i + 1}</b>
              <span>{nameOf(p.n)}</span>
              <span className="table-time">{p.ms !== undefined ? raceTime(p.ms) : `${p.metres} m`}</span>
            </li>
          ))}
        </ol>
        {table.places.some((p) => p.ms === undefined) && <p className="hint">A distance is how far someone had got when the doors opened.</p>}
        <Seats table={table} />
        {startButton('Next race')}
        {leaveButton}
      </section>
    )
  else if (!you?.racing)
    veil = (
      <section className="card game-sheet" aria-labelledby="table-wait">
        <h2 id="table-wait">A race is on</h2>
        <p>You’re in the next one. This one is over in two minutes at most.</p>
        <Seats table={table} />
        {leaveButton}
      </section>
    )
  else if (count !== undefined)
    veil = (
      <section className="card game-sheet table-count" aria-labelledby="table-count" role="status">
        <h2 id="table-count">
          Race {table.race?.no}: {venue}
        </h2>
        <p className="game-score">
          <b>{count}</b> <span>The stage is to the right</span>
        </p>
      </section>
    )
  else if (phase === 'paused')
    veil = (
      <section className="card game-sheet" aria-labelledby="table-paused">
        <h2 id="table-paused">The race is still on</h2>
        <p>It doesn’t wait: you’re where you stopped.</p>
        <div className="game-actions">
          <button type="button" className="primary" onClick={() => runner.current?.resume()} autoFocus>
            Carry on
          </button>
          <button type="button" onClick={toggleSound} aria-pressed={sound}>
            Sound
          </button>
        </div>
        {leaveButton}
      </section>
    )

  return (
    <div className="game" data-phase={phase} data-table={table?.state ?? 'none'}>
      <header className="game-bar">
        <button type="button" onClick={leave}>
          Back
        </button>
        <h1>Race to the gig</h1>
        <button type="button" aria-pressed={sound} onClick={toggleSound}>
          Sound
        </button>
        {table && (
          <p className="game-num">
            <span>Table</span>
            <b>{table.code}</b>
          </p>
        )}
      </header>
      <div className="game-stage" ref={stage}>
        <canvas ref={canvas} role="img" aria-label="Race to the gig: run and jump to the stage before the others at your table." />
        {veil && <div className={`game-veil${table?.state === 'result' || table?.state === 'lobby' ? ' game-veil-over' : ''}`}>{veil}</div>}
        {table && !live && (
          <p className="table-lost" role="status">
            Lost the table. Trying again…
          </p>
        )}
      </div>
    </div>
  )
}
