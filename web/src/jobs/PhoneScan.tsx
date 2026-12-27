import { bestWays, WAY_WORDS, type PhoneScans, type WayPicked, type WaysAsked } from '@sh/shared'
import { useEffect, useState } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { keepFile } from '../files.ts'
import { Fold } from '../Fold.tsx'
import { when } from '../format.ts'
import { dropScan, keepScan, unsentScan, type UnsentScan } from '../planShelf.ts'
import { phoneScans, scanVenue, type ScanWay } from './phoneScan.ts'

/**
 * A venue scanned with this phone, on the form that adds its 3D plan (ADR 0337), and which way of getting one is right. A scan
 * is kept on the phone from the moment it's made until it has been sent or thrown away: venues are where there's no signal.
 */

const SCAN: Record<ScanWay, string> = { rooms: 'Scan the rooms', shape: 'Scan the shape' }

export function PhoneScan({ venueId, onScan, using }: { venueId: string; onScan: (scan: UnsentScan | undefined) => void; /** The one the form has, if it has one. */ using: UnsentScan | undefined }) {
  const [phone, setPhone] = useState<PhoneScans>()
  const [why, setWhy] = useState<string>()
  const [kept, setKept] = useState<UnsentScan>()
  const [busy, setBusy] = useState(false)
  const [throwing, setThrowing] = useState(false)
  const [loose, setLoose] = useState(false)
  const { run, error } = useAct()
  useEffect(() => {
    let live = true
    void phoneScans().then((p) => {
      if (!live) return
      setPhone(p.can)
      setWhy(p.why)
    })
    void unsentScan(venueId).then((s) => live && setKept(s))
    return () => void (live = false)
  }, [venueId])
  const scan = async (way: ScanWay) => {
    setBusy(true)
    await run(async () => {
      const made = await scanVenue(way)
      if (!made) return
      const next = { ...made, at: new Date().toISOString() }
      setLoose(!(await keepScan(venueId, next)))
      setKept(next)
      onScan(next)
    })
    setBusy(false)
  }
  const ways = (['rooms', 'shape'] as const).filter((w) => phone?.[w])
  return (
    <div className="wide phone-scan">
      {kept && (
        <div className={using ? 'phone-scan-kept' : 'phone-scan-kept warn-line'} role="status">
          <p>
            <b>{using ? 'Your scan is ready to add.' : `A scan made ${when(kept.at)} hasn't been added.`}</b> {kept.said}{' '}
            {loose ? "This phone couldn't keep a copy, so save the file or add it before you close the app." : "It's kept on this phone until you add it, so it can wait for signal."}
          </p>
          <div className="actions">
            {!using && (
              <button type="button" onClick={() => onScan(kept)}>
                Use this scan
              </button>
            )}
            <button type="button" onClick={() => void run(() => keepFile(kept.file))}>
              Save the file
            </button>
            {using && !throwing && (
              <button type="button" className="link quiet" onClick={() => onScan(undefined)}>
                Use a file instead
              </button>
            )}
            {!throwing && (
              <button type="button" className="link quiet" onClick={() => setThrowing(true)}>
                Throw it away
              </button>
            )}
          </div>
          {throwing && (
            <Confirm
              question="Throw this scan away? Getting it back means walking round again."
              yes="Throw it away"
              loss
              onYes={() => {
                setThrowing(false)
                setKept(undefined)
                onScan(undefined)
                void dropScan(venueId)
              }}
              onNo={() => setThrowing(false)}
            />
          )}
        </div>
      )}
      {!kept && ways.length > 0 && (
        <div className="filters" role="group" aria-label="Scan it with this phone">
          {ways.map((w) => (
            <button key={w} type="button" disabled={busy} aria-busy={busy} onClick={() => void scan(w)}>
              {SCAN[w]}
            </button>
          ))}
        </div>
      )}
      {!kept && why && <p className="hint">{why}</p>}
      <Refusal error={error} />
      <Fold label="Which way is best?">
        <WhichWay phone={phone} onScan={!kept && !busy ? (w) => void scan(w) : undefined} />
      </Fold>
    </div>
  )
}

const ASKED: { [K in keyof WaysAsked]: { asks: string; answers: readonly (readonly [WaysAsked[K], string])[] } } = {
  have: { asks: 'What is there already?', answers: [['nothing', 'Nothing yet'], ['drawing', 'A DWG or DXF'], ['scan', 'A scan or model']] },
  space: { asks: 'What sort of space is it?', answers: [['rooms', 'Rooms up to 9 m'], ['hall', 'A hall, stage or outdoors']] },
  want: { asks: 'What is it mostly for?', answers: [['place', 'Placing kit in it'], ['look', 'Showing what it looks like']] },
}

/** Three things asked, and the way that suits, with what it won't do. Answered from the start, so there's always one to read. */
function WhichWay({ phone, onScan }: { phone: PhoneScans | undefined; onScan: ((way: ScanWay) => void) | undefined }) {
  const [asked, setAsked] = useState<WaysAsked>({ have: 'nothing', space: 'rooms', want: 'place' })
  const { best, also } = bestWays(asked, phone)
  const Way = ({ way: { way, why }, first }: { way: WayPicked; first?: boolean }) => {
    const w = WAY_WORDS[way]
    return (
      <>
        <p>
          <b>{first ? `Best: ${w.title}` : w.title}.</b> {why}
        </p>
        <p>{w.how}</p>
        {first && <p>{w.good}</p>}
        <p className="hint">{w.not}</p>
        {first && (way === 'rooms' || way === 'shape') && phone?.[way] && onScan && (
          <button type="button" onClick={() => onScan(way)}>
            {SCAN[way]}
          </button>
        )}
      </>
    )
  }
  return (
    <div className="which-way">
      {(Object.keys(ASKED) as (keyof WaysAsked)[]).map((k) => (
        <div key={k}>
          <p id={`way-${k}`}>{ASKED[k].asks}</p>
          <div className="filters" role="group" aria-labelledby={`way-${k}`}>
            {ASKED[k].answers.map(([v, words]) => (
              <button key={v} type="button" aria-pressed={asked[k] === v} onClick={() => setAsked((was) => ({ ...was, [k]: v }))}>
                {words}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div role="status" className="which-way-best">
        <Way way={best} first />
      </div>
      <h4>As well, or instead</h4>
      <ul>
        {also.map((a) => (
          <li key={a.way}>
            <Way way={a} />
          </li>
        ))}
      </ul>
    </div>
  )
}
