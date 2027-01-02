import { keepText } from '../files.ts'
import { plural, printerWords, ZPL_LAYOUTS, zplLabels, type ZplLabel, type ZplLayout } from '@sh/shared'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAccess } from '../role.ts'
import { StatusPill } from '../StatusPill.tsx'
import { checkPrinter, printOnline, usePrinter } from './printer.ts'
import { sendToZebra, useZebra, useZplLogo } from './zebra.ts'
import { sendOnWifi, zebraWifiHere, zebraWifiOk, zebraWifiRemember, zebraWifiSaved } from './zebra-wifi.ts'
import { handheld, thisDevice } from '../thisDevice.ts'

/**
 * Printing on the Zebra label printer (ADR 0178): the labels in the printer's own
 * language, sent to it over the internet by the app's server, which the
 * printer connects to itself (ADR 0191), so a phone prints too; or straight
 * to it through Zebra Browser Print on the computer it's set up on; or
 * downloaded as a file for it. Whichever way, the printer draws them itself,
 * so nothing is fitted to a page, and a whole run goes in one go. While it
 * prints over the internet, how it is (ready, head open, out of labels) sits
 * beside Print, so nobody sends a run to a printer that can't take it
 * without knowing.
 */

const ZPL_LAYOUT_KEY = 'sh.labels.zt411'
/** The label size used last on the label printer from this device. */
function savedLayout(): ZplLayout {
  try {
    const saved = localStorage.getItem(ZPL_LAYOUT_KEY)
    if (saved && saved in ZPL_LAYOUTS) return saved as ZplLayout
  } catch {
    // Storage blocked: the first size, then.
  }
  return 'kit'
}

/** Labels a job: small enough that the printer starts on the first while the rest are on their way. */
const PER_JOB = 100

export function ZebraPrint({
  labels,
  file,
  hold,
  onSent,
  auto = false,
}: {
  labels: readonly ZplLabel[]
  file: string
  /** Sent to the label printer over the internet by itself, once, as soon as it can be: for a card whose own press asked for the print. */
  auto?: boolean
  /** Not to be printed as it stands: something on the card has to be answered first. */
  hold?: boolean
  /** This many of the labels, from the first, went to the printer or into a file for it. */
  onSent?: (labels: number) => void
}) {
  const [layout, setLayout] = useState<ZplLayout>(savedLayout)
  const logo = useZplLogo(layout)
  // Sent by itself only once the logo is made, or after a moment if there's none to make, so it isn't left off.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 1_500)
    return () => clearTimeout(timer)
  }, [])
  const choose = (l: ZplLayout) => {
    setLayout(l)
    try {
      localStorage.setItem(ZPL_LAYOUT_KEY, l)
    } catch {
      // Remembered for this page only.
    }
  }
  const jobs = () => {
    const out: string[] = []
    for (let i = 0; i < labels.length; i += PER_JOB) out.push(zplLabels(labels.slice(i, i + PER_JOB), layout, logo))
    return out
  }
  return (
    <ZebraSend count={labels.length} perJob={PER_JOB} jobs={jobs} file={file} about={layout} hold={hold} onSent={onSent} auto={auto && (!!logo || waited)}>
      <fieldset className="layouts">
        <legend>Label size</legend>
        {(Object.keys(ZPL_LAYOUTS) as ZplLayout[]).map((l) => (
          <label key={l} className="tick">
            <input type="radio" name="zt411-layout" checked={layout === l} onChange={() => choose(l)} />
            <span>{ZPL_LAYOUTS[l].name}</span>
          </label>
        ))}
      </fieldset>
    </ZebraSend>
  )
}

/**
 * The ways to the label printer for labels already in its language,
 * whatever they are (an item's, a cable's): over the internet with how the
 * printer is beside Print, through Browser Print on this computer, straight
 * over the Wi-Fi from the phone app for when the internet is down
 * (zebra-wifi.ts), or as a file. `jobs` makes them when asked; `count` is how many labels they hold,
 * `perJob` how many each job holds, for how far it's got. `about` is
 * whatever the labels are made from: a change to it clears the last result.
 * `second` is for a card whose own Print is the filled button: Download
 * here is never filled. `onSent` hears how many of the labels, from the
 * first, went: all of them, or as far as it got before it failed, so a run
 * knows where to carry on from. Over the internet the printer's own count of
 * labels printed is watched after, and the line under Print says how many
 * have come out, since "sent" alone isn't "printed". `auto` sends them
 * over the internet once without a press, for a card whose own button
 * asked for the print.
 */

/** How often the printer is asked how many labels have come out, and the longest it's asked for: a label takes about a second. */
const WATCH_EVERY_MS = 4_000
/** Peeled one at a time, the printer waits for each label to be taken, so a run takes as long as the person does. */
const watchFor = (labels: number, peeled: boolean) => Math.max(45_000, labels * (peeled ? 20_000 : 2_000))
export function ZebraSend({
  count: many,
  perJob,
  jobs,
  file,
  about,
  second = false,
  hold = false,
  onSent,
  auto = false,
  children,
}: {
  /** Sent over the internet by itself, once, when the printer is connected and there are labels to send. */
  auto?: boolean
  count: number
  perJob: number
  jobs: () => string[]
  file: string
  about?: unknown
  second?: boolean
  hold?: boolean
  onSent?: (labels: number) => void
  children?: ReactNode
}) {
  const { zebra, looking, again } = useZebra()
  const { printer, set: setPrinter } = usePrinter()
  const mayPrint = useAccess().can('stock')
  const set = !!printer?.on && printer.paired
  const online = set && printer.connected && mayPrint
  const words = printer && set ? printerWords(printer) : undefined
  const [sending, setSending] = useState<{ done: number; of: number }>()
  const [result, setResult] = useState<{ ok: boolean; words: string }>()
  // After labels go over the internet: the printer's count of labels printed before them, how many went, and when to stop asking.
  const [watch, setWatch] = useState<{ before: number; many: number; until: number; over?: boolean }>()
  useEffect(() => {
    setResult(undefined)
    setWatch(undefined)
  }, [about])
  const count = plural(many, 'label')
  // How far the last send got, for a run to carry on from if it fails part way.
  const got = useRef(0)
  const far = (n: number) => {
    got.current = Math.min(n * perJob, many)
    setSending({ done: got.current, of: many })
  }
  /** Sending, with what a failure part way still got to the printer told to the run. */
  const begin = () => {
    got.current = 0
    setResult(undefined)
    setWatch(undefined)
    setSending({ done: 0, of: many })
  }
  const partly = () => got.current > 0 && onSent?.(got.current)
  const out = watch && printer?.status?.labels !== undefined ? Math.max(0, printer.status.labels - watch.before) : undefined
  const allOut = !!watch && out !== undefined && out >= watch.many
  useEffect(() => {
    if (!watch || watch.over || allOut) return
    const timer = setInterval(() => {
      if (Date.now() > watch.until) return setWatch((w) => w && { ...w, over: true })
      checkPrinter().then(setPrinter, () => undefined)
    }, WATCH_EVERY_MS)
    return () => clearInterval(timer)
  }, [watch, allOut, setPrinter])
  const send = async () => {
    if (!zebra) return
    const parts = jobs()
    begin()
    try {
      await sendToZebra(zebra, parts, far)
      onSent?.(many)
      setResult({ ok: true, words: `${count} sent to ${zebra.device.name || 'the label printer'}.` })
    } catch (e) {
      partly()
      setResult({
        ok: false,
        words: e instanceof Error && e.message.startsWith('The label printer') ? e.message : "The label printer couldn't be reached. Check Zebra Browser Print is running, and that Chrome is allowed to reach devices on your local network (it asks once; later it's the icon at the left of the address bar), then Look again.",
      })
      again()
    } finally {
      setSending(undefined)
    }
  }
  const sendOnline = async () => {
    const parts = jobs()
    const before = printer?.status?.labels
    begin()
    try {
      const after = await printOnline(parts, far)
      setPrinter(after)
      onSent?.(many)
      const waits = after.status && !after.status.ready
      setResult({ ok: true, words: waits ? `${count} sent. They wait in the printer until it's put right.` : `${count} sent to ${after.name || 'the label printer'}.` })
      if (before !== undefined) setWatch({ before, many, until: Date.now() + watchFor(many, after.output?.mode === 'peel') })
    } catch (e) {
      partly()
      setResult({ ok: false, words: e instanceof Error ? e.message : "The label printer couldn't be reached." })
    } finally {
      setSending(undefined)
    }
  }
  // Straight over the Wi-Fi, in the phone app: the printer's address is learnt while it's connected over the internet
  // and kept on the phone, so with the internet down the button is simply there.
  const wifiHere = zebraWifiHere()
  const [wifiAt, setWifiAt] = useState(zebraWifiSaved)
  const [typing, setTyping] = useState<string>()
  const learnt = printer?.lanAddress
  useEffect(() => {
    if (!wifiHere || !learnt || learnt === zebraWifiSaved()) return
    zebraWifiRemember(learnt)
    setWifiAt(learnt)
  }, [wifiHere, learnt])
  const sendWifi = async () => {
    const parts = jobs()
    begin()
    try {
      const { heard } = await sendOnWifi(wifiAt, parts, far)
      onSent?.(many)
      setResult({
        ok: true,
        words: heard
          ? `${count} sent to the label printer over the Wi-Fi. It said it was ready; check the last one came out.`
          : `${count} sent to the label printer over the Wi-Fi. It didn't say how it is: check it printed.`,
      })
    } catch (e) {
      partly()
      setResult({ ok: false, words: e instanceof Error ? e.message : "The label printer couldn't be reached over the Wi-Fi." })
    } finally {
      setSending(undefined)
    }
  }
  const download = () => {
    void keepText(`${file}.zpl`, jobs(), 'text/plain')
    onSent?.(many)
  }
  const none = many === 0 || hold
  const started = useRef(false)
  useEffect(() => {
    if (!auto || started.current || !online || none) return
    started.current = true
    void sendOnline()
  }, [auto, online, none])
  // What the printer's own count says of the labels just sent: how many have come out, all of them, or fewer than were sent.
  const outWords =
    !watch || out === undefined || !result?.ok
      ? undefined
      : allOut
        ? { ok: true, words: `The printer says all ${plural(watch.many, 'label')} came out.` }
        : watch.over && printer?.output?.mode === 'peel' && out > 0
          ? { ok: true, words: `${out.toLocaleString('en-IE')} of the ${plural(watch.many, 'label')} out so far. The printer prints the next as each is taken.` }
          : watch.over
          ? { ok: false, words: `The printer says ${out === 0 ? 'none' : `only ${out.toLocaleString('en-IE')}`} of the ${plural(watch.many, 'label')} came out. Check the printer, then print the rest.` }
          : out > 0
            ? { ok: true, words: `${result.words} ${out.toLocaleString('en-IE')} out so far…` }
            : undefined
  const shown = outWords ?? result
  return (
    <div className="zebra-print">
      {children}
      {words && (
        <p className="printer-line">
          <StatusPill tone={words.tone}>{words.pill}</StatusPill>
          <span>
            {printer?.name || 'Label printer'}
            {words.help && <small>{words.help}</small>}
          </span>
        </p>
      )}
      {sending ? (
        <p className="hint" role="status">
          Sending {sending.done.toLocaleString('en-IE')} of {plural(sending.of, 'label')}…
          <progress max={sending.of} value={sending.done} />
        </p>
      ) : (
        shown && (
          <p className={shown.ok ? 'hint' : 'alert'} role="status">
            {shown.words}
          </p>
        )
      )}
      <div className="actions">
        {online && (
          <button type="button" className="primary" disabled={none || !!sending} aria-busy={!!sending} onClick={() => void sendOnline()}>
            {`Print ${count}`}
          </button>
        )}
        {zebra && (
          <button type="button" className={online ? undefined : 'primary'} disabled={none || !!sending} aria-busy={!online && !!sending} onClick={() => void send()}>
            {online ? `Print from ${thisDevice()}` : `Print ${count}`}
          </button>
        )}
        {wifiHere && wifiAt && typing === undefined && (
          <button type="button" className={online || zebra ? undefined : 'primary'} disabled={none || !!sending} aria-busy={!online && !zebra && !!sending} onClick={() => void sendWifi()}>
            {online ? 'Print over this Wi-Fi' : `Print ${count} over this Wi-Fi`}
          </button>
        )}
        <button type="button" className={zebra || online || second || (wifiHere && !!wifiAt) ? undefined : 'primary'} disabled={none} onClick={download}>
          Download for the label printer
        </button>
      </div>
      {wifiHere &&
        (typing !== undefined ? (
          <form
            className="grid-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (typing.trim() && !zebraWifiOk(typing)) return
              zebraWifiRemember(typing)
              setWifiAt(typing.trim())
              setTyping(undefined)
            }}
          >
            <label className="wide">
              The label printer’s address on the Wi-Fi
              <input value={typing} onChange={(e) => setTyping(e.target.value)} inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="192.168.1.50" aria-invalid={!!typing.trim() && !zebraWifiOk(typing)} />
              <small>It’s on the settings label the printer prints when Feed and Cancel are held for two seconds. The app fills it in by itself once the printer has connected over the internet.</small>
            </label>
            <div className="actions">
              <button type="submit" disabled={!!typing.trim() && !zebraWifiOk(typing)}>
                Use this address
              </button>
              <button type="button" className="link quiet" onClick={() => setTyping(undefined)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <p className="hint">
            {wifiAt
              ? `With the internet down, ${thisDevice()} prints straight to the printer at ${wifiAt} while it’s on the warehouse Wi-Fi. `
              : `With the internet down, ${thisDevice()} can print straight to the printer over the warehouse Wi-Fi. `}
            <button type="button" className="link" onClick={() => setTyping(wifiAt)}>
              {wifiAt ? 'Change the printer’s address' : 'Give the printer’s address'}
            </button>
          </p>
        ))}
      {!zebra && !looking && !online && !set && !wifiHere &&
        (handheld() ? (
          // Held in the hand there is nothing to install: the file is the way, or a computer that has the printer (audit, 1 January 2027).
          <p className="hint">
            To print from {thisDevice()}, download the file and open it in Zebra's printing app. A computer with Zebra Browser Print prints straight from this page.
          </p>
        ) : (
          <p className="hint">
            To print straight from this computer, install Zebra Browser Print on it with the label printer as its default printer, then{' '}
            <button type="button" className="link" onClick={again}>
              look again
            </button>
            . Chrome asks once whether this site may look for devices on your local network: press Allow, or Browser Print can't be found. The file prints
            from Zebra's own tools, or from a phone with Zebra's printing app.
          </p>
        ))}
    </div>
  )
}
