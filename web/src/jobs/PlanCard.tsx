import type { ReactNode, Ref } from 'react'

/** What the card the building is drawn in is called, on the page and in "On this screen". */
export const PLAN_CARD = 'The building in 3D'

/**
 * The first card of a 3D plan's page: the building, or the line that says it's on its way or can't be drawn. It's here, not in
 * Venue3D.tsx, so the page can draw the card before the 3D code has come down (audit of 1 January 2027: the page was one card
 * six phone screens long, and is now a card for each thing on it).
 */
export function PlanCard({ children, at }: { children: ReactNode; at?: Ref<HTMLElement> }) {
  return (
    <section className="card venue-3d" aria-label={PLAN_CARD} ref={at}>
      <h2>{PLAN_CARD}</h2>
      {children}
    </section>
  )
}
