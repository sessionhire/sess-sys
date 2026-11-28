import { cardOf, RECEIVING_CARDS } from '@sh/shared'

/**
 * Which receiving card is inside an LED panel (ADR 0210): the card that takes the panel's data, which says which
 * processors drive it. It's picked, not typed, in the two places a panel's facts are given (the screen builder on a quote
 * and the panel's product page): NovaStar's cards one by one, since an A5s and an A5s Plus are driven by different
 * processors and nobody should have to type "A10s Plus-N" right, and another maker's by the make, which is all that
 * decides it. "Not known" is an answer: every processor is then offered, and one that drives only some cards asks for a look.
 */
export function CardField({ value, onChange }: { value: string; onChange: (card: string) => void }) {
  const known = cardOf(value)
  const option = (c: (typeof RECEIVING_CARDS)[number]) => (
    <option key={c.name} value={c.name}>
      {c.label ?? c.name}
    </option>
  )
  return (
    <label className="screen-field screen-card">
      <span>
        Receiving card <span className="optional">(optional)</span>
      </span>
      <select name="card" value={known?.name ?? value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not known</option>
        {/* One a later version of the app kept, which this one doesn't know: shown as it's kept, and left as it is. */}
        {value && !known && <option value={value}>{value}</option>}
        <optgroup label="NovaStar">{RECEIVING_CARDS.filter((c) => c.make === 'NovaStar').map(option)}</optgroup>
        <optgroup label="Other makes">{RECEIVING_CARDS.filter((c) => c.make !== 'NovaStar').map(option)}</optgroup>
      </select>
    </label>
  )
}
