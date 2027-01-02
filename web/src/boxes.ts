import { boxesOf, clashesIn, clashLine, nowTold, stillTyped, touch, type CommandName, type InWords, type Touches } from '@sh/shared'
import { useTyped } from './typed.ts'
import { useView } from './view.ts'

/**
 * The boxes of a form that changes something already here (ADR 0304). Forms used to copy the record as they opened and
 * save that copy, so two people with the same one open undid each other: whoever pressed Save second put back every box
 * the first had changed, and neither was told.
 *
 * Now a box follows the record until someone types in it, as the design system asks of anything two people can have open,
 * so what a form sends for a box left alone is what's there now. For one they did type in, `overtaken` says before it's
 * sent when somebody else has changed it since they began, and what to; pressing Save again puts their own there instead.
 *
 * `record` is what the boxes would say for the record as the device has it now, worked out afresh each time the form is
 * drawn: from the view, not from a copy taken as the form opened. `name` is the command it saves with, which is where the
 * words for each box come from (shared/src/checked.ts).
 *
 * A form given a name of its own (`form`, as typed.ts names them) keeps what's typed in it on the device until it's saved
 * or cancelled (ADR 0380), so Back or the page loading again doesn't lose it: it opens with those boxes as they were
 * left (`back`), and since each keeps what the record said as the typing began, a box somebody else has changed meanwhile
 * is still said first. The form lets it go with `reset` once it has saved, and when it's cancelled.
 */
export function useBoxes<F extends object>(name: CommandName, record: F, words?: InWords<F>, form?: string) {
  const { seen } = useView()
  const {
    typed: touches,
    setTyped: setTouches,
    back,
    letGo,
  } = useTyped<Touches<F>>(
    form,
    () => ({}),
    (t) => Object.keys(t).length === 0,
    // A box left saying what the record says now (saved from elsewhere since) follows the record again.
    (left) => stillTyped(record, left),
  )
  const f = boxesOf(record, touches)
  const setF = (next: F | ((f: F) => F)) => setTouches((t) => touch(record, t, typeof next === 'function' ? next(boxesOf(record, t)) : next))
  return {
    /** What the boxes say. */
    f,
    setF,
    /** One box or a few, the rest as they are. */
    set: (some: Partial<F>) => setF((f) => ({ ...f, ...some })),
    /** Whether anything has been typed that the record doesn't say. */
    touched: Object.keys(touches).length > 0,
    /** Asked as the form is saved: what to refuse it with when somebody else got to a box first, or nothing when it can go. */
    overtaken(): string {
      const clash = clashesIn(touches, record)
      if (!clash.length) return ''
      setTouches((t) => nowTold(t, clash, record))
      return clashLine(name, clash, record, words)
    },
    /** How far the device had read when this was drawn, to send with the change (`client.mutate`): what came after counts as somebody else's. */
    seen,
    /** It went, in a form that stays open: what was sent follows the record again, and anything typed since is kept. */
    sent: () => setTouches((t) => Object.fromEntries(Object.entries(t).filter(([k, v]) => v !== touches[k as keyof F])) as Touches<F>),
    /** Opened again, in a component that stays, or saved or cancelled in one that keeps its typing: nothing typed, nothing kept. */
    reset: () => letGo({}),
    /** Opened with boxes as they were left unsaved (a form with a name of its own), until it's reset. */
    back,
  }
}
