import { MAX_SIGHT_BYTES, type VenueSight, type VenueSightDetails } from '@sh/shared'
import { refusal } from '../crew/Documents.tsx'
import { keepPlan, keptPlan } from '../planShelf.ts'
import { client } from '../sync.ts'
import { thisDevice } from '../thisDevice.ts'

/** A plan's 360 photos and scans of how it looks (ADR 0337), to and from the server. Seen once, they're kept on this phone as the plan is. */

const base = import.meta.env.VITE_API_BASE ?? ''

export async function sightBytes(s: Pick<VenueSight, 'id' | 'fileAt'>): Promise<ArrayBuffer> {
  const here = await keptPlan(s.id, s.fileAt)
  if (here) return here
  let res: Response
  try {
    res = await fetch(`${base}/api/venue-sights/${encodeURIComponent(s.id)}/file`, { cache: 'no-store', signal: AbortSignal.timeout(120_000) })
  } catch {
    throw new Error(`It didn't come. It opens with signal the first time, and is kept on ${thisDevice()} after.`)
  }
  if (!res.ok) throw await refusal(res)
  const got = await res.arrayBuffer()
  void keepPlan(s.id, s.fileAt, got)
  return got
}

export async function sendSight(details: VenueSightDetails, file: Blob): Promise<void> {
  const { id, ...rest } = details
  let res: Response
  try {
    res = await fetch(`${base}/api/venue-sights/${encodeURIComponent(id)}/file?${new URLSearchParams({ client: client.clientId, details: JSON.stringify(rest) })}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
      signal: AbortSignal.timeout(300_000),
    })
  } catch {
    throw new Error("Couldn't reach the server. This needs signal to send: leave it open here and press it again when you have some.")
  }
  if (!res.ok) throw await refusal(res)
}

/** As wide as any phone draws in one picture, and as sharp as one looks. */
const WIDEST = 4096

/** A 360 photo made ready: no wider than a phone can draw, as a JPEG. */
export async function readyPhoto(picked: File): Promise<Blob> {
  const url = URL.createObjectURL(picked)
  try {
    const picture = new Image()
    picture.src = url
    try {
      await picture.decode()
    } catch {
      throw new Error("That photo can't be opened here. Export it from the camera's own app as a JPEG.")
    }
    const [w, h] = [picture.naturalWidth, picture.naturalHeight]
    if (Math.abs(w / h - 2) > 0.02) throw new Error("That isn't a whole 360 photo: one is twice as wide as it is high. Export it from the camera's own app as a 360 JPEG, not a flat view or the two round pictures.")
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(WIDEST, w)
    canvas.height = canvas.width / 2
    canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86))
    if (!made || made.size > MAX_SIGHT_BYTES) throw new Error("That photo couldn't be made ready on this device. Try it on a computer.")
    return made
  } finally {
    URL.revokeObjectURL(url)
  }
}
