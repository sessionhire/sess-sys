/**
 * An area's pages, side by side in one row under its header (ADR 0041's
 * tidy-up of where things live). The row holds only ways of seeing the
 * area's list (review of 11 November 2026, finding 8): Jobs' List, Board,
 * Calendar, Week and Month; Stock's Catalogue, Places and Racks (ADR 0074);
 * Crew's Calls and People (crew/CrewViews.tsx, as its counts are the Crew
 * tab's). The area's other places are on a quieter line under it, "Also
 * here": Clients, Venues and Money for the roles that see it (ADR 0042);
 * Labels, Counting, Testing, Repairs, Vehicles and the Purchase list (ADR
 * 0077); Leave and Timesheets. Moving along the row is lateral, so
 * the row's pages have no way up: the row is how to get between them, and the
 * current one is marked. The "Also here" pages are beneath the area, so they
 * have its way up (jobs/common.tsx), to the view it was left on (leftAt.ts). The row comes first under the bar, before the
 * page's title (Top's `views`). A row longer than the screen, as on a phone,
 * stays one line and scrolls sideways: the current page is brought into
 * view, and the edge with more past it fades, so no page is hidden off the
 * edge with nothing to say so (audit P2 23).
 */

import { standing, subhireRows, toFinish, toOrderNow, type View } from '@sh/shared'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RailContext } from './foot.tsx'
import { useMoreEdges } from './more.tsx'
import { useMyKitDepartment } from './Narrowed.tsx'
import { useAccess } from './role.ts'
import { useToday } from './view.ts'
import { useShortages } from './stock/shortages.ts'
import { consumablesLow } from './stock/consumablesLow.ts'

export interface AreaPage {
  key: string
  href: string
  label: string
  /** Things waiting there, said after its name: repairs open, tests due. */
  count?: number
}

interface ViewsProps {
  label: string
  pages: readonly AreaPage[]
  more?: readonly AreaPage[]
  current: string
}

/**
 * On a desk the row is drawn in the sidebar, under the area's place (Shell.tsx's slot, ADR 0240; audit of 3 December 2026, U2): the
 * same links under the same name, so whatever finds them by their navigation still does, and the page starts with its title and its
 * list rather than a switcher 1,200px wide. On a phone or a tablet, where the places are a bar along the foot, it stays in the page.
 * Drawn afresh when it moves between the two (a window dragged narrower), so the row's own listeners are on the one that's shown.
 */
export function Views(props: ViewsProps) {
  const rail = useContext(RailContext)
  const claim = rail?.claim
  // Before the browser draws, so the sidebar's own row (Shell.tsx's, for a screen with none) and this one are never both shown.
  useLayoutEffect(() => claim?.(), [claim])
  if (!rail) return <ViewsNav key="page" {...props} />
  return rail.slot ? createPortal(<ViewsNav key="rail" {...props} />, rail.slot) : null
}

/** The address, kept up with as it changes. */
function useAddress(): string {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return hash
}

function ViewsNav({ label, pages, more, current: named }: ViewsProps) {
  // A screen names the page it is. One that isn't any of them (the sidebar's own row on a desk, beside a job or a client) marks the
  // page the address is beneath, the longest that fits: a client's page marks Clients, the price list Money. The area's first page
  // is left out, as every address in the area is beneath it: a job opened from the Board isn't on the List.
  const hash = useAddress()
  const all = [...pages, ...(more ?? [])]
  const beneath = all
    .slice(1)
    .filter((p) => hash.startsWith(`${p.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]
  const current = all.some((p) => p.key === named) ? named : (beneath?.key ?? '')
  const row = useRef<HTMLDivElement>(null)
  // The current page brought into view; the edge with more past it fades (more.tsx).
  useLayoutEffect(() => {
    const el = row.current
    const at = el?.querySelector<HTMLElement>('[aria-current]')
    if (el && at && (at.offsetLeft < el.scrollLeft || at.offsetLeft + at.offsetWidth > el.scrollLeft + el.clientWidth))
      el.scrollLeft = at.offsetLeft - (el.clientWidth - at.offsetWidth) / 2
  }, [current])
  useMoreEdges(row)
  // The other places are one line on a phone as well, scrolling sideways with the same fade (audit of 3 December 2026, U1): nine
  // of them wrapped over three rows on Stock, above the first product.
  const others = useRef<HTMLParagraphElement>(null)
  useMoreEdges(others, more?.length)
  const link = (p: AreaPage) => (
    <a key={p.key} href={p.href} aria-current={p.key === current ? 'page' : undefined}>
      {p.label}
      {!!p.count && <span className="views-count"> {p.count}</span>}
    </a>
  )
  return (
    // On one of the "Also here" places, a page under the area and not a view of it, a phone shows the way back and the title only
    // (app.css): the row and the line under it were 256px of Stock's first screen on every one of them (audit of 3 December 2026, U1).
    <nav className="views-nav" data-under={pages.some((p) => p.key === current) ? undefined : ''} aria-label={label}>
      <div className="views more-edges" ref={row}>
        {pages.map(link)}
      </div>
      {/* The area's other places, not ways of seeing its list (review of 11 November 2026, finding 8): on a line of their own
          under the row, quieter, so the row holds only the views and fits a phone, and none of them is hidden behind a press.
          One line on a phone, scrolled sideways; wrapping at a desk, where there is the room. */}
      {!!more?.length && (
        <p className="views-more more-edges" ref={others}>
          <span className="views-more-word">Also here</span>
          {more.map(link)}
        </p>
      )}
    </nav>
  )
}

/**
 * The same row when the views are one page seen for someone else rather than pages of their own: Home's Company,
 * Department, Warehouse and Me (Colly, 10 November 2026: "the same component as the others"). Drawn, sized and
 * scrolled as the area's row is, the chosen one filled; they're toggles, not links, as the page stays where it is,
 * and a press keeps the focus where it was (audit finding 22).
 */
export function ViewChoice<K extends string>({ label, choices, current, onChoose }: { label: string; choices: readonly (readonly [K, string])[]; current: K; onChoose: (k: K) => void }) {
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = row.current
    const at = el?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (el && at && (at.offsetLeft < el.scrollLeft || at.offsetLeft + at.offsetWidth > el.scrollLeft + el.clientWidth))
      el.scrollLeft = at.offsetLeft - (el.clientWidth - at.offsetWidth) / 2
  }, [current])
  useMoreEdges(row)
  return (
    <div className="views more-edges" role="group" aria-label={label} ref={row}>
      {choices.map(([k, name]) => (
        <button
          key={k}
          type="button"
          aria-pressed={k === current}
          onClick={(e) => {
            e.currentTarget.focus()
            onChoose(k)
          }}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

/**
 * Stock's row: what the warehouse looks at, each a page, with the tests overdue, the repairs open and the places to count
 * this week counted on theirs, each the list Home counts and the page lists (shared/src/sync/standing.ts). Counted only
 * for a role that can act on them (ADR 0034), as Crew's row is: to anyone else they'd be a to-do list that isn't theirs.
 * A head's are their own kit's, as Testing and Repairs start on it and Crew's row counts their people (Move 3 of the
 * sweep of 6 November 2026); the places to count are nobody's department, so they're everyone's.
 */
export function StockViews({ view, current }: { view: View; current: string }) {
  const department = useMyKitDepartment()
  const today = useToday()
  const lists = standing(view, today, { department: department || undefined })
  const access = useAccess()
  const mayStock = access.can('stock')
  const mayMoney = access.can('money')
  const count = (n: number) => (mayStock ? n : 0)
  // Sub-hire that's late (ADR 0256): not ordered, in, out or back by its day.
  const subhireLate = subhireRows(view.subhire, view.jobs, today).filter((r) => r.late).length
  // Kit to hire in whose day to order by has come (ADR 0280).
  const orderNow = toOrderNow(useShortages(view, today))
  // Vehicles whose road checks have run out: they can't be booked until someone updates them (ADR 0047).
  const vehicles = new Set(view.vehicles.reminders.filter((r) => r.ranOut && r.kind !== 'service').map((r) => r.vehicle.id)).size
  return (
    <Views
      label="Stock pages"
      current={current}
      pages={[
        { key: 'catalogue', href: '#stock', label: 'Catalogue' },
        { key: 'places', href: '#stock/places', label: 'Places' },
        { key: 'racks', href: '#stock/racks', label: 'Racks' },
        // Named sets of kit to put on a quote in one go (ADR 0116), beside racks as the other set of kit built once and used again.
        // Their prices are money's, so they're for whoever sees money, as the price list was.
        ...(mayMoney ? [{ key: 'packages', href: '#stock/packages', label: 'Packages' }] : []),
        // The catalogue again, by what each product has earned from hire (ADR 0249): money's too.
        ...(mayMoney ? [{ key: 'earnings', href: '#stock/earnings', label: 'Earnings' }] : []),
      ]}
      more={[
        // The products' categories, each renamed on every product in it at once (ADR 0265).
        { key: 'categories', href: '#stock/categories', label: 'Categories' },
        { key: 'labels', href: '#stock/labels', label: 'Labels' },
        { key: 'count', href: '#stock/count', label: 'Counting', count: count(lists.counts.length) },
        { key: 'testing', href: '#stock/testing', label: 'Testing', count: count(lists['cant-go'].length) },
        { key: 'repairs', href: '#stock/repairs', label: 'Repairs', count: count(lists.faults.length) },
        { key: 'vehicles', href: '#stock/vehicles', label: 'Vehicles', count: count(vehicles) },
        // Who we hire kit in from (ADR 0253), beside what we buy.
        { key: 'suppliers', href: '#stock/suppliers', label: 'Suppliers' },
        // Every job's hire from every supplier, by where it's at (ADR 0256): what's late counted, for whoever runs the stock.
        { key: 'subhire', href: '#stock/subhire', label: 'Sub-hire', count: count(subhireLate) },
        // What booked jobs need more of than we have, and the day to order it by (ADR 0280): beside the sub-hire it leads to.
        { key: 'shortages', href: '#stock/shortages', label: 'Shortages', count: count(orderNow) },
        // Whether to buy what we keep hiring in (ADR 0283): money's, beside the shortages that lead to it.
        ...(mayMoney ? [{ key: 'buy-or-hire', href: '#stock/buy-or-hire', label: 'Buy or hire' }] : []),
        // Kit used up on jobs (ADR 0285): how many are running low, beside the purchase list they go on.
        { key: 'consumables', href: '#stock/consumables', label: 'Consumables', count: count(consumablesLow(view)) },
        { key: 'buy', href: '#stock/buy', label: 'Purchase list' },
        // Anyone adds products (ADR 0203); whoever runs the stock sees how many others added are waiting to be looked over.
        { key: 'add', href: '#stock/add', label: 'Add products', count: count(view.warehouse.models.filter((m) => m.toCheck && !m.mistake).length) },
        // Products the office added, for the warehouse to fill in with them in hand (ADR 0224).
        { key: 'finish', href: '#stock/finish', label: 'To finish', count: count(toFinish(view.warehouse.models).length) },
      ]}
    />
  )
}
