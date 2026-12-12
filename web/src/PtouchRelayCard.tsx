import { PTOUCH_RELAY_FILE, PTOUCH_RELAY_VERSION, ptouchModel, ptouchRelayWords, type PtouchRelaySetup, type PtouchRelayState } from '@sh/shared'
import { useEffect, useState } from 'react'
import { Confirm, Refusal, useAct } from './act.tsx'
import { keepText } from './files.ts'
import { when } from './format.ts'
import { Heading } from './Icon.tsx'
import { ask, post } from './server.ts'
import { StatusPill } from './StatusPill.tsx'

/**
 * The Brother relay (ADR 0278), under Admin › Connections: the switch, the
 * relay program that a spare computer by the PT-P900W runs, and how it is.
 * The program has the app's address and a new key in it, made when it's
 * asked for and kept nowhere the app can read back, so it's downloaded once;
 * a new one stops the old one being let in. Check the printer asks the
 * printer how it is through the relay, which proves the whole way.
 */

export const RELAY_GUIDE = 'https://github.com/sessionhire/sess-sys/blob/main/docs/brother-relay-setup.md'

const EVERY_MS = 10_000

function useRelay() {
  const [relay, setRelay] = useState<PtouchRelayState>()
  useEffect(() => {
    let gone = false
    const look = () => {
      if (document.visibilityState !== 'visible') return
      ask<PtouchRelayState>('/api/ptouch/relay', undefined, 8_000).then(
        (s) => !gone && setRelay(s),
        () => undefined
      )
    }
    look()
    const timer = setInterval(look, EVERY_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      gone = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
  return { relay, set: setRelay }
}

export function PtouchRelayCard() {
  const { relay, set } = useRelay()
  const { run, error } = useAct()
  const [turning, setTurning] = useState<boolean>()
  const on = turning ?? !!relay?.on
  const turn = (to: boolean) => {
    setTurning(to)
    void run(async () => set(await post<PtouchRelayState>('/api/ptouch/relay/use', { on: to }))).finally(() => setTurning(undefined))
  }
  return (
    <section className="card" aria-labelledby="ptouch-relay-card">
      <Heading icon="print" id="ptouch-relay-card">
        Brother relay
      </Heading>
      <p>
        A spare computer by the Brother PT-P900W, such as a Raspberry Pi, an old Mac or a Windows PC, carries labels from the app to the printer, so it doesn't
        need the phone on the same Wi-Fi. It connects out to the app by itself; nothing on the warehouse network is opened to the internet.
      </p>
      {!relay ? (
        <p className="hint">This needs signal: it's asked of the server.</p>
      ) : (
        <label className="signal">
          <input type="checkbox" role="switch" checked={on} onChange={(e) => turn(e.target.checked)} />
          <span>
            <b>Use a relay for the Brother</b>
            <small>{on ? 'The relay with the latest program may connect.' : 'Off: no relay may connect.'}</small>
          </span>
        </label>
      )}
      <Refusal error={error} />
      {relay && relay.on && on && <Pairing relay={relay} set={set} />}
    </section>
  )
}

function Pairing({ relay, set }: { relay: PtouchRelayState; set: (s: PtouchRelayState) => void }) {
  const { run, error } = useAct()
  const [made, setMade] = useState<PtouchRelaySetup>()
  const [asking, setAsking] = useState<'pair' | 'forget'>()
  const [busy, setBusy] = useState<'make' | 'check'>()
  const words = ptouchRelayWords(relay)
  const moved = relay.paired && relay.pairedAddress && relay.pairedAddress !== relay.address
  const make = () => {
    setAsking(undefined)
    setBusy('make')
    void run(async () => {
      const setup = await post<PtouchRelaySetup>('/api/ptouch/relay/pair')
      setMade(setup)
      set(setup.state)
      void keepText(PTOUCH_RELAY_FILE, setup.program, 'text/javascript')
    }).finally(() => setBusy(undefined))
  }
  const forget = () => {
    setAsking(undefined)
    setMade(undefined)
    void run(async () => set(await post<PtouchRelayState>('/api/ptouch/relay/forget')))
  }
  const check = () => {
    setBusy('check')
    void run(async () => set(await post<PtouchRelayState>('/api/ptouch/relay/check'))).finally(() => setBusy(undefined))
  }
  const c = relay.check
  return (
    <>
      {relay.paired && (
        <div className="printer-status">
          <p className="printer-line">
            <StatusPill tone={words.tone}>{words.pill}</StatusPill>
            <span>
              {relay.relay ? `${relay.relay.name}, to the printer at ${relay.relay.printer}` : 'The relay'}
              <small>
                {words.help ? `${words.help} ` : ''}
                {relay.lastSeen ? `Last heard from ${when(relay.lastSeen)}.` : 'Waiting for it to connect with its program.'}
              </small>
            </span>
          </p>
          {c?.reached && (
            <p className="hint" role="status">
              {c.model ? ptouchModel(c.model).name : 'The printer'} answered {when(c.at)}
              {c.loaded ? `, with ${c.loaded.toLowerCase()} in it` : ''}.
            </p>
          )}
        </div>
      )}
      {relay.connected && relay.relay && relay.relay.version !== PTOUCH_RELAY_VERSION && (
        <p className="hint" role="note">
          The relay computer runs an older relay program ({relay.relay.version || 'no version said'}; the newest is {PTOUCH_RELAY_VERSION}). It still prints.
          When it suits, make a new program and install it there, as the guide says.
        </p>
      )}
      {moved && (
        <p className="alert" role="status">
          The app's address has changed since the relay program was made: it still goes to {relay.pairedAddress}. Make a new program and put it on the relay
          computer.
        </p>
      )}
      {made && (
        <p className="warn-line">
          Downloaded as {PTOUCH_RELAY_FILE}. It holds the relay's key, so keep it to yourself: copy it to the relay computer and follow{' '}
          <a href={RELAY_GUIDE} target="_blank" rel="noreferrer">
            the relay guide
          </a>
          .{' '}
          <button type="button" className="link" onClick={() => void keepText(PTOUCH_RELAY_FILE, made.program, 'text/javascript')}>
            Download it again
          </button>
        </p>
      )}
      {!made && (
        <p className="hint">
          Setting up a Raspberry Pi, Mac or Windows PC as the relay:{' '}
          <a href={RELAY_GUIDE} target="_blank" rel="noreferrer">
            the relay guide
          </a>
          .
        </p>
      )}
      {asking === 'pair' ? (
        <Confirm question="Make a new relay program?" yes="Make a new one" onYes={make} onNo={() => setAsking(undefined)}>
          <p>The relay running now stops being let in until it has the new program.</p>
        </Confirm>
      ) : asking === 'forget' ? (
        <Confirm question="Forget this relay?" yes="Forget it" no="Keep it" loss onYes={forget} onNo={() => setAsking(undefined)}>
          <p>It's turned away, and can't connect again until it has a new program.</p>
        </Confirm>
      ) : (
        <div className="actions">
          {relay.paired && relay.connected && (
            <button type="button" className="primary" aria-busy={busy === 'check'} disabled={!!busy} onClick={check}>
              Check the printer
            </button>
          )}
          <button
            type="button"
            className={relay.paired ? undefined : 'primary'}
            aria-busy={busy === 'make'}
            disabled={!!busy}
            onClick={() => (relay.paired ? setAsking('pair') : make())}
          >
            {relay.paired ? 'Make a new relay program' : 'Download the relay program'}
          </button>
          {relay.paired && (
            <button type="button" className="link danger" onClick={() => setAsking('forget')}>
              Forget the relay
            </button>
          )}
        </div>
      )}
      <Refusal error={error} />
    </>
  )
}
