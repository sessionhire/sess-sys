import { JOB_PHOTOS_AT_ONCE, mayAddJobPhotos, newId } from '@sh/shared'
import { useRef, useState } from 'react'
import { Refusal } from '../act.tsx'
import { useDocumentStorage } from '../crew/Documents.tsx'
import { PhotoGrid, PhotoViewer, sendPhoto } from '../jobs/JobPhotos.tsx'
import { useAccess } from '../role.ts'
import { useLate } from '../useLate.ts'
import { useView } from '../view.ts'

/**
 * Photos of damage or loss on a job (ADR 0252, step 2): taken of a fault that came back from a job, kept with it, shown
 * where the fault is (its card, and the job's Damage and loss) and printed on the statement for the client. They're
 * the job's photos as the show's are (ADR 0182), kept and sent the same way, but never among the show's: a dented
 * grille isn't what the next client is shown. Sent with signal, as every photo is.
 */
export function FaultPhotos({ faultId, jobId, what }: { faultId: string; jobId: string; what: string }) {
  const view = useView()
  const photos = view.jobPhotos.ofFault(faultId)
  const storage = useDocumentStorage()
  const access = useAccess()
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState<string>()
  const [at, setAt] = useState<{ done: number; of: number }>()
  const [error, setError] = useState('')
  const late = useLate(!!at)
  const mayAdd = mayAddJobPhotos(access.role) && storage?.files !== false

  const send = async (files: File[]) => {
    if (picker.current) picker.current.value = ''
    if (!files.length || at) return
    setError('')
    const picked = files.slice(0, JOB_PHOTOS_AT_ONCE)
    const failed: string[] = []
    setAt({ done: 0, of: picked.length })
    for (const [i, file] of picked.entries()) {
      try {
        await sendPhoto({ id: newId(), jobId, faultId, caption: '', tags: [] }, file)
      } catch (err) {
        failed.push(err instanceof Error ? err.message : String(err))
      }
      setAt({ done: i + 1, of: picked.length })
    }
    setAt(undefined)
    if (failed.length)
      setError(
        `${failed.length === picked.length ? (picked.length === 1 ? "The photo didn't go" : "The photos didn't go") : `${failed.length} of ${picked.length} didn't go`}: ${failed[0]}`,
      )
  }

  if (!photos.length && !mayAdd) return null
  return (
    <div className="fault-photos">
      {photos.length > 0 && <PhotoGrid photos={photos} onOpen={setOpen} label={`Photos of ${what}`} />}
      {mayAdd && (
        <>
          {/* In words, as a line's Change is: one more thing to do with the line, not the card's next step. */}
          <span>
            <button
              type="button"
              className="link"
              aria-busy={!!at || undefined}
              disabled={!!at}
              onClick={() => picker.current?.click()}
              aria-label={`Add a photo of ${what}`}
            >
              {at && late ? `Sending ${Math.min(at.done + 1, at.of)} of ${at.of}…` : photos.length ? 'Add another photo' : 'Add a photo'}
            </button>
          </span>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => void send([...(e.target.files ?? [])])}
          />
        </>
      )}
      <Refusal error={error} />
      {open && <PhotoViewer photos={photos} id={open} onPick={setOpen} onClose={() => setOpen(undefined)} />}
    </div>
  )
}
