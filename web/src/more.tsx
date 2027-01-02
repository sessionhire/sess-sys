import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'

/**
 * More this way: which edges of a box that scrolls sideways have more past
 * them, kept as `data-more` (left, right or both) for the fade app.css draws
 * on `.more-edges`. One cue for "there's more off this edge" wherever a row
 * or a table is wider than the phone: an area's row (Views.tsx), On this
 * screen, a page's tabs, the quote and Money tables and the planner (audit
 * P2 23; 20 October 2026, findings 13 and 77). Watched as the box scrolls
 * and as it or what's in it changes size, so a table that grows shows the
 * fade without a scroll.
 */
export function useMoreEdges(ref: RefObject<HTMLElement | null>, on: unknown = true) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const edges = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      const more = left && right ? 'both' : left ? 'left' : right ? 'right' : ''
      if (el.dataset.more !== more) el.dataset.more = more
    }
    edges()
    el.addEventListener('scroll', edges, { passive: true })
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(edges)
    if (sized) {
      sized.observe(el)
      for (const child of el.children) sized.observe(child)
    }
    return () => {
      el.removeEventListener('scroll', edges)
      sized?.disconnect()
    }
  }, [ref, on])
}

/**
 * The same cue down a list that scrolls in its own box: the places under an area in the sidebar, on a screen too short for them
 * all (audit of 1 January 2027: with Stock open, Crew and Menu were below the foot of most laptops, and nothing said the sidebar
 * moved). `data-more` is up, down or both, and `.more-edges.more-y` draws the fade. What is in the box arrives after it (Views.tsx
 * draws into the sidebar's slot), so that is watched too. `keep` names the row that has to stay in sight, the place that is open:
 * it is brought clear of the fade when it changes, and left alone while someone scrolls.
 */
export function useMoreUpDown(el: HTMLElement | null, keep?: string) {
  useLayoutEffect(() => {
    if (!el) return
    let kept: Element | null = null
    const edges = () => {
      const up = el.scrollTop > 1
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1
      const more = up && down ? 'both' : up ? 'up' : down ? 'down' : ''
      if (el.dataset.more !== more) el.dataset.more = more
    }
    const look = () => {
      const row = keep ? el.querySelector(keep) : null
      if (row && row !== kept && el.scrollHeight > el.clientHeight + 1) {
        const box = el.getBoundingClientRect()
        const at = row.getBoundingClientRect()
        if (at.top < box.top + FADE) el.scrollTop -= box.top + FADE - at.top
        else if (at.bottom > box.bottom - FADE) el.scrollTop += at.bottom - box.bottom + FADE
      }
      kept = row
      edges()
    }
    look()
    el.addEventListener('scroll', edges, { passive: true })
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    sized?.observe(el)
    const changed = typeof MutationObserver === 'undefined' ? null : new MutationObserver(look)
    changed?.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] })
    return () => {
      el.removeEventListener('scroll', edges)
      sized?.disconnect()
      changed?.disconnect()
    }
  }, [el, keep])
}

/** How far the fade reaches in from an edge (app.css), so a row kept in sight is kept clear of it. */
const FADE = 48

/** A table's box that scrolls sideways on a phone, with the fade at the edge that has more. */
export function Sideways({ className, children }: { className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useMoreEdges(box)
  return (
    <div className={`${className} more-edges`} ref={box}>
      {children}
    </div>
  )
}
