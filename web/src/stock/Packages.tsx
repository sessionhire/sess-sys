import type { View } from '@sh/shared'
import { PackagesCard } from '../jobs/Packages.tsx'
import { StarterPackagesCard } from '../jobs/StarterPackages.tsx'
import { Top } from '../jobs/common.tsx'
import { useAccess } from '../role.ts'
import { StockViews } from '../Views.tsx'
import { AccessoryIdeasCard } from './AccessoryIdeas.tsx'

/**
 * Stock › Packages (#stock/packages): named sets of kit, a shortcut for putting their kit on a quote (ADR 0116), beside
 * racks as the other set of kit built once and used again. They were on Money's price list, which now links here. A
 * package's price is money's, so the page is for whoever sees money, as the price list is.
 */
export function PackagesScreen({ view }: { view: View }) {
  const mayMoney = useAccess().can('money')
  return (
    <div className="app warehouse packages-page">
      <Top view={view} title="Stock" views={<StockViews view={view} current="packages" />} heading="Packages" />
      {mayMoney ? (
        <>
          <StarterPackagesCard view={view} />
          <PackagesCard view={view} onPage />
          <AccessoryIdeasCard view={view} />
        </>
      ) : (
        <section className="card">
          <p className="empty">Packages carry prices, so they're for the office and directors. A director can change your role on the Crew tab.</p>
        </section>
      )}
    </div>
  )
}
