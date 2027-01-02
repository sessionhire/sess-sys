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
import { act } from '../act.tsx'
import { ask } from '../server.ts'
import { client } from '../sync.ts'
import { useView } from '../view.ts'
import { drawPtouchCableLabel, paintPtouchDots, ptouchTypeReady, type PtouchCableLabel } from './ptouch-draw.ts'
import { netPrinter, printOnPtouch, ptouchPlugin, ptouchWhere, RELAY_PRINTER, type PtouchPrinter } from './ptouch-link.ts'
import { handheld, thisDevice } from '../thisDevice.ts'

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
  /** The PT-P900W's address on the Wi-Fi as typed on this phone, from before it was kept for every phone; used only until one is. */
  address?: string
}
/** In the phone app only the PT-P900W prints (over the Wi-Fi), so a tube or tape kept for the other Brother is taken as the P900W's. */
const tapeHere = (id: string | undefined) => {
  const tape = ptouchTape(id)
  return ptouchWhere() === 'app' && tape.model !== 'p900w' ? ptouchTapeOn('p900w', tape) : tape
}
export function ptouchSaved(): PtouchSaved {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return {
      tape: tapeHere(typeof was.tape === 'string' ? was.tape : undefined).id,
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
      {ptouchWhere() !== 'app' && (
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
      )}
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
 * The printers this device can print to, once said: in the app, the
 * PT-P900W at its address on the Wi-Fi, typed once for every phone; in
 * Chrome on a computer, the Brothers chosen on its USB. On any device, the
 * PT-P900W through the Brother relay when it's connected (ADR 0278).
 */
function usePtouchPrinters(model: PtouchModelId) {
  const where = ptouchWhere()
  const wifi = where === 'app'
  const address = useView().office.ptouchAddress || ptouchSaved().address || ''
  const [own, setOwn] = useState<PtouchPrinter[]>()
  const [relay, setRelay] = useState<boolean>()
  const [asking, setAsking] = useState(!!where)
  const lookOwn = async () => {
    if (wifi) {
      const at = netPrinter(address)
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
  }, [model, address])
  const viaRelay = relay && model === 'p900w'
  const printers = own === undefined || relay === undefined ? undefined : [...own, ...(viaRelay ? [RELAY_PRINTER] : [])]
  return { printers, own, asking, look, where, wifi, address }
}

/** The PT-P900W's address on the Wi-Fi, typed once and kept for every phone. */
function PtouchAddress({ now, onDone, onCancel }: { now: string; onDone: () => void; onCancel?: () => void }) {
  const [address, setAddress] = useState(now)
  const ok = !!netPrinter(address)
  return (
    <form
      className="ptouch-none"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        // For every phone; kept here too, for a person whose say on it the server turns down.
        ptouchRemember({ address: address.trim() })
        void act(() => client.mutate('cables.printer', { address: address.trim() })).catch(() => undefined)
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
          Typed once, for every phone. It’s on the network settings the printer prints for you (its guide says how). Give it a fixed address on the router, so
          it stays the same.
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
  const { printers, own, asking, look, where, wifi, address } = usePtouchPrinters(tape.model)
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
    // Stopped part way: how many the printer said were done, so the rest can be printed without counting.
    setResult({ ok: false, words: out.printed ? `${out.words} ${out.printed} of the ${run.length} printed.` : out.words })
  }

  const none = () =>
    wifi ? (
      <PtouchAddress now={address} onDone={() => void look()} />
    ) : handheld() ? (
      // Chrome on a phone or tablet can reach a printer on its own cable, but that is nobody's way of working: it says where the
      // Brother does print from, and keeps the cable as the quiet second thing (audit of 1 January 2027).
      <div className="ptouch-none">
        <p className="hint" role="note">
          The Brother prints from the Session Hire app on {thisDevice()}, or from Chrome on a computer with the printer on its USB cable.
        </p>
        <button type="button" className="link quiet" onClick={choose}>
          It’s on {thisDevice()}’s USB cable
        </button>
      </div>
    ) : (
      <div className="ptouch-none">
        <p className="hint" role="note">
          Plug the Brother into {thisDevice()} with its USB cable and turn it on, then choose it here. Chrome asks once.
        </p>
        <button type="button" onClick={choose}>
          Choose the printer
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
          now={address}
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
