import { useState, type ReactNode } from 'react'
import { GetFile } from '../GetFile.tsx'
import { Icon } from '../Icon.tsx'
import { Refusal } from '../act.tsx'
import { useQuoteMode, type DraftSend } from './quoteSend.ts'

/**
 * The phone's quote bar (ADR 0261): Next, on a job's Quote tab while a draft is open, carrying what the quote comes to and how it
 * stands, and the buttons for one of two sides. Edit: Add kit (the one red), Add crew and More, which open their way in at the
 * foot of the lines and go there. Client: the draft's Send (ADR 0166) and the PDF to download. The round button at the end shows
 * the side that's away, a person for Client and a pencil for Edit, and one press brings it out.
 *
 * The switch takes about half a second, as on the design canvas (Colly's call, over the system's 240ms; ADR 0261): the round
 * button pops, the side going tucks into it and the side coming slides out from under it, the far button first; the red stays
 * where it is, its width springing to the words it now holds, and its words roll; the round button's icon turns over. Under
 * reduced motion only the fades are left. Both sides are drawn all the time and the one away is hidden, so a screen reader and
 * the keyboard meet only what is out.
 */
export function QuoteBar({
  jobId,
  send,
  label,
  pie,
  busy,
  pdf,
  error,
}: {
  jobId: string
  send: DraftSend
  /** What the Send says: "Send quote", "Generate PDF", or what stops it. */
  label: string
  /** How far the stage has got (ADR 0161), drawn in the Send while it's still to do. */
  pie?: ReactNode
  busy?: boolean
  /** The PDF as it stands, once nothing stops the Send. */
  pdf?: string
  error: string
}) {
  const [mode, setMode] = useQuoteMode(jobId, send.ready && !send.fromEmpty ? 'client' : 'edit')
  const edit = mode === 'edit'
  const away = edit ? 'client' : 'edit'
  // Each press takes the other name, so the round button's pop, its ring and the glow run again (steps.css).
  const [flips, setFlips] = useState(0)
  const pop = flips === 0 ? undefined : flips % 2 ? 'a' : 'b'
  return (
    <div className="next-dock quote-bar" role="region" aria-label="Next" data-mode={mode}>
      <p className="quote-bar-sum">
        <span className="figure">
          <small>Before VAT</small> <b>{send.net}</b>
        </span>
        {/* Said in the strip too; heard there, so not twice. */}
        <span className="save-state">{send.saved}</span>
      </p>
      <div className="quote-bar-row" data-pop={pop}>
        <span className="quote-bar-wash" aria-hidden="true" />
        <span className="quote-bar-halo" aria-hidden="true" />
        {/* One red for both sides, so it stays where it is while its words and width change. */}
        <button
          type="button"
          className="primary quote-bar-lead"
          // Marked as the draft's own Send, so the strip leaves its copy out (jobs.css), on either side: the strip goes up with the page.
          data-draft-send
          onClick={edit ? () => send.add('kit') : send.press}
          disabled={edit && send.full}
          aria-busy={(!edit && busy) || undefined}
        >
          <span className="quote-bar-words" data-side="edit" aria-hidden={!edit || undefined}>
            <Icon name="add" />
            <span>Add kit</span>
          </span>
          <span className="quote-bar-words" data-side="client" aria-hidden={edit || undefined}>
            {pie}
            <span>{label}</span>
          </span>
        </button>
        <button type="button" className="quote-bar-more" data-side="edit" data-far="" inert={!edit} onClick={() => send.add('crew')} disabled={send.full}>
          <Icon name="add" />
          <span>Add crew</span>
        </button>
        <button type="button" className="quote-bar-more" data-side="edit" inert={!edit} onClick={() => send.add('more')} aria-label="More to add">
          <span>More</span>
          <Icon name="more" />
        </button>
        {pdf ? (
          <span className="quote-bar-more" data-side="client" inert={edit}>
            <GetFile className="button" href={pdf} name="Quote.pdf" label="Download PDF" working="Getting PDF…" />
          </span>
        ) : null}
        <button
          type="button"
          className="quote-bar-mode"
          data-pop={pop}
          onClick={() => {
            setMode(away)
            setFlips((n) => n + 1)
          }}
          aria-label={edit ? 'Client: send the quote and its PDF' : 'Edit: add kit, crew and more'}
          title={edit ? 'Editing the quote. Press for the client side: Send and the PDF' : 'On the client side. Press to edit: Add kit, Add crew, More'}
        >
          <Icon name="person" className="quote-bar-icon" />
          <Icon name="edit" className="quote-bar-icon" />
        </button>
      </div>
      <Refusal error={error} />
    </div>
  )
}
