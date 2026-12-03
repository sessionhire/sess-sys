import type { ReactNode } from 'react'
import { useDesk } from './foot.tsx'
import { Icon } from './Icon.tsx'

/**
 * Settings as a list of sections that each open (audit of 3 December 2026,
 * U7; ADR 0240). Admin › Company was eighteen cards one under another,
 * thirteen screens of a phone with nine filled Saves: finding the one
 * setting meant scrolling past all the others. Now the page is the list,
 * each section by its name, a line on what it holds and, for a switch,
 * whether it's on; a press opens that section alone, at an address of its
 * own, so a link elsewhere in the app can land on the very setting it means.
 *
 * On a phone the list and a section are a page each, the bar's way up going
 * back to the list. On a desk they stand side by side (the design system's
 * list and detail): the list down the left, kept in view, the open section
 * beside it at a width its fields read well at, and the first section open
 * until another is picked, so the pane is never empty. The list never moves
 * when the section changes.
 */
export interface SectionOf {
  key: string
  label: string
  /** What it holds, in a line: shown under its name where there is the room. */
  about: string
  /** How it stands, where a word says it: a switch's On or Off. */
  state?: string
  body: ReactNode
}

export interface SectionGroup {
  key: string
  label: string
  sections: readonly SectionOf[]
}

/** The section the address asks for, among those this person may see. */
export function sectionAsked(groups: readonly SectionGroup[], asked: string | undefined): SectionOf | undefined {
  return asked ? groups.flatMap((g) => g.sections).find((s) => s.key === asked) : undefined
}

export function Sections({ label, base, groups, asked }: { label: string; base: string; groups: readonly SectionGroup[]; asked: string | undefined }) {
  const desk = useDesk()
  const all = groups.flatMap((g) => g.sections)
  const chosen = sectionAsked(groups, asked)
  const open = chosen ?? (desk ? all[0] : undefined)
  const list = (
    <nav className="sections-list" aria-label={label}>
      {groups
        .filter((g) => g.sections.length > 0)
        .map((g) => (
          <div key={g.key} className="card" role="group" aria-labelledby={`sections-${g.key}`}>
            <h2 id={`sections-${g.key}`}>{g.label}</h2>
            <ul className="job-list">
              {g.sections.map((s) => (
                <li key={s.key}>
                  <a className="job-row" href={`${base}/${s.key}`} aria-current={open === s ? 'page' : undefined}>
                    <div>
                      <b>{s.label}</b>
                      <p>{s.about}</p>
                    </div>
                    <div className="side">
                      {s.state && <small>{s.state}</small>}
                      <Icon name="next" />
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </nav>
  )
  // A section asked for by the address is where the move lands (Shell.tsx): its heading takes the focus and names the tab.
  const pane = open && (
    <div className="sections-open" data-lands={chosen ? open.label : undefined} key={open.key}>
      {open.body}
    </div>
  )
  if (!desk) return chosen ? pane : list
  return (
    <div className="sections">
      {list}
      {pane}
    </div>
  )
}
