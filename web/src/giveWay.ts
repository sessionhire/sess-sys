import { dsTiming } from '@sh/shared'
import { useEffect, useRef, type RefObject } from 'react'

/**
 * A press that's done at once, and whose button gives way to its own way back in the same place (ADR 0306, ADR 0307). The focus
 * goes to what took its place, by `next`; and a second press sooner than a decision could be isn't taken, as a double-click, or a
 * bounce on a touch screen, would land on the way back and undo what the first had just done.
 *
 * `state` is what the press changes. `press` is given the work, which says whether it was done.
 */
export function useGiveWay<T extends HTMLElement>(state: unknown): { next: RefObject<T | null>; press: (work: () => Promise<boolean>) => void } {
  const next = useRef<T>(null)
  const pressed = useRef<number | undefined>(undefined)
  const moves = useRef(false)
  useEffect(() => {
    if (!moves.current) return
    moves.current = false
    next.current?.focus()
  }, [state])
  const press = (work: () => Promise<boolean>) => {
    const now = performance.now()
    if (pressed.current !== undefined && now - pressed.current < dsTiming.settle) return
    pressed.current = now
    moves.current = true
    void work().then((ok) => {
      if (!ok) moves.current = false
    })
  }
  return { next, press }
}
