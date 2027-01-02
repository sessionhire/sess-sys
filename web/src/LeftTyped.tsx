/**
 * Said at the top of a form that opened on what was typed in it and never saved (ADR 0380), in the words the LED screen
 * builder uses for the same thing, with the way to let it go: Start again puts the boxes back to what is saved.
 */
export function LeftTyped({ back, onStartAgain }: { back: boolean; onStartAgain: () => void }) {
  if (!back) return null
  return (
    <p className="hint wide left-typed" role="status">
      Opened as you left it.{' '}
      <button type="button" className="link" onClick={onStartAgain}>
        Start again
      </button>
    </p>
  )
}
