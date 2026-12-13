import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './Icon.tsx'

/**
 * The rest of what can be done to a record, behind one button (audit of
 * 3 December 2026, U4; ADR 0239). A record's everyday presses stay in the
 * row; what is done to it once in its life, and what loses it (Retire,
 * Cancel this job, Remove product), used to stand beside them at the same
 * weight, a thumb's width from Change details. Here they are one press
 * further, named in words, with a loss in the bad tone and last.
 *
 * It is the design system's Menu, in its keys and states, in this app's
 * look: Enter, Space or Down on the button open it on the first item, Up on
 * the last; Up and Down move, wrapping; Home and End; a typed letter jumps
 * to the next item starting with it; Enter chooses; Escape closes and
 * returns to the button; Tab closes and moves on; a press outside closes.
 */
export interface MoreItem {
  key: string
  label: string
  onChoose: () => void
  /** A loss: drawn in the bad tone. Put it last. */
  loss?: boolean
  disabled?: boolean
}

interface Props {
  /** What can be chosen; anything falsy is left out, so a caller can write `may && {…}`. */
  items: readonly (MoreItem | false | null | undefined)[]
  /** The button's word. "More" unless the row has a second one. */
  label?: string
  /** A class for the button, where a screen finds it again to hand focus back. */
  openClass?: string
  disabled?: boolean
  /** In a row of a long list, where the word on every row would crowd it: the three dots alone, the label still its name. */
  iconOnly?: boolean
}

export function More({ items, label = 'More', openClass, disabled, iconOnly }: Props) {
  const list = items.filter((i): i is MoreItem => Boolean(i))
  const [open, setOpen] = useState(false)
  const [end, setEnd] = useState(false)
  const id = useId()
  const wrap = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  // Which item takes focus as the menu opens: the first, or the last on Up.
  const land = useRef<'first' | 'last'>('first')

  const entries = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])]

  useEffect(() => {
    if (!open) return
    // Against the edge it would cross: a menu at the end of a row opens back toward the start.
    const box = menu.current?.getBoundingClientRect()
    if (box && box.right > document.documentElement.clientWidth - 8) setEnd(true)
    const all = entries()
    ;(land.current === 'last' ? all.at(-1) : all[0])?.focus()
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open])

  if (list.length === 0) return null

  const show = (at: 'first' | 'last') => {
    land.current = at
    setEnd(false)
    setOpen(true)
  }
  const shut = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  const onButtonKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      show(e.key === 'ArrowUp' ? 'last' : 'first')
    }
  }

  const onMenuKey = (e: KeyboardEvent) => {
    const all = entries()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    const go = (i: number) => all[(i + all.length) % all.length]?.focus()
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      shut(true)
    } else if (e.key === 'Tab') setOpen(false)
    else if (e.key === 'ArrowDown') (e.preventDefault(), go(at + 1))
    else if (e.key === 'ArrowUp') (e.preventDefault(), go(at - 1))
    else if (e.key === 'Home') (e.preventDefault(), go(0))
    else if (e.key === 'End') (e.preventDefault(), go(all.length - 1))
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const letter = e.key.toLowerCase()
      const after = [...all.slice(at + 1), ...all.slice(0, at + 1)]
      after.find((el) => el.textContent?.trim().toLowerCase().startsWith(letter))?.focus()
    }
  }

  return (
    <span className="more" ref={wrap}>
      <button
        type="button"
        ref={button}
        className={['more-open', openClass, iconOnly && 'more-icon'].filter(Boolean).join(' ')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? shut(false) : show('first'))}
        onKeyDown={onButtonKey}
      >
        {iconOnly ? <span className="sr-only">{label}</span> : label}
        <Icon name="more" />
      </button>
      {open && (
        <div className="more-menu" id={id} role="menu" ref={menu} data-end={end ? '' : undefined} onKeyDown={onMenuKey}>
          {list.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={item.loss ? 'loss' : undefined}
              disabled={item.disabled}
              onClick={() => {
                // Back on the button first, so focus is somewhere if the choice opens nothing of its own.
                shut(true)
                item.onChoose()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </span>
  )
}
