import type { Ability, View } from '@sh/shared'
import { Top } from './jobs/common.tsx'
import { useAccess } from './role.ts'
import { useView } from './view.ts'
import { Icon, type IconName } from './Icon.tsx'

/**
 * The Menu (#menu, ADR 0035): every place in the app by name, grouped as
 * the work is, so the bar keeps only the places used all day and the rest
 * is one tap behind it. Everyone reads everything (ADR 0034) but money
 * (ADR 0042), so a place is left out only when it is for changing things
 * the person's role can't, or for money: `needs` names the kinds of change,
 * checked as the screens check theirs. Three places that hold only the
 * office's or the warehouse's work (Clients, Labels, Counting) are left out
 * for staff crew the same way (audit of 3 December 2026, U8): a job still
 * links to its client, and each still opens by its address.
 */

export interface Place {
  key: string
  /** Its picture, from the shared set, beside its name. */
  icon: IconName
  href: string
  label: string
  /** What's there, in a line. */
  about: string
  /**
   * What's there for a role that reads it but can't do its work, with the ability that does: the line is written for
   * whoever opens it (UX sweep, 6 November 2026, move 4), so staff aren't told of work that isn't theirs.
   */
  reading?: { unless: Ability; about: string }
  /** Shown only to a role that can make one of these kinds of change. */
  needs?: readonly Ability[]
  /** Shown only while this holds, such as timesheets being used (ADR 0090). */
  when?: (view: View) => boolean
}

export interface PlaceGroup {
  key: string
  label: string
  places: Place[]
}

/** Anyone who runs jobs, crew, kit or stock: the office, directors and heads, and everyone while roles are off. Not staff crew. */
const OFFICE_OR_HEAD: readonly Ability[] = ['jobs', 'crew', 'kit', 'stock']

export const MENU: PlaceGroup[] = [
  {
    key: 'jobs',
    label: 'Jobs',
    places: [
      {
        key: 'jobs',
        icon: 'calendar',
        href: '#jobs',
        label: 'Jobs',
        about: 'Every job, its phases, kit and crew',
        reading: { unless: 'jobs', about: 'Every job, and the ones you are on' },
      },
      {
        key: 'plan',
        icon: 'planner',
        href: '#jobs/plan',
        // As the Jobs row names its views, so the word on the Menu is a word on the screen (audit, 5 November 2026, finding 79).
        label: 'Week and month',
        about: 'The weeks and months ahead at a glance',
      },
      {
        key: 'clients',
        icon: 'company',
        href: '#jobs/clients',
        label: 'Clients',
        about: 'Who the jobs are for, their contacts and documents',
        needs: OFFICE_OR_HEAD,
      },
      {
        key: 'venues',
        icon: 'venue',
        href: '#jobs/venues',
        label: 'Venues',
        about: 'Where the jobs are, their specs and documents',
      },
      {
        key: 'photos',
        icon: 'image',
        href: '#jobs/photos',
        label: 'Photos',
        about: 'What shows looked like, to look back on and show clients',
      },
      {
        key: 'money',
        icon: 'chart',
        href: '#jobs/money',
        label: 'Money',
        about: "Quotes to follow up, what's quoted and owed, margins, and files for the accountant",
        needs: ['money'],
      },
      {
        key: 'notes-kit',
        icon: 'kit',
        href: '#jobs/notes-kit',
        label: 'Kit in the notes',
        about: "Kit lists in jobs' notes, turned into kit lines",
        needs: ['kit'],
      },
      {
        key: 'import',
        icon: 'download',
        href: '#jobs/import',
        label: 'Bring in from Google Calendar',
        about: 'Jobs already in the calendar',
        needs: ['jobs'],
      },
      {
        key: 'tidy',
        icon: 'edit',
        href: '#jobs/tidy',
        label: 'Tidy up what came in',
        about: 'Jobs brought in as several, names, venues and clients',
        needs: ['jobs'],
      },
    ],
  },
  {
    key: 'stock',
    label: 'Stock',
    places: [
      {
        key: 'stock',
        icon: 'kit',
        href: '#stock',
        label: 'Stock',
        about: 'The catalogue, and kit going out and coming back',
      },
      {
        key: 'places',
        icon: 'warehouse',
        href: '#stock/places',
        label: 'Places',
        about: 'Where kit is kept',
      },
      {
        key: 'labels',
        icon: 'label',
        href: '#stock/labels',
        label: 'Labels',
        about: 'Print labels for kit',
        reading: { unless: 'stock', about: 'The labels on the kit, and what they say' },
        needs: OFFICE_OR_HEAD,
      },
      {
        key: 'count',
        icon: 'count',
        href: '#stock/count',
        label: 'Counting',
        about: 'Stocktakes and rolling counts',
        reading: { unless: 'stock', about: 'The counts under way, which the warehouse and heads of department do' },
        needs: OFFICE_OR_HEAD,
      },
      {
        key: 'testing',
        icon: 'inspection',
        href: '#stock/testing',
        label: 'Testing',
        about: 'Tests due, and testing a batch of kit',
        reading: { unless: 'stock', about: 'When kit is due a test, and what failed' },
      },
      {
        key: 'repairs',
        icon: 'repair',
        href: '#stock/repairs',
        label: 'Repairs',
        about: 'Damaged and missing kit to sort out',
        reading: { unless: 'stock', about: 'Broken or missing kit: report it from the item, by scanning it' },
      },
      {
        key: 'racks',
        icon: 'case',
        href: '#stock/racks',
        label: 'Racks',
        about: 'Kit built into rack cases, and what goes where',
      },
      {
        key: 'vehicles',
        icon: 'van',
        href: '#stock/vehicles',
        label: 'Vehicles',
        about: 'The vans, their checks, and the jobs they are on',
      },
      {
        key: 'buy',
        icon: 'kit',
        href: '#stock/buy',
        label: 'Purchase list',
        about: 'Kit the crew ask to be bought, and their votes',
      },
      {
        key: 'categories',
        icon: 'kit',
        href: '#stock/categories',
        label: 'Categories',
        about: 'The product categories, how many are in each, and renaming one',
        reading: { unless: 'stock', about: 'The product categories, and how many are in each' },
      },
      {
        key: 'lengths',
        icon: 'cable',
        href: '#stock/lengths',
        label: 'Lengths in names',
        about: 'Move cable lengths out of product names into their own field',
        needs: ['stock'],
      },
      {
        key: 'colours',
        icon: 'kit',
        href: '#stock/colours',
        label: 'Colours in names',
        about: 'Move colours such as Black or White out of product names into their own field',
        needs: ['stock'],
      },
      {
        key: 'import-stock',
        icon: 'download',
        href: '#stock/import',
        label: 'Bring in the stock list',
        about: 'From a spreadsheet',
        needs: ['settings'],
      },
    ],
  },
  {
    key: 'crew',
    label: 'Crew',
    places: [
      {
        key: 'crew',
        icon: 'message',
        href: '#crew',
        label: 'Calls',
        about: 'Still needs crew, and answers to check',
        reading: { unless: 'crew', about: 'The calls coming up, and who is on them' },
      },
      {
        key: 'people',
        icon: 'people',
        href: '#crew/people',
        label: 'People',
        about: 'Everyone on the crew list, and certificates running out',
      },
      {
        key: 'leave',
        icon: 'leave',
        href: '#crew/leave',
        label: 'Leave',
        about: 'Time off for staff',
        reading: { unless: 'crew', about: 'Your own leave, and asking for more' },
      },
      {
        key: 'timesheets',
        icon: 'timesheet',
        href: '#crew/timesheets',
        label: 'Timesheets',
        about: 'To approve, and not in yet',
        reading: { unless: 'crew', about: 'Your own timesheets, sent from your page' },
        when: (view) => view.office.useTimesheets,
      },
      {
        key: 'import-crew',
        icon: 'download',
        href: '#crew/import',
        label: 'Bring in the crew list',
        about: 'From a spreadsheet',
        needs: ['settings'],
      },
    ],
  },
  {
    key: 'company',
    label: 'Company',
    places: [
      {
        key: 'home',
        icon: 'home',
        href: '#home',
        label: 'Home',
        // Two people at one Company view can see its counts in different orders, so its line says so (Move 10 of the sweep of 6 November 2026).
        about: 'How things stand: the week in a line, its counts ordered for whoever is looking',
      },
      {
        key: 'admin',
        icon: 'settings',
        href: '#admin',
        label: 'Admin',
        // The switches named, so a setting used once a month is found from here (audit, 5 November 2026, finding 50).
        about: "The office, quotes and travel, labels, messages to crew, timesheets, Claude, the mailbox and calendar, backups, data and what's changed",
        needs: ['settings', 'company'],
      },
      {
        key: 'history',
        icon: 'history',
        href: '#history',
        label: 'History',
        about: 'Every change, who made it and when',
      },
    ],
  },
  {
    key: 'you',
    label: 'You',
    places: [
      {
        key: 'me',
        icon: 'person',
        href: '#me',
        label: 'You',
        about: 'Signing out, your own calendar feed and this device',
      },
      {
        key: 'notifications',
        icon: 'notifications',
        href: '#notifications',
        label: 'Notifications',
        about: "What others changed on the jobs you're on or made, and on your own things",
      },
    ],
  },
]

export function MenuScreen() {
  const view = useView()
  const { can } = useAccess()
  const show = (place: Place) => (!place.needs || place.needs.some(can)) && (!place.when || place.when(view))
  return (
    <div className="app menu">
      <Top view={view} title="Menu" root />
      <nav className="places" aria-label="Every place">
        {MENU.map((group) => {
          const places = group.places.filter(show)
          if (places.length === 0) return null
          return (
            <div key={group.key} className="card" role="group" aria-labelledby={`menu-${group.key}`}>
              <h2 id={`menu-${group.key}`}>{group.label}</h2>
              <ul className="job-list">
                {places.map((p) => (
                  <li key={p.key}>
                    <a className="job-row" href={p.href}>
                      <span className="place-icon" aria-hidden="true">
                        <Icon name={p.icon} />
                      </span>
                      <div>
                        <b>{p.label}</b>
                        <p>{p.reading && !can(p.reading.unless) ? p.reading.about : p.about}</p>
                      </div>
                      <div className="side" aria-hidden="true">
                        <Icon name="next" />
                      </div>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>
    </div>
  )
}
