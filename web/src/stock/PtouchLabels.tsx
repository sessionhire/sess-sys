import {
  barcodeFits,
  CABLE_COLOURS,
  colourForLength,
  lengthFromName,
  lengthLabel,
  plural,
  productCode,
  PTOUCH_DPMM,
  PTOUCH_TAPES,
  ptouchTape,
  type ModelView,
  type PtouchDots,
  type PtouchTape,
} from '@sh/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Heading } from '../Icon.tsx'
import { inApp } from '../native.ts'
import { useView } from '../view.ts'
import { drawPtouchCableLabel, paintPtouchDots, ptouchTypeReady } from './ptouch-draw.ts'
import { printOnPtouch, ptouchPlugin, type PtouchPrinter } from './ptouch-link.ts'

/**
 * Cable labels on a Brother P-touch (ADR 0277): heat-shrink tube that
 * shrinks onto the cable, or TZe tape, printed from the iPhone or Android app
 * over Bluetooth. The label says the length and its colour, the stock code,
 * and a barcode of it along the cable. In a browser the preview shows what it
 * will print, and says it prints from the app, since a web page can't reach
 * a Bluetooth printer of this kind.
 */

const KEY = 'sh.ptouch'
interface Saved {
  tape: string
  printer?: string
}
function saved(): Saved {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return { tape: ptouchTape(typeof was.tape === 'string' ? was.tape : undefined).id, printer: typeof was.printer === 'string' ? was.printer : undefined }
  } catch {
    return { tape: ptouchTape(undefined).id }
  }
}
function remember(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Remembered for this page only.
  }
}

/** The most labels in one go: each is cut off as it's done. */
const MOST = 50

/** The label as it will print, on the whole width of the tube, as big as fits the card up to three times its size. */
function Preview({ dots, tape }: { dots: PtouchDots; tape: PtouchTape }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) paintPtouchDots(ref.current, dots, tape)
  }, [dots, tape])
  const long = (dots.width / PTOUCH_DPMM + 4) * 3
  return (
    <canvas
      ref={ref}
      className="ptouch-strip"
      role="img"
      aria-label={`The label as it prints, ${Math.round(dots.width / PTOUCH_DPMM)} mm long`}
      style={{ maxInlineSize: `min(100%, ${long.toFixed(1)}mm)` }}
    />
  )
}

/** The printers paired with this phone, once the app has said; undefined in a browser. */
function usePtouchPrinters() {
  const [printers, setPrinters] = useState<PtouchPrinter[]>()
  const [asking, setAsking] = useState(inApp())
  const look = async () => {
    const p = await ptouchPlugin()
    if (!p) {
      setAsking(false)
      return
    }
    setAsking(true)
    try {
      setPrinters((await p.printers()).printers)
    } catch {
      setPrinters([])
    } finally {
      setAsking(false)
    }
  }
  useEffect(() => {
    void look()
    // Back from pairing one in the phone's settings: look again.
    const again = () => document.visibilityState === 'visible' && void look()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  return { printers, asking, look, inApp: printers !== undefined || asking }
}

export function PtouchLabels({ m }: { m: ModelView }) {
  const office = useView().office
  const first = useMemo(saved, [])
  const [tapeId, setTapeId] = useState(first.tape)
  const tape = ptouchTape(tapeId)
  const [count, setCount] = useState('2')
  const [ready, setReady] = useState(false)
  const { printers, asking, look, inApp: app } = usePtouchPrinters()
  const [printerId, setPrinterId] = useState(first.printer)
  const printer = printers?.find((p) => p.id === printerId) ?? printers?.[0]
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; words: string }>()

  useEffect(() => {
    void ptouchTypeReady().then(() => setReady(true))
  }, [])

  // As on the Zebra's cable labels: its own length or one read from its name, its colour, and its stock code.
  const length = m.lengthM ?? lengthFromName(m.name)
  const colour = colourForLength(length, office.cableColours)
  const stockCode = m.code.trim() || productCode(m)
  const code = barcodeFits(stockCode) ? stockCode : ''
  const label = {
    length: length !== null ? lengthLabel(length) : null,
    colour: length !== null && colour ? CABLE_COLOURS[colour].name.toUpperCase() : null,
    words: stockCode || m.name,
    code,
  }
  const dots = useMemo(() => (ready ? drawPtouchCableLabel(label, tape) : undefined), [ready, tape, label.length, label.colour, label.words, label.code])
  const n = Number(count)
  const many = Number.isInteger(n) && n >= 1 && n <= MOST ? n : 0

  const pick = (id: string) => {
    setTapeId(id)
    setResult(undefined)
    remember({ tape: id, printer: printer?.id })
  }
  const print = async () => {
    if (!printer || !dots || !many) return
    setBusy(true)
    setResult(undefined)
    remember({ tape: tape.id, printer: printer.id })
    const out = await printOnPtouch(
      printer,
      Array.from({ length: many }, () => dots),
      tape,
    )
    setBusy(false)
    if (out.ok) {
      setResult({ ok: true, words: `Printed ${plural(many, 'label')} on ${printer.name}.` })
      return
    }
    // The printer said which cassette it has: make the label for that, and say so.
    if (out.loaded && out.loaded.id !== tape.id) {
      pick(out.loaded.id)
      setResult({ ok: false, words: `${out.words} The label is now made for the ${out.loaded.name.toLowerCase()}. Check it and print again.` })
      return
    }
    setResult({ ok: false, words: out.words })
  }

  return (
    <section className="card ptouch-labels" aria-label="Heat-shrink labels">
      <Heading icon="label">Heat-shrink labels</Heading>
      <p className="hint">On a Brother P-touch such as the PT-E560BT: tube that shrinks onto the cable, or tape, with its length, colour and barcode.</p>
      <div className="grid-form">
        <label className="wide">
          Tube or tape in the printer
          <select value={tape.id} onChange={(e) => pick(e.target.value)}>
            {PTOUCH_TAPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          How many <input type="number" inputMode="numeric" min={1} max={MOST} value={count} onChange={(e) => setCount(e.target.value)} aria-invalid={!many} />
        </label>
      </div>
      {!code && (
        <p className="hint" role="note">
          It has no stock code a barcode can hold, so the label carries its name alone. Give it one under Details for a barcode.
        </p>
      )}
      <div className="preview" aria-label="Preview">
        {dots ? <Preview dots={dots} tape={tape} /> : null}
      </div>
      {!app ? (
        <p className="hint" role="note">
          Prints from the Session Hire app on an iPhone or Android phone that’s paired with the printer by Bluetooth.
        </p>
      ) : asking && !printers ? (
        <p className="hint" role="status">
          Looking for a printer…
        </p>
      ) : !printers?.length ? (
        <div className="ptouch-none">
          <p className="hint" role="note">
            No Brother P-touch is paired with this phone. Turn the printer on, pair it, then come back here.
          </p>
          <button type="button" onClick={() => void ptouchPlugin().then((p) => p?.find().then(look))}>
            Pair a printer
          </button>
        </div>
      ) : (
        <>
          {printers.length > 1 && (
            <label className="ptouch-printer">
              Printer
              <select value={printer?.id} onChange={(e) => setPrinterId(e.target.value)}>
                {printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" disabled={!dots || !many || busy} aria-busy={busy} onClick={() => void print()}>
            {busy ? `Printing ${plural(many, 'label')}…` : `Print ${plural(many || 0, 'label')} on ${printers.length > 1 ? 'the Brother' : printer!.name}`}
          </button>
        </>
      )}
      {result && (
        <p className={result.ok ? 'hint' : 'alert'} role="status">
          {result.words}
        </p>
      )}
    </section>
  )
}
