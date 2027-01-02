import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Icon } from '../Icon.tsx'
import { More } from '../MoreMenu.tsx'
import './scan.css'

/**
 * The parts of a screen that scans on a phone (ADR 0272, 0273, 0276): the scan bar in the foot, with Scan as its one filled
 * button and the answer to the last read over it, and the camera band held at the top while the list moves under it. The pick
 * list was first; the Stock catalogue takes the same parts, so a warehouse hand meets one way of scanning wherever they are.
 */

/**
 * The scan bar: Next, in the foot. Over the buttons, the answer to the last read (`children`), or with nothing answered yet the
 * screen's `state` (which way, how far along). Then Scan, the one filled button, which reads Stop camera while the camera is on
 * (Put the camera away when it couldn't be turned on);
 * any other buttons (`actions`); and More for what's rare. A thin line along its top edge is how far along, where there's a `line`.
 */
export function ScanBar({
  scanLabel,
  camera,
  cameraFailed,
  onScan,
  state,
  line,
  actions,
  more,
  className,
  children,
}: {
  scanLabel: string
  camera: boolean
  /** The camera was asked for and couldn't be turned on: nothing is running to stop, so the button puts its message away. */
  cameraFailed?: boolean
  onScan: () => void
  state?: ReactNode
  /** How much of the work is done, 0 to 1, drawn along the bar's top edge. */
  line?: number
  actions?: ReactNode
  more?: Parameters<typeof More>[0]['items']
  className?: string
  /** What wasn't done, and the answer to the last read. */
  children?: ReactNode
}) {
  const answered = Array.isArray(children) ? children.some(Boolean) : !!children
  const scan = useRef<HTMLButtonElement>(null)
  useOneFill(scan)
  return (
    <div className={`scan-bar${className ? ` ${className}` : ''}`} role="region" aria-label="Next">
      {line !== undefined && <span className="scan-bar-line" style={{ '--part': line } as CSSProperties} aria-hidden="true" />}
      {children}
      {/* Heard in the page's own words; here for the eye. */}
      {state && (
        <p className="scan-bar-state" hidden={answered}>
          {state}
        </p>
      )}
      <div className="scan-bar-row">
        <button type="button" className="primary" onClick={onScan} ref={scan}>
          <Icon name={camera ? 'close' : 'scan'} />
          <span>{camera ? (cameraFailed ? 'Put the camera away' : 'Stop camera') : scanLabel}</span>
        </button>
        {actions}
        {more && <More items={more} />}
      </div>
    </div>
  )
}

/**
 * One red on the screen (ADR 0239): Scan is the filled button while it is the one next thing, and steps down to an outline while
 * the page shows another (a form opened from the list, a new label's, a report of damage), whose submit is the next thing then.
 * Looked at as the page changes, before it is painted, so the two are never red together. The class is the button's own, put
 * back as the other goes.
 */
function useOneFill(own: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    const root = document.getElementById('root') ?? document.body
    if (typeof MutationObserver === 'undefined') return
    const look = () => {
      const button = own.current
      if (!button) return
      const other = [...root.querySelectorAll<HTMLElement>('button.primary, a.button.primary')].some((b) => b !== button && b.getClientRects().length > 0)
      if (button.classList.contains('primary') === other) button.classList.toggle('primary', !other)
    }
    const watch = new MutationObserver(look)
    watch.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open', 'hidden'] })
    look()
    return () => watch.disconnect()
  }, [own])
}

/** How long the band takes to close: the system's base duration, with a little over for a slow phone before it goes anyway. */
const SHUT_FOR = 400

/**
 * The camera band in a phone's browser (ADR 0273, 0276): while `on`, the element `ref` is given to is held under the top bar
 * (`.scan-band`, stock.css), opening down from it, and the page keeps clear of it as a row glides into view (--scan-band). Once
 * `on` goes, it stays a moment longer as `shutting`, closing back up into the bar, so the list rises into its place rather than
 * jumping; reduced motion skips that. `open` says whether there's a band to draw at all.
 */
export function useScanBand<T extends HTMLElement = HTMLElement>(on: boolean, given?: RefObject<T | null>) {
  const own = useRef<T>(null)
  const ref = given ?? own
  const [shutting, setShutting] = useState(false)
  const was = useRef(on)
  /** The band's height while it was open, for it to close from. */
  const height = useRef(0)
  useLayoutEffect(() => {
    const before = was.current
    was.current = on
    if (on) return setShutting(false)
    if (!before || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    ref.current?.style.setProperty('--band-height', `${height.current}px`)
    setShutting(true)
  }, [on])
  useEffect(() => {
    if (!shutting) return
    const el = ref.current
    const done = () => setShutting(false)
    const ended = (e: AnimationEvent) => e.target === el && done()
    el?.addEventListener('animationend', ended)
    const timer = setTimeout(done, SHUT_FOR)
    return () => {
      clearTimeout(timer)
      el?.removeEventListener('animationend', ended)
    }
  }, [shutting])
  // What the band holds at the top is the page's to keep clear of: a row glided to stops under it, not behind it.
  useEffect(() => {
    const box = ref.current
    if (!on || !box || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const set = () => {
      height.current = box.offsetHeight
      root.style.setProperty('--scan-band', `${box.offsetHeight}px`)
    }
    const watch = new ResizeObserver(set)
    watch.observe(box)
    set()
    return () => {
      watch.disconnect()
      root.style.removeProperty('--scan-band')
    }
  }, [on])
  return { ref, open: on || shutting, shutting: !on && shutting, className: on ? 'scan-band' : shutting ? 'scan-band shutting' : '' }
}

/** Where the camera was, while the band closes: the dark of its picture, so what folds away is the band and not an empty box. */
export function BandShut() {
  return (
    <div className="scanner" aria-hidden="true">
      <div className="viewfinder" />
    </div>
  )
}
