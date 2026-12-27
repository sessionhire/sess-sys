import { fileSize, type AttachmentView, type PlanVersion } from '@sh/shared'
import { useEffect, useState } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { refusal } from '../crew/Documents.tsx'
import { Fold } from '../Fold.tsx'
import { client } from '../sync.ts'

const base = import.meta.env.VITE_API_BASE ?? ''

async function ask(path: string, method: 'GET' | 'POST'): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${base}/api/attachments/${path}`, { method, cache: 'no-store', signal: AbortSignal.timeout(60_000) })
  } catch {
    throw new Error("Couldn't reach the server. Earlier files are kept there: try again when you have signal.")
  }
  if (!res.ok) throw await refusal(res)
  return res
}

/** What took its place. */
const WHY: Record<PlanVersion['why'], string> = {
  'new-file': 'until a new file was put in its place',
  corrected: 'until its size or layers were put right',
  'put-back': 'until an earlier file was put back',
}

const when = (iso: string) => new Date(iso).toLocaleString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** A 3D plan's earlier files (ADR 0334): the last few are kept, so a correction or a new drawing can be undone. */
export function PlanVersions({ doc, what }: { doc: AttachmentView; what: string }) {
  return (
    <Fold label="Earlier files of it">
      <Versions doc={doc} what={what} />
    </Fold>
  )
}

function Versions({ doc, what }: { doc: AttachmentView; what: string }) {
  const { run, error } = useAct()
  const [list, setList] = useState<PlanVersion[]>()
  const [back, setBack] = useState<PlanVersion>()
  const [busy, setBusy] = useState(false)
  const at = doc.file?.at
  useEffect(() => {
    // Asked again whenever its file changes: that puts another among them.
    void run(async () => setList(((await (await ask(`${encodeURIComponent(doc.id)}/versions`, 'GET')).json()) as { versions: PlanVersion[] }).versions))
  }, [run, doc.id, at])
  const use = async (v: PlanVersion) => {
    setBack(undefined)
    setBusy(true)
    await run(async () => void (await ask(`${encodeURIComponent(doc.id)}/versions/${encodeURIComponent(v.id)}/use?client=${encodeURIComponent(client.clientId)}`, 'POST')))
    setBusy(false)
  }
  return (
    <div className="plan-versions">
      {!list && !error && <p className="hint">Getting them…</p>}
      {list?.length === 0 && <p className="hint">None yet. When a new file is put in its place, or its size is put right, the one before is kept here.</p>}
      {list?.map((v) => (
        <div key={v.id} className="row">
          <div>
            <b>{when(v.at)}</b>
            <p>
              {fileSize(v.bytes)} · {WHY[v.why]}
            </p>
          </div>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => setBack(v)} aria-label={`Go back to ${what} of ${when(v.at)}`}>
              Go back to it
            </button>
          </div>
          {back?.id === v.id && (
            <Confirm question={`Go back to ${what} as it was on ${when(v.at)}? The one there now is kept here, so you can change your mind.`} yes="Go back to it" no="Leave it as it is" onYes={() => void use(v)} onNo={() => setBack(undefined)} />
          )}
        </div>
      ))}
      <Refusal error={error} />
    </div>
  )
}
