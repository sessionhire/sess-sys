import { useRef, type MouseEvent } from 'react'

/**
 * A press outside a sheet closes it, as the design system's sheet does (ADR 0381): one that both starts and ends on the
 * veil, so text picked by a drag that runs off the sheet's edge doesn't close the sheet under it. Every sheet that opens
 * over a page takes its press from here, so none is left out and none answers it its own way: spread what this gives onto
 * the `<dialog>`. Closed the browser's way, so the focus goes back to what opened it. A dialog that asks a question isn't
 * a sheet, and stays until it's answered.
 */
export function useVeil(ref: { readonly current: HTMLDialogElement | null }) {
  const pressed = useRef(false)
  const onVeil = (e: MouseEvent) => {
    const d = ref.current
    if (!d || e.target !== d) return false
    const r = d.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  return {
    onMouseDown: (e: MouseEvent) => {
      pressed.current = onVeil(e)
    },
    onClick: (e: MouseEvent) => {
      if (pressed.current && onVeil(e)) ref.current?.close()
      pressed.current = false
    },
  }
}
