import {
  barcodeFits,
  CABLE_COLOURS,
  colourForLength,
  lengthFromName,
  lengthLabel,
  plural,
  productCode,
  PTOUCH_FLAG_ROUND_MM,
  PTOUCH_MODELS,
  ptouchFlag,
  ptouchTape,
  ptouchTapeOn,
  ptouchTapes,
  ptouchTubeFits,
  type PtouchModelId,
  type CableColourStep,
  type ModelView,
  type PtouchDots,
  type PtouchRelayState,
  type PtouchTape,
} from '@sh/shared'
import { useEffect, useRef, useState } from 'react'
import { ask } from '../server.ts'
import { drawPtouchCableLabel, paintPtouchDots, ptouchTypeReady, type PtouchCableLabel } from './ptouch-draw.ts'
import { netPrinter, printOnPtouch, ptouchPlugin, ptouchWhere, RELAY_PRINTER, type PtouchPrinter } from './ptouch-link.ts'

/**
 * The parts both Brother P-touch cards share (ADR 0277): one product's
 * (PtouchLabels, on its Cable labels tab) and a run of several (PtouchRun,
 * on Stock › Labels). The tube or tape in the printer and the flag on tape,
 * remembered on the device; the label a product takes; its preview; and
 * the printer with Print, or in a browser that can't reach it the line
 * that says where it prints from.
 */

const KEY = 'sh.ptouch'
export interface PtouchSaved {
  tape: string
  /** On tape, a flag round the cable rather than a straight label. */
  flag: boolean
  printer?: string
  /** The PT-P900W's address on the Wi-Fi, as typed, for the phone app. */
  address?: string
}
export function ptouchSaved(): PtouchSaved {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return {
      tape: ptouchTape(typeof was.tape === 'string' ? was.tape : undefined).id,
      flag: was.flag === true,
      printer: typeof was.printer === 'string' ? was.printer : undefined,
      address: typeof was.address === 'string' ? was.address : undefined,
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
  return flag && tape.kind === 'tape' ? ptouchFlag(dots, Math.round(PTOUCH_FLAG_ROUND_MM * tape.dpmm)) : dots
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
  const long = (dots.width / tape.dpmm + 4) * 3
  return (
    <canvas
      ref={ref}
      className="ptouch-strip"
      role="img"
      aria-label={`${name ? `${name}: the` : 'The'} label as it prints, ${Math.round(dots.width / tape.dpmm)} mm long`}
      style={{ maxInlineSize: `min(100%, ${long.toFixed(1)}mm)` }}
    />
  )
}

/** Which Brother, the tube or tape in it and, on tape, a flag round the cable; all remembered on the device. */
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
      <label>
        Brother printer
        <select
          value={tape.model}
          onChange={(e) => {
            const on = ptouchTapeOn(e.target.value as PtouchModelId, tape).id
            onTape(on)
            ptouchRemember({ tape: on })
          }}
        >
          {PTOUCH_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Tube or tape in the printer
        <select
          value={tape.id}
          onChange={(e) => {
            onTape(e.target.value)
            ptouchRemember({ tape: e.target.value })
          }}
        >
          {ptouchTapes(tape.model).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {ptouchTubeFits(t) ? ` · ${ptouchTubeFits(t)}` : ''}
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

/**
 * The printers this device can print to, once said: in the app, the Wi-Fi
 * address kept for a PT-P900W, or the PT-E560BTs paired with the phone; in
 * Chrome on a computer, the Brothers chosen on its USB. On any device, the
 * PT-P900W through the Brother relay when it's connected (ADR 0278).
 */
function usePtouchPrinters(model: PtouchModelId) {
  const where = ptouchWhere()
  const wifi = where === 'app' && model === 'p900w'
  const [own, setOwn] = useState<PtouchPrinter[]>()
  const [relay, setRelay] = useState<boolean>()
  const [asking, setAsking] = useState(!!where)
  const lookOwn = async () => {
    if (wifi) {
      const at = netPrinter(ptouchSaved().address ?? '')
      setOwn(at ? [at] : [])
      setAsking(false)
      return
    }
    const p = await ptouchPlugin()
    if (!p) {
      setOwn([])
      setAsking(false)
      return
    }
    setAsking(true)
    try {
      setOwn((await p.printers()).printers)
    } catch {
      setOwn([])
    } finally {
      setAsking(false)
    }
  }
  const lookRelay = () =>
    ask<PtouchRelayState>('/api/ptouch/relay', undefined, 8_000).then(
      (s) => setRelay(s.on && s.connected),
      () => setRelay(false)
    )
  const look = async () => {
    await Promise.all([lookOwn(), lookRelay()])
  }
  useEffect(() => {
    setOwn(undefined)
    void look()
    // Back from pairing one in the phone's settings: look again.
    const again = () => document.visibilityState === 'visible' && void look()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [model])
  const viaRelay = relay && model === 'p900w'
  const printers = own === undefined || relay === undefined ? undefined : [...own, ...(viaRelay ? [RELAY_PRINTER] : [])]
  return { printers, own, asking, look, where, wifi }
}

/** The PT-P900W's address on the Wi-Fi, typed once on each phone. */
function PtouchAddress({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [address, setAddress] = useState(ptouchSaved().address ?? '')
  const ok = !!netPrinter(address)
  return (
    <form
      className="ptouch-none"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        ptouchRemember({ address: address.trim() })
        onDone()
      }}
    >
      <label>
        The printer’s address on the Wi-Fi
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          inputMode="decimal"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="192.168.1.50"
          aria-invalid={!!address && !ok}
        />
        <small>
          It’s on the network settings the printer prints for you (its guide says how). Give it a fixed address on the router, so it stays the same.
        </small>
      </label>
      <span className="ptouch-address-acts">
        <button type="submit" disabled={!ok}>
          Use this address
        </button>
        {onCancel && (
          <button type="button" className="link quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </span>
    </form>
  )
}

/**
 * The printer and Print, in the app or Chrome on a computer; in another
 * browser, the line that says where it prints from. `labels` makes the
 * run's dots when Print is pressed. When the printer says it has another
 * tube in it, or is the other printer, `onTape` is told, so the labels are
 * remade for it, and the person is asked to check and print again.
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
  const { printers, own, asking, look, where, wifi } = usePtouchPrinters(tape.model)
  const [printerId, setPrinterId] = useState(() => ptouchSaved().printer)
  const printer = printers?.find((p) => p.id === printerId) ?? printers?.[0]
  const [busy, setBusy] = useState(false)
  const [changing, setChanging] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; words: string }>()
  const choose = () => void ptouchPlugin().then((p) => p?.find().then(look))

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

  const none = () =>
    wifi ? (
      <PtouchAddress onDone={() => void look()} />
    ) : (
      <div className="ptouch-none">
        <p className="hint" role="note">
          {where === 'desk'
            ? 'Plug the Brother into this computer with its USB cable and turn it on, then choose it here. Chrome asks once.'
            : 'No Brother P-touch is paired with this phone. Turn the printer on, pair it, then come back here.'}
        </p>
        <button type="button" onClick={choose}>
          {where === 'desk' ? 'Choose the printer' : 'Pair a printer'}
        </button>
      </div>
    )

  return (
    <>
      {!printers && (asking || !where) ? (
        <p className="hint" role="status">
          Looking for a printer…
        </p>
      ) : !where && !printers?.length ? (
        <p className="hint" role="note">
          Prints from the Session Hire app on an iPhone or Android phone, from Chrome on a computer with the printer on its USB cable, or from anywhere through
          the Brother relay once it’s set up.
        </p>
      ) : asking && !printers ? (
        <p className="hint" role="status">
          Looking for a printer…
        </p>
      ) : !printers?.length ? (
        none()
      ) : changing && wifi ? (
        <PtouchAddress
          onDone={() => {
            setChanging(false)
            void look()
          }}
          onCancel={() => setChanging(false)}
        />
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
          {where === 'desk' && (
            <button type="button" className="link quiet" onClick={choose}>
              Choose another printer
            </button>
          )}
          {wifi && (
            <button type="button" className="link quiet" onClick={() => setChanging(true)}>
              {own?.length ? 'Change the printer’s address' : 'Print over the Wi-Fi instead'}
            </button>
          )}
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
