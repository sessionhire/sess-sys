import { VENUE_FEED_NAME_MAX, type VenueFeedLink, type VenueFeedLinks, type VenueFeedMade } from '@sh/shared'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from './act.tsx'
import { when } from './format.ts'
import { Heading } from './Icon.tsx'
import { getJson, useAsked } from './jobs/rms.ts'
import { post } from './server.ts'

/**
 * The venue feed (ADR 0314), under Admin › Connections, for the directors: private links that let Pixel Map Maker and
 * Throw Calc open the 3D plans on venues' pages. One for each place it's used, so turning one off leaves the rest. A
 * link's address is shown once, as it's made: only a hash of it is kept.
 */
export function VenueFeedCard() {
  const loaded = useAsked(true, 'venue-feed', () => getJson<VenueFeedLinks>('/api/venue-feed-links'))
  const [changed, setChanged] = useState<VenueFeedLink[]>()
  const links = changed ?? (loaded.state === 'ready' ? loaded.data.links : undefined)
  const [name, setName] = useState('')
  const [maySave, setMaySave] = useState(false)
  const [mayReadJobs, setMayReadJobs] = useState(false)
  const [made, setMade] = useState<{ name: string; address: string }>()
  const [stopping, setStopping] = useState<VenueFeedLink>()
  const [busy, setBusy] = useState(false)
  const { run, error, refuse } = useAct()

  const make = (e: FormEvent) => {
    e.preventDefault()
    const called = name.trim()
    if (!called) return refuse('Say where the link will be used, so you know which one to turn off.')
    setBusy(true)
    void run(async () => {
      const got = await post<VenueFeedMade>('/api/venue-feed-links', { name: called, maySave, mayReadJobs })
      setChanged(got.links)
      setMade({ name: called, address: got.address })
      setName('')
      setMaySave(false)
      setMayReadJobs(false)
    }).finally(() => setBusy(false))
  }
  const stop = (link: VenueFeedLink) => {
    setStopping(undefined)
    setMade(undefined)
    void run(async () => setChanged((await post<VenueFeedLinks>(`/api/venue-feed-links/${encodeURIComponent(link.id)}/stop`)).links))
  }

  return (
    <section className="card" aria-labelledby="venue-feed-card">
      <Heading icon="venue" id="venue-feed-card">
        Venues in other apps
      </Heading>
      <p>
        Pixel Map Maker and Throw Calc can open the 3D plans on venues' pages. Make a private link for each place it will be used, and paste it in there once.
        Whoever has the link sees venues' names and their 3D plans, and nothing else, unless you let it do more below.
      </p>
      {!links ? (
        <p className="hint" aria-busy={loaded.state === 'loading'}>
          {loaded.state === 'loading' ? 'Reading the links…' : loaded.state === 'gone' ? loaded.error : 'This needs signal: the links are on the server.'}
        </p>
      ) : (
        <>
          {links.length > 0 && (
            <ul className="account-list">
              {links.map((l) => (
                <li key={l.id}>
                  <span className="account-who">
                    <b>{l.name}</b>
                    <small>
                      Made {when(l.madeAt)}. {l.lastUsed ? `Last used ${when(l.lastUsed)}.` : 'Not used yet.'}
                      {l.maySave && ' Can save corrections.'}
                      {l.mayReadJobs && " Reads jobs' layouts."}
                    </small>
                  </span>
                  <button type="button" className="link danger" onClick={() => setStopping(l)} aria-label={`Turn off ${l.name}`}>
                    Turn off
                  </button>
                </li>
              ))}
            </ul>
          )}
          {stopping && (
            <Confirm
              question={`Turn off the link for ${stopping.name}? It stops working at once. Venues already opened there stay in that browser.`}
              yes="Turn it off"
              loss
              onYes={() => stop(stopping)}
              onNo={() => setStopping(undefined)}
            />
          )}
          {made && <Made key={made.address} {...made} />}
          <form className="office-form" onSubmit={make}>
            <label className="field">
              Where will it be used?
              <input value={name} maxLength={VENUE_FEED_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="Pixel Map Maker on my laptop" />
            </label>
            <label className="tick wide">
              <input type="checkbox" checked={maySave} onChange={(e) => setMaySave(e.target.checked)} />
              <span>
                Let it save corrections
                <small>Whoever has the link can put a plan's size, layers and middle right for everyone. They can't change its drawing, or anything else here.</small>
              </span>
            </label>
            <label className="tick wide">
              <input type="checkbox" checked={mayReadJobs} onChange={(e) => setMayReadJobs(e.target.checked)} />
              <span>
                Let it read jobs' layouts
                <small>Whoever has the link also sees what's marked on each plan, and the names of the jobs laid out in it with what goes where. No client, crew or price.</small>
              </span>
            </label>
            <div className="actions">
              <button type="submit" disabled={busy}>
                Make a link
              </button>
            </div>
          </form>
        </>
      )}
      <Refusal error={error} />
    </section>
  )
}

function Made({ name, address }: { name: string; address: string }) {
  const field = useRef<HTMLInputElement>(null)
  const [said, setSaid] = useState<'copied' | 'cant'>()
  useEffect(() => field.current?.focus(), [])
  const copy = () => {
    const done = navigator.clipboard ? navigator.clipboard.writeText(address) : Promise.reject(new Error('No clipboard'))
    done.then(
      () => setSaid('copied'),
      () => {
        setSaid('cant')
        field.current?.focus()
        field.current?.select()
      }
    )
  }
  return (
    <div className="office-form">
      <label className="field">
        The link for {name}
        <input ref={field} readOnly value={address} onFocus={(e) => e.target.select()} />
      </label>
      <div className="actions">
        <button type="button" onClick={copy}>
          {said === 'copied' ? 'Copied' : 'Copy the link'}
        </button>
      </div>
      <p className="hint" role="status">
        {said === 'cant' ? "This browser won't copy it from here. It's selected above: copy it from there." : "Copy it now: it isn't shown again. If it's lost, turn it off and make another."}
      </p>
    </div>
  )
}
