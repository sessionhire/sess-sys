import type { ScreenProduct } from '@sh/shared/led-screen'
import type { WiringLine } from '@sh/shared/led-wiring'
import { useState } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { keepText } from '../files.ts'

/**
 * A quote's LED screens saved as a file Pixel Map Maker opens (ADR 0328): all of them on the job's Show pack tab, or the one
 * whose line it's under on a draft. Made on this device from the quote, so it's there with no signal. What it left out, or why
 * it made nothing, is said under it.
 */
export function PixelMapButton({
  name,
  lines,
  models,
  line,
  quiet,
}: {
  name: string
  lines: () => readonly WiringLine[]
  models: readonly ScreenProduct[]
  line?: { id: string; what: string }
  quiet?: boolean
}) {
  const { run, error } = useAct()
  const [said, setSaid] = useState('')
  const save = () => {
    setSaid('')
    void run(async () => {
      const { pixelMapOf } = await import('@sh/shared/pixel-map').catch(() => {
        throw new Error("This part of the app hasn't come down to this device yet. Try again once there's signal.")
      })
      const map = pixelMapOf(name, lines(), models, line?.id)
      const called = [name, ...(line ? [line.what] : [])]
        .join(' - ')
        .replaceAll('×', 'x')
        .replace(/[\\/:*?"<>|]+/g, ' ')
      await keepText(`${called}.pixelmap.json`, map.text, 'application/json')
      setSaid(
        map.without.length
          ? `Saved without ${map.without.join(' and ')}: the panel's size or pixels aren't on its product. Open the screen on the quote to add them.`
          : 'Saved. In Pixel Map Maker, choose File, Open, then this file.'
      )
    })
  }
  return (
    <>
      <button
        type="button"
        className={quiet ? 'link quiet pixel-map-save' : undefined}
        onClick={save}
        aria-label={line && `Save ${line.what} for Pixel Map Maker`}
      >
        Save for Pixel Map Maker
      </button>
      <Refusal error={error} />
      <p className="hint pixel-map-said" role="status">
        {said}
      </p>
    </>
  )
}
