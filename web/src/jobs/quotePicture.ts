import { type ClientTurns, type QuotePicture, type QuoteView, type ScreenAt } from '@sh/shared'
import { useEffect, useState } from 'react'
import { ask } from '../server.ts'
import { client } from '../sync.ts'
import { postJson } from './rms.ts'

/**
 * The picture of a quote's LED screens in the venue (ADR 0326). The quote on the device says there is one and what it's of;
 * the picture is the server's, asked for when the quote is opened and held as a data: address, so the printed page has it the
 * moment Print is pressed: a page that's still fetching a picture prints without it.
 */

const base = import.meta.env.VITE_API_BASE ?? ''
const at = (id: string) => `/api/quotes/${encodeURIComponent(id)}/picture`

/** Those fetched, by quote and when they were put on. A few: they're a few hundred KB each. */
const held = new Map<string, string>()
const hold = (key: string, src: string) => {
  held.set(key, src)
  for (const old of [...held.keys()].slice(0, -4)) held.delete(old)
}

const asData = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })

/** A quote's picture to show: its address once it's here; `failed` when it can't be fetched just now. */
export function useQuotePicture(q: Pick<QuoteView, 'id' | 'picture'> | undefined): { src?: string; failed?: boolean } {
  const id = q?.picture && q.id
  const key = id ? `${id} ${q.picture!.at}` : ''
  const [got, setGot] = useState<{ key: string; src?: string }>()
  useEffect(() => {
    if (!id || held.has(key)) return
    let live = true
    const get = async () => {
      try {
        const res = await fetch(`${base}${at(id)}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
        if (!res.ok) throw new Error(String(res.status))
        const src = await asData(await res.blob())
        hold(key, src)
        if (live) setGot({ key, src })
      } catch {
        if (live) setGot({ key })
      }
    }
    void get()
    // Asked for again once the signal is back.
    addEventListener('online', get)
    return () => {
      live = false
      removeEventListener('online', get)
    }
  }, [id, key])
  if (!id) return {}
  const src = held.get(key) ?? (got?.key === key ? got.src : undefined)
  return src ? { src } : got?.key === key ? { failed: true } : {}
}

/** Put on a draft: the picture, and what it's of. */
export async function sendQuotePicture(quoteId: string, of: Pick<QuotePicture, 'plan' | 'mark' | 'screens' | 'turns'> & { places: ScreenAt[] }, jpeg: Blob) {
  const data = await asData(jpeg)
  await postJson(`${at(quoteId)}?client=${encodeURIComponent(client.clientId)}`, { of, jpeg: data.slice(data.indexOf(',') + 1) })
}

export const dropQuotePicture = (quoteId: string) => ask(`${at(quoteId)}?client=${encodeURIComponent(client.clientId)}`, { method: 'DELETE' })

/** What of it the client can turn in 3D on their link (ADR 0336). */
export const letClientTurn = (quoteId: string, turns: ClientTurns) => postJson(`${at(quoteId)}/turns?client=${encodeURIComponent(client.clientId)}`, { turns })

/**
 * What the client can turn, in a line: on the quote's Edit side and in the sheet the picture is taken in, so it isn't chosen
 * for the office without being said (audit of 1 January 2027: it was only on the Client side).
 */
export const TURNS_SAID: Record<ClientTurns, string> = {
  room: 'On their link the client can turn the room and the screens in 3D.',
  screens: 'On their link the client can turn the screens in 3D, without the venue.',
  nothing: 'The client gets the picture, with nothing to turn in 3D.',
}
export const PICTURE_NOT_SHOWN = 'The picture of the screens in the venue isn’t shown to the client any more.'
