import { documentFileName, type AttachmentView } from '@sh/shared'
import { fetchKept } from '../crew/Documents.tsx'
import { keptPlan, keepPlan } from '../planShelf.ts'
import type { ReadPlan } from './readPlan.ts'

/** A venue's 3D plan: fetched once, then from this phone, signal or not, until a new file takes its place (ADR 0334). */
export async function planBytes(doc: Pick<AttachmentView, 'id' | 'file'>): Promise<ArrayBuffer> {
  const at = doc.file?.at ?? ''
  const here = await keptPlan(doc.id, at)
  if (here) return here
  const got = await (await fetchKept('attachments', doc.id)).arrayBuffer()
  void keepPlan(doc.id, at, got)
  return got
}

const NOT_DOWN = "The part that reads drawings hasn't come down yet. Adding a 3D plan needs signal: try again when you have it."

/** The venue file made from what was picked, off the page where this browser can. */
export async function makePlan(picked: File, venue: string): Promise<ReadPlan> {
  let worker: Worker | undefined
  try {
    worker = new Worker(new URL('./venueReader.worker.ts', import.meta.url), { type: 'module', name: 'venue-reader' })
  } catch {
    // An old browser: here instead.
  }
  if (worker) {
    const w = worker
    const said = await new Promise<{ got?: ReadPlan; wrong?: string } | undefined>((done) => {
      w.onmessage = (e: MessageEvent<{ got?: ReadPlan; wrong?: string }>) => done(e.data)
      // It never started: its code didn't come, or this browser can't run it.
      w.onerror = (e) => {
        e.preventDefault()
        done(undefined)
      }
      void picked.arrayBuffer().then(
        (bytes) => w.postMessage({ name: picked.name, bytes, venue }, [bytes]),
        () => done({ wrong: "That file couldn't be read from this device. Pick it again." })
      )
    }).finally(() => w.terminate())
    if (said?.wrong) throw new Error(said.wrong)
    if (said?.got) return said.got
  }
  let part
  try {
    part = await import('./readPlan.ts')
  } catch {
    throw new Error(NOT_DOWN)
  }
  return part.readPlan(picked.name, await picked.arrayBuffer(), venue)
}

/** Whether a plan is a model kept as itself (ADR 0334), by how it starts. */
export const isGlb = (file: ArrayBuffer) => new TextDecoder('latin1').decode(new Uint8Array(file, 0, Math.min(4, file.byteLength))) === 'glTF'

/** A plan's file to open elsewhere, named for its venue. */
export async function planFile(doc: AttachmentView, whose: string): Promise<File> {
  const file = await planBytes(doc)
  const name = documentFileName(whose, doc.title, 'venue')
  return isGlb(file) ? new File([file], name.replace(/\.venue\.json$/, '.glb'), { type: 'model/gltf-binary' }) : new File([file], name, { type: 'application/json' })
}
