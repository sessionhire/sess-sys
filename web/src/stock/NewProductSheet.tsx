import type { Department, View } from '@sh/shared'
import { useEffect, useRef } from 'react'
import { Icon } from '../Icon.tsx'
import { NewProduct } from './StockScreen.tsx'

/**
 * A new product made from a quote's Add kit, in a sheet over the quote as a product's page opens there (ProductSheet), so the
 * office can add what the stock list doesn't have without losing their place: from the end at a desk, the whole screen on a
 * phone, where the sheet is the page and scrolls as one (no captive scroll). It's Stock's New product form, starting with the
 * name that found nothing; once added, the sheet shuts and the product goes on the quote. Escape, Close or the veil shut it
 * with nothing made, and focus goes back to where it was.
 */
export function NewProductSheet({
  view,
  name,
  department,
  priced,
  onMade,
  onClose,
}: {
  view: View
  name: string
  department: Department
  priced: boolean
  onMade: (id: string) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      className="product-sheet new-product-sheet"
      ref={ref}
      aria-labelledby="new-product-sheet-title"
      onClose={onClose}
      // A press on the veil (outside the sheet's box) closes it, as the system's sheet() does.
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) ref.current.close()
        }
      }}
    >
      <div className="product-sheet-bar screen-sheet-bar">
        <h2 id="new-product-sheet-title">New product</h2>
        <button type="button" onClick={() => ref.current?.close()}>
          <Icon name="close" />
          Close
        </button>
      </div>
      <div className="app warehouse in-sheet">
        <section className="card">
          <p className="hint">It goes in the stock list with nothing counted yet, and on this quote as a kit line.</p>
          <NewProduct
            view={view}
            department={department}
            name={name}
            priced={priced}
            onMade={(id) => {
              onMade(id)
              ref.current?.close()
            }}
          />
        </section>
      </div>
    </dialog>
  )
}
