import { CrewViews } from './crew/CrewViews.tsx'
import { RailContext } from './foot.tsx'
import { JobViews } from './jobs/PlanScreen.tsx'
import { useView } from './view.ts'
import { StockViews } from './Views.tsx'

/**
 * An area's row as the sidebar draws it for a screen that has none of its
 * own (Shell.tsx; ADR 0240): a job, a person, the price list. The same row
 * the area's lists draw, with no page of it named, so it marks the page the
 * address is beneath, if any (Views.tsx). Without it the places under Jobs
 * came and went between the list and a job, and everything under them in
 * the sidebar moved up and down with them.
 */
export function AreaViews({ area }: { area: string }) {
  const view = useView()
  // Drawn where it stands, in the sidebar's own place for it, not through the screen's slot.
  return (
    <RailContext.Provider value={null}>
      {area === '#jobs' && <JobViews current="none" />}
      {area === '#stock' && <StockViews view={view} current="none" />}
      {area === '#crew' && <CrewViews view={view} current="none" />}
    </RailContext.Provider>
  )
}
