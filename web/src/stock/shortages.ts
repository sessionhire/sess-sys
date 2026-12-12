import { shortages, type View } from '@sh/shared'
import { useMemo } from 'react'

/** The forecast as the page and Stock's row count it: with who we last hired each from and their notice (ADR 0281). */
export function useShortages(view: View, today: string) {
  return useMemo(
    () => shortages(view.kit, today, { orders: view.subhire.orders, noticeOf: (name) => view.suppliers.named(name)?.record?.noticeDays }),
    [view.kit, view.subhire, view.suppliers, today],
  )
}
