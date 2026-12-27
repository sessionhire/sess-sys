import { readPlan } from './readPlan.ts'

/** Reads a building off the page (ADR 0334), so a large drawing or scan doesn't freeze the app while it's made ready. */
interface Asked {
  name: string
  bytes: ArrayBuffer
  venue: string
}
const here = self as unknown as { onmessage: (e: MessageEvent<Asked>) => void; postMessage: (m: unknown, move?: Transferable[]) => void }
here.onmessage = async ({ data }) => {
  try {
    const got = await readPlan(data.name, data.bytes, data.venue)
    here.postMessage({ got }, [got.file])
  } catch (err) {
    here.postMessage({ wrong: err instanceof Error ? err.message : "That file can't be read." })
  }
}
