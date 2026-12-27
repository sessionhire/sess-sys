/**
 * The 3D plans this phone has opened (ADR 0334), so a building is there again with no signal and isn't fetched twice. Kept
 * apart from the company's copy (storage.ts), which is written whole at times: a dozen buildings would make each of those
 * slow. Only a convenience, so whatever goes wrong here is as if it weren't kept.
 */
const DB = 'session-hire-plans'
const SCANS = 'session-hire-scans'
const STORE = 'plans'
/** The last looked at, with what they look like (ADR 0337). More than anyone has jobs in at once, and few enough for a phone. */
const MOST = 24

interface Kept {
  at: string
  used: number
  bytes: ArrayBuffer
}

function inShelf<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | undefined, name = DB): Promise<T | undefined> {
  return new Promise((resolve) => {
    // A store that never answers is as good as none.
    setTimeout(() => resolve(undefined), 5_000)
    let open: IDBOpenDBRequest
    try {
      open = indexedDB.open(name, 1)
    } catch {
      return resolve(undefined)
    }
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onerror = () => resolve(undefined)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction(STORE, mode)
        const asked = work(tx.objectStore(STORE))
        tx.oncomplete = () => {
          db.close()
          resolve(asked?.result)
        }
        tx.onabort = tx.onerror = () => {
          db.close()
          resolve(undefined)
        }
      } catch {
        db.close()
        resolve(undefined)
      }
    }
  })
}

/** Signed out in this tab: nothing more is put here. */
let shut = false

/** The plan's file as it was put there at `at`, if it's here. */
export async function keptPlan(id: string, at: string): Promise<ArrayBuffer | undefined> {
  const got = (await inShelf<Kept>('readonly', (s) => s.get(id) as IDBRequest<Kept>)) as Kept | undefined
  if (!got || got.at !== at) return undefined
  if (!shut) void inShelf('readwrite', (s) => void s.put({ ...got, used: Date.now() }, id))
  return got.bytes
}

export async function keepPlan(id: string, at: string, bytes: ArrayBuffer): Promise<void> {
  if (shut) return
  await inShelf('readwrite', (s) => {
    s.put({ at, bytes, used: Date.now() } satisfies Kept, id)
    const seen: { id: IDBValidKey; used: number }[] = []
    s.openCursor().onsuccess = (e) => {
      const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result
      if (c) {
        seen.push({ id: c.primaryKey, used: (c.value as Kept).used })
        return c.continue()
      }
      for (const old of seen.sort((a, b) => b.used - a.used).slice(MOST)) s.delete(old.id)
    }
    return undefined
  })
}

/**
 * A scan made on this phone that hasn't been sent (ADR 0337), one for each venue: a venue is where there's no signal, and the
 * walk round it is an hour that can't be had again.
 */
export interface UnsentScan {
  way: 'rooms' | 'shape'
  file: File
  doors: { right: number; toward: number; width: number; high: number }[]
  said: string
  at: string
}
/** False where the phone wouldn't keep it, which has to be said. */
export async function keepScan(venueId: string, scan: UnsentScan): Promise<boolean> {
  if (shut) return false
  const { file, ...rest } = scan
  // Its bytes rather than the file: some phones lose what a file kept this way points to.
  const bytes = await file.arrayBuffer()
  return (await inShelf('readwrite', (s) => s.put({ ...rest, name: file.name, bytes }, venueId), SCANS)) !== undefined
}
export async function unsentScan(venueId: string): Promise<UnsentScan | undefined> {
  const got = (await inShelf<unknown>('readonly', (s) => s.get(venueId), SCANS)) as (Omit<UnsentScan, 'file'> & { name: string; bytes: ArrayBuffer }) | undefined
  if (!got) return undefined
  const { name, bytes, ...rest } = got
  return { ...rest, file: new File([bytes], name, { type: 'model/gltf-binary' }) }
}
export const dropScan = (venueId: string) => inShelf('readwrite', (s) => void s.delete(venueId), SCANS)

/** Signing out: they go with the rest of the company's data. */
export async function forgetPlans(): Promise<void> {
  shut = true
  await Promise.all([inShelf('readwrite', (s) => void s.clear()), inShelf('readwrite', (s) => void s.clear(), SCANS)])
}
