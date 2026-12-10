import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { buzz } from '../native.ts'

/**
 * Scanning in the iPhone or Android app (ADR 0112): the phone's own barcode
 * reader (Apple's and Google's, through ML Kit) in place of the one in the
 * page, which reads faster, in poorer light and from further away. It
 * behaves as the page's camera does (ADR 0016): it stays on, reads each new
 * code once, only counts a code wholly inside the frame, and turns itself
 * off while the app is out of sight.
 *
 * The phone draws its camera behind the page, so while it's on the page
 * makes room for it: a band across the top of the screen shows the camera
 * and the frame, and the page carries on below it, so a form a read opens
 * (claiming a label, a count) is still there to fill in.
 */

/** A code that hasn't been seen for this long has left the picture, and is read again when it's back. */
const GONE_AFTER = 1_200
const SOUND_KEY = 'sh.scan.sound'

type Plugin = typeof import('@capacitor-mlkit/barcode-scanning')

const soundOn = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Every corner inside the frame on screen. The phone gives corners in the screen's pixels; the page works in its own. */
function inside(corners: [number, number][] | undefined, frame: DOMRect | undefined) {
  if (!frame) return false
  // A code the reader can't place is taken: the reader only looks at what the camera sees, and the band is most of that.
  if (!corners?.length) return true
  const scale = devicePixelRatio || 1
  return corners.every(([x, y]) => x / scale >= frame.left && x / scale <= frame.right && y / scale >= frame.top && y / scale <= frame.bottom)
}

/** The band on its way shut: one at a time for the whole app, ended early if the camera is turned on again before it has closed. */
let leaving: { timer: number; land: () => void } | undefined
function onLeft(e: AnimationEvent) {
  if (e.target === e.currentTarget) endLeave()
}
function endLeave() {
  if (!leaving) return
  const { timer, land } = leaving
  leaving = undefined
  clearTimeout(timer)
  document.getElementById('root')?.removeEventListener('animationend', onLeft)
  land()
}

export function NativeScanner({ onRead, onStop, beep }: { onRead: (code: string) => void; onStop: () => void; beep: () => void }) {
  const latest = useRef(onRead)
  latest.current = onRead
  const frame = useRef<HTMLDivElement>(null)
  const [problem, setProblem] = useState<'blocked' | 'failed' | ''>('')
  const [read, setRead] = useState<{ code: string; at: number }>()
  const [torch, setTorch] = useState<boolean>()
  const [sound, setSound] = useState(soundOn)
  const soundRef = useRef(sound)
  soundRef.current = sound
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible')
  const [attempt, setAttempt] = useState(0)
  const plugin = useRef<Plugin>(undefined)

  useEffect(() => {
    const seen = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [])

  useEffect(() => {
    if (!visible) return
    let alive = true
    const lastSeen = new Map<string, number>()
    const root = document.getElementById('root')
    const scrolled = scrollY
    let barWas = 0
    const stopCamera = () => {
      const s = plugin.current?.BarcodeScanner
      if (s) void s.removeAllListeners().then(() => s.stopScan()).catch(() => undefined)
    }
    setProblem('')
    void (async () => {
      try {
        const p = (plugin.current ??= await import('@capacitor-mlkit/barcode-scanning'))
        const { BarcodeScanner, BarcodeFormat } = p
        let { camera } = await BarcodeScanner.checkPermissions()
        if (camera !== 'granted' && camera !== 'limited') camera = (await BarcodeScanner.requestPermissions()).camera
        if (camera !== 'granted' && camera !== 'limited') return alive && setProblem('blocked')
        if (!alive) return
        await BarcodeScanner.addListener('barcodesScanned', ({ barcodes }) => {
          const now = performance.now()
          const box = frame.current?.getBoundingClientRect()
          for (const b of barcodes) {
            const code = b.rawValue?.trim()
            if (!code || !inside(b.cornerPoints, box)) continue
            const before = lastSeen.get(code)
            lastSeen.set(code, now)
            if (before !== undefined && now - before < GONE_AFTER) continue
            setRead({ code, at: now })
            buzz(60)
            if (soundRef.current) beep()
            latest.current(code)
          }
        })
        // The page makes room: the camera in a band at the top, the page below it (native.css).
        // The app's bar is put away with it, so the page is held where it was: scrolled back by the bar's height, and where
        // it can't scroll that far it slides the rest of the way while the band opens (stock.css).
        const top = document.querySelector<HTMLElement>('.app > .top')
        // Its height and the gap under it, not where it is: it sticks, so on a scrolled page it isn't where it takes its room.
        barWas = top?.parentElement ? top.offsetHeight + (parseFloat(getComputedStyle(top.parentElement).rowGap) || 0) : 0
        endLeave()
        document.body.style.setProperty('--cam-shift', `${Math.max(0, barWas - scrolled)}px`)
        document.body.classList.add('native-scan')
        if (root) root.scrollTop = Math.max(0, scrolled - barWas)
        if (!alive) return
        await BarcodeScanner.startScan({ formats: [BarcodeFormat.QrCode, BarcodeFormat.Code128, BarcodeFormat.Code39, BarcodeFormat.DataMatrix, BarcodeFormat.Ean13] })
        if (alive) setTorch((await BarcodeScanner.isTorchAvailable()).available ? false : undefined)
      } catch {
        if (alive) setProblem('failed')
      }
    })()
    return () => {
      alive = false
      setTorch(undefined)
      if (!document.body.classList.contains('native-scan')) return stopCamera()
      // The band closes as it opened: the page stays in its own box while it rises to the top, the bar coming back with it,
      // and only then goes back to scrolling with the window, at the place it had reached.
      const back = root?.scrollTop ?? scrolled
      const to = back > 0 ? back + barWas : 0
      const here = location.hash
      const body = document.body
      body.style.setProperty('--cam-shift', `${back > 0 ? 0 : barWas}px`)
      body.classList.remove('native-scan')
      const still = !matchMedia('(prefers-reduced-motion: no-preference)').matches
      const land = () => {
        body.classList.remove('native-scan-out')
        if (location.hash === here) scrollTo(0, to)
      }
      if (still || !root) land()
      else {
        body.classList.add('native-scan-out')
        root.scrollTop = to
        leaving = { timer: window.setTimeout(endLeave, 600), land }
        root.addEventListener('animationend', onLeft)
      }
      stopCamera()
    }
  }, [visible, attempt, beep])

  const switchTorch = () => {
    const s = plugin.current?.BarcodeScanner
    if (!s || torch === undefined) return
    void s.toggleTorch().then(() => setTorch(!torch), () => setTorch(undefined))
  }
  const switchSound = () => {
    const on = !sound
    setSound(on)
    try {
      localStorage.setItem(SOUND_KEY, on ? 'on' : 'off')
    } catch {
      // Only for this visit, then.
    }
  }

  const status = read ? `Read ${read.code}` : 'Point the camera at a label.'
  const controls = (
    <div className="scan-controls">
      {torch !== undefined && (
        <button type="button" aria-pressed={torch} onClick={switchTorch}>
          Light
        </button>
      )}
      <button type="button" aria-pressed={sound} onClick={switchSound}>
        Sound
      </button>
      <button type="button" onClick={onStop}>
        Stop camera
      </button>
    </div>
  )

  if (problem)
    return (
      <div className="scanner" aria-label="Camera">
        <div className="alert" role="alert">
          <p>
            {problem === 'blocked'
              ? "The camera is blocked for Session Hire. Allow the camera for it in the phone's Settings, then turn it on again."
              : "The camera didn't start. Turn it on again, or type the number in the field above."}
          </p>
          <div className="actions">
            {problem === 'blocked' && (
              <button type="button" onClick={() => void plugin.current?.BarcodeScanner.openSettings()}>
                Open Settings
              </button>
            )}
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        </div>
      </div>
    )

  return (
    <div className="scanner native">
      <p className="scan-status" role="status">
        {status}
      </p>
      {createPortal(
        <div className="cam-band" role="group" aria-label="Camera">
          {/* Flashes on each read. */}
          <div className="frame" ref={frame} key={read?.at} data-read={read ? '' : undefined} />
          <div className="cam-strip">
            <p className="scan-status">{status}</p>
            {controls}
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
