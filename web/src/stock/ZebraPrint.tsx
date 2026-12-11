import { keepText } from '../files.ts'
import { plural, printerWords, ZPL_LAYOUTS, zplLabels, type ZplLabel, type ZplLayout } from '@sh/shared'
import { useEffect, useState, type ReactNode } from 'react'
import { useAccess } from '../role.ts'
import { StatusPill } from '../StatusPill.tsx'
import { printOnline, usePrinter } from './printer.ts'
import { sendToZebra, useZebra, useZplLogo } from './zebra.ts'
import { sendOnWifi, zebraWifiHere, zebraWifiOk, zebraWifiRemember, zebraWifiSaved } from './zebra-wifi.ts'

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
  return 'wide'
}

/** Labels a job: small enough that the printer starts on the first while the rest are on their way. */
const PER_JOB = 100

export function ZebraPrint({ labels, file }: { labels: readonly ZplLabel[]; file: string }) {
  const [layout, setLayout] = useState<ZplLayout>(savedLayout)
  const logo = useZplLogo(layout)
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
    <ZebraSend count={labels.length} perJob={PER_JOB} jobs={jobs} file={file} about={layout}>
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
 * here is never filled.
 */
export function ZebraSend({
  count: many,
  perJob,
  jobs,
  file,
  about,
  second = false,
  children,
}: {
  count: number
  perJob: number
  jobs: () => string[]
  file: string
  about?: unknown
  second?: boolean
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
  useEffect(() => setResult(undefined), [about])
  const count = plural(many, 'label')
  const far = (n: number) => setSending({ done: Math.min(n * perJob, many), of: many })
  const send = async () => {
    if (!zebra) return
    const parts = jobs()
    setResult(undefined)
    setSending({ done: 0, of: many })
    try {
      await sendToZebra(zebra, parts, far)
      setResult({ ok: true, words: `${count} sent to ${zebra.device.name || 'the label printer'}.` })
    } catch (e) {
      setResult({
        ok: false,
        words: e instanceof Error && e.message.startsWith('The label printer') ? e.message : "The label printer couldn't be reached. Check Zebra Browser Print is running, then Look again.",
      })
      again()
    } finally {
      setSending(undefined)
    }
  }
  const sendOnline = async () => {
    const parts = jobs()
    setResult(undefined)
    setSending({ done: 0, of: many })
    try {
      const after = await printOnline(parts, far)
      setPrinter(after)
      const waits = after.status && !after.status.ready
      setResult({ ok: true, words: waits ? `${count} sent. They wait in the printer until it's put right.` : `${count} sent to ${after.name || 'the label printer'}.` })
    } catch (e) {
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
    setResult(undefined)
    setSending({ done: 0, of: many })
    try {
      await sendOnWifi(wifiAt, parts, far)
      setResult({ ok: true, words: `${count} sent to the label printer over the Wi-Fi. It doesn't say how it is this way: check it printed.` })
    } catch (e) {
      setResult({ ok: false, words: e instanceof Error ? e.message : "The label printer couldn't be reached over the Wi-Fi." })
    } finally {
      setSending(undefined)
    }
  }
  const download = () => {
    void keepText(`${file}.zpl`, jobs(), 'text/plain')
  }
  const none = many === 0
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
        result && (
          <p className={result.ok ? 'hint' : 'alert'} role="status">
            {result.words}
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
            {online ? 'Print from this computer' : `Print ${count}`}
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
              <button type="button" className="link" onClick={() => setTyping(undefined)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <p className="hint">
            {wifiAt
              ? `With the internet down, this phone prints straight to the printer at ${wifiAt} while it’s on the warehouse Wi-Fi. `
              : 'With the internet down, this phone can print straight to the printer over the warehouse Wi-Fi. '}
            <button type="button" className="link" onClick={() => setTyping(wifiAt)}>
              {wifiAt ? 'Change the printer’s address' : 'Give the printer’s address'}
            </button>
          </p>
        ))}
      {!zebra && !looking && !online && !set && !wifiHere && (
        <p className="hint">
          To print straight from this computer, install Zebra Browser Print on it with the label printer as its default printer, then{' '}
          <button type="button" className="link" onClick={again}>
            look again
          </button>
          . The file prints from Zebra's own tools, or from a phone with Zebra's printing app.
        </p>
      )}
    </div>
  )
}
