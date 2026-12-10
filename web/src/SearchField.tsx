import { useRef, useState, type ComponentProps, type Ref } from 'react'
import { Icon } from './Icon.tsx'

/**
 * A search field with a way to empty it (Colly, 10 December 2026): once anything is in it, an × at its right end clears it in
 * one tap, as a phone's own search fields do, rather than holding backspace through a scanned serial. Every list's search is
 * one of these. Clearing goes through the field's own input event, so whatever the screen does as the field changes, it does as
 * it empties; the focus stays where it was, so a phone's keyboard isn't opened by it, nor closed.
 */
export function SearchField({ ref, className, ...props }: ComponentProps<'input'> & { ref?: Ref<HTMLInputElement> }) {
  const own = useRef<HTMLInputElement | null>(null)
  const [typed, setTyped] = useState(() => String(props.value ?? props.defaultValue ?? '') !== '')
  const filled = props.value !== undefined ? String(props.value) !== '' : typed
  const hold = (el: HTMLInputElement | null) => {
    own.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) (ref as { current: HTMLInputElement | null }).current = el
  }
  const clear = () => {
    const field = own.current
    if (!field) return
    // The way React hears a change it didn't make: the value set as the browser sets it, then the input event.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    setTyped(false)
  }
  return (
    <span className={`search-field${filled ? ' filled' : ''}`}>
      <input
        {...props}
        ref={hold}
        type="search"
        className={className}
        onInput={(e) => {
          setTyped(e.currentTarget.value !== '')
          props.onInput?.(e)
        }}
      />
      {filled && !props.disabled && !props.readOnly && (
        <button type="button" className="search-clear" aria-label="Clear the search" onPointerDown={(e) => e.preventDefault()} onClick={clear}>
          <Icon name="close" />
        </button>
      )}
    </span>
  )
}
