import {
  barcodeFits,
  CABLE_COLOURS,
  colourForLength,
  lengthFromName,
  lengthLabel,
  plural,
  productCode,
  PTOUCH_DPMM,
  PTOUCH_FLAG_ROUND_MM,
  PTOUCH_TAPES,
  ptouchFlag,
  ptouchTape,
  type CableColourStep,
  type ModelView,
  type PtouchDots,
  type PtouchTape,
} from '@sh/shared'
import { useEffect, useRef, useState } from 'react'
import { inApp } from '../native.ts'
import { drawPtouchCableLabel, paintPtouchDots, ptouchTypeReady, type PtouchCableLabel } from './ptouch-draw.ts'
import { printOnPtouch, ptouchPlugin, type PtouchPrinter } from './ptouch-link.ts'

/**
 * The parts both Brother P-touch cards share (ADR 0277): one product's
 * (PtouchLabels, on its Cable labels tab) and a run of several (PtouchRun,
 * on Stock › Labels). The tube or tape in the printer and the flag on tape,
 * remembered on the device; the label a product takes; its preview; and
 * the printer with Print, or in a browser the line that says it prints from
 * the app.
 */

const KEY = 'sh.ptouch'
export interface PtouchSaved {
  tape: string
  /** On tape, a flag round the cable rather than a straight label. */
  flag: boolean
  printer?: string
}
export function ptouchSaved(): PtouchSaved {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return {
      tape: ptouchTape(typeof was.tape === 'string' ? was.tape : undefined).id,
      flag: was.flag === true,
      printer: typeof was.printer === 'string' ? was.printer : undefined,
    }
  } catch {
    return { tape: ptouchTape(undefined).id, flag: false }
  }
}
export function ptouchRemember(next: Partial<PtouchSaved>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...ptouchSaved(), ...next }))
  } catch {
    // Remembered for this page only.
  }
}

/** The most labels in one go: each is cut off as it's done. */
export const PTOUCH_MOST = 100

/** What a product's label says: its own length or one read from its name, the colour that length takes, its stock code and a barcode of it. */
export function cableLabelFor(m: ModelView, colours: readonly CableColourStep[]): PtouchCableLabel {
  const length = m.lengthM ?? lengthFromName(m.name)
  const colour = colourForLength(length, colours)
  const stockCode = m.code.trim() || productCode(m)
  return {
    length: length !== null ? lengthLabel(length) : null,
    colour: length !== null && colour ? CABLE_COLOURS[colour].name.toUpperCase() : null,
    words: stockCode || m.name,
    code: barcodeFits(stockCode) ? stockCode : '',
  }
}

/** The label's dots on this tube or tape, as a flag round the cable when asked for on tape. */
export function ptouchDotsFor(label: PtouchCableLabel, tape: PtouchTape, flag: boolean): PtouchDots {
  const dots = drawPtouchCableLabel(label, tape)
  return flag && tape.kind === 'tape' ? ptouchFlag(dots, Math.round(PTOUCH_FLAG_ROUND_MM * PTOUCH_DPMM)) : dots
}

/** True once the display type has loaded, so labels aren't drawn in a stand-in. */
export function useTypeReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    void ptouchTypeReady().then(() => setReady(true))
  }, [])
  return ready
}

/** The label as it will print, on the whole width of the tube, as big as fits the card up to three times its size. */
export function PtouchPreview({ dots, tape, name }: { dots: PtouchDots; tape: PtouchTape; name?: string }) {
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
      aria-label={`${name ? `${name}: the` : 'The'} label as it prints, ${Math.round(dots.width / PTOUCH_DPMM)} mm long`}
      style={{ maxInlineSize: `min(100%, ${long.toFixed(1)}mm)` }}
    />
  )
}

/** The tube or tape in the printer and, on tape, a flag round the cable; both remembered on the device. */
export function PtouchTapeFields({
  tape,
  flag,
  onTape,
  onFlag,
}: {
  tape: PtouchTape
  flag: boolean
  onTape: (id: string) => void
  onFlag: (on: boolean) => void
}) {
  return (
    <>
      <label className="wide">
        Tube or tape in the printer
        <select
          value={tape.id}
          onChange={(e) => {
            onTape(e.target.value)
            ptouchRemember({ tape: e.target.value })
          }}
        >
          {PTOUCH_TAPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {tape.kind === 'tape' && (
        <label className="tick wide">
          <input
            type="checkbox"
            checked={flag}
            onChange={(e) => {
              onFlag(e.target.checked)
              ptouchRemember({ flag: e.target.checked })
            }}
          />
          <span>
            A flag round the cable
            <small>The label at both ends with {PTOUCH_FLAG_ROUND_MM} mm between to go round the cable: folded back on itself, it reads on both sides.</small>
          </span>
        </label>
      )}
    </>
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

/**
 * The printer and Print, in the app; in a browser, the line that says it
 * prints from the app. `labels` makes the run's dots when Print is pressed.
 * When the printer says it has another tube in it, `onTape` is told, so the
 * labels are remade for it, and the person is asked to check and print again.
 */
export function PtouchPrint({
  count,
  tape,
  labels,
  onTape,
}: {
  count: number
  tape: PtouchTape
  labels: () => PtouchDots[] | undefined
  onTape: (id: string) => void
}) {
  const { printers, asking, look, inApp: app } = usePtouchPrinters()
  const [printerId, setPrinterId] = useState(() => ptouchSaved().printer)
  const printer = printers?.find((p) => p.id === printerId) ?? printers?.[0]
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; words: string }>()

  const print = async () => {
    const run = labels()
    if (!printer || !run?.length) return
    setBusy(true)
    setResult(undefined)
    ptouchRemember({ tape: tape.id, printer: printer.id })
    const out = await printOnPtouch(printer, run, tape)
    setBusy(false)
    if (out.ok) {
      setResult({ ok: true, words: `Printed ${plural(run.length, 'label')} on ${printer.name}.` })
      return
    }
    // The printer said which cassette it has: make the labels for that, and say so.
    if (out.loaded && out.loaded.id !== tape.id) {
      onTape(out.loaded.id)
      ptouchRemember({ tape: out.loaded.id })
      setResult({ ok: false, words: `${out.words} The labels are now made for the ${out.loaded.name.toLowerCase()}. Check them and print again.` })
      return
    }
    setResult({ ok: false, words: out.words })
  }

  return (
    <>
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
              <select
                value={printer?.id}
                onChange={(e) => {
                  setPrinterId(e.target.value)
                  ptouchRemember({ printer: e.target.value })
                }}
              >
                {printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="ptouch-go" disabled={!count || busy} aria-busy={busy} onClick={() => void print()}>
            {busy ? `Printing ${plural(count, 'label')}…` : `Print ${plural(count || 0, 'label')} on ${printers.length > 1 ? 'the Brother' : printer!.name}`}
          </button>
        </>
      )}
      {result && (
        <p className={result.ok ? 'hint' : 'alert'} role="status">
          {result.words}
        </p>
      )}
    </>
  )
}
