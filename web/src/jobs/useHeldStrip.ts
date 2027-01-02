import { useLayoutEffect, type RefObject } from 'react'

/**
 * A desk's strip over a long quote keeps one row in view, not all of itself (ADR 0389): it's held at the top of the window by
 * its last row, so the figures and the chips above that go up with the page. Nothing on the page changes height as it does.
 *
 * `--above` is how tall what's above the row is, which the strip's `top` takes off, and `data-held` is on the strip while the
 * row is held (jobs.css). Both are set here rather than drawn by React, as a whole quote would be drawn again each time the
 * page passed the place.
 */
export function useHeldStrip(strip: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const el = strip.current
    const row = el?.querySelector<HTMLElement>('.quote-sides')
    if (!on || !el || !row || typeof ResizeObserver === 'undefined') return
    const look = () => {
      const held = el.getBoundingClientRect().top <= (parseFloat(getComputedStyle(el).top) || 0) + 1
      if (held) el.dataset.held = ''
      else delete el.dataset.held
    }
    const measure = () => {
      el.style.setProperty('--above', `${row.offsetTop - parseFloat(getComputedStyle(el).paddingTop)}px`)
      look()
    }
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    measure()
    addEventListener('scroll', look, { passive: true })
    return () => {
      watch.disconnect()
      removeEventListener('scroll', look)
      el.style.removeProperty('--above')
      delete el.dataset.held
    }
  }, [on])
}
