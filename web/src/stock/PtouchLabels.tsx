import { ptouchTape, type ModelView } from '@sh/shared'
import { useMemo, useState } from 'react'
import { Heading } from '../Icon.tsx'
import { useView } from '../view.ts'
import { cableLabelFor, PtouchPreview, PtouchPrint, PtouchTapeFields, PTOUCH_MOST, ptouchDotsFor, ptouchSaved, useTypeReady } from './ptouch-parts.tsx'

/**
 * Cable labels on a Brother P-touch (ADR 0277): heat-shrink tube that
 * shrinks onto the cable, or TZe tape straight or as a flag, printed from the
 * iPhone or Android app (the P900W over Wi-Fi, the E560BT over Bluetooth) or
 * from Chrome on a computer over the printer's USB cable. The label says the
 * length and its colour, the stock code, and a barcode of it along the
 * cable; two by default, one for each end. In a browser that can't reach the
 * printer the preview shows what it will print, and says where it prints
 * from. Several products at once are on Stock › Labels (PtouchRun).
 */
export function PtouchLabels({ m }: { m: ModelView }) {
  const office = useView().office
  const first = useMemo(ptouchSaved, [])
  const [tapeId, setTapeId] = useState(first.tape)
  const [flag, setFlag] = useState(first.flag)
  const tape = ptouchTape(tapeId)
  const [count, setCount] = useState('2')
  const ready = useTypeReady()
  const label = cableLabelFor(m, office.cableColours)
  const dots = useMemo(() => (ready ? ptouchDotsFor(label, tape, flag) : undefined), [ready, tape, flag, label.length, label.colour, label.words, label.code])
  const n = Number(count)
  const many = Number.isInteger(n) && n >= 1 && n <= PTOUCH_MOST ? n : 0

  return (
    <section className="card ptouch-labels" aria-label="Heat-shrink labels">
      <Heading icon="label">Heat-shrink labels</Heading>
      <p className="hint">On a Brother P-touch PT-P900W or PT-E560BT: tube that shrinks onto the cable, or tape, with its length, colour and barcode.</p>
      <div className="grid-form">
        <PtouchTapeFields tape={tape} flag={flag} onTape={setTapeId} onFlag={setFlag} />
        <label>
          How many
          <input type="number" inputMode="numeric" min={1} max={PTOUCH_MOST} value={count} onChange={(e) => setCount(e.target.value)} aria-invalid={!many} />
          <small>Two for a cable, one at each end.</small>
        </label>
      </div>
      {!label.code && (
        <p className="hint" role="note">
          It has no stock code a barcode can hold, so the label carries its name alone. Give it one under Details for a barcode.
        </p>
      )}
      <div className="preview" aria-label="Preview">
        {dots ? <PtouchPreview dots={dots} tape={tape} /> : null}
      </div>
      <PtouchPrint count={dots ? many : 0} tape={tape} onTape={setTapeId} labels={() => (dots ? Array.from({ length: many }, () => dots) : undefined)} />
    </section>
  )
}
