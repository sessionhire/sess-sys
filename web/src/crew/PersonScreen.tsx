import {
  phoneShown,
  CERTIFICATE_KINDS,
  CERTIFICATE_LABELS,
  certificateState,
  companyLine,
  daysLabel,
  eachDay,
  euro,
  vettingLine,
  newId,
  type CallView,
  type OfferView,
  type PersonView,
  type ProjectStatus,
  type View,
  HIDDEN_FOR_YOUR_ROLE,
  TIME_GROUPS,
} from '@sh/shared'
import { DriveRows } from './DriveRows.tsx'
import { bookedDaysByPerson, restOutlook, shiftsByPerson, drivesOf, DEFAULT_LEVEL, firstName, notVetted, TRADING_NAME, welcomeWords, CERTIFICATE_SOON_DAYS, certificateName, daysBetween, dayLabel, whatsappNumber } from '@sh/shared'
import { archiveRefusal, holdsARole, mayArchive, ROLE_LABELS, ROLE_LINES, ROLES, roleOfPerson, signInAbility, soonestFirst, type Role } from '@sh/shared'
import { useEffect, useId, useRef, useState } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { Heading, Icon } from '../Icon.tsx'
import { Page } from '../jobs/common.tsx'
import { TabPanel, Tabs, useTab } from '../Tabs.tsx'
import { Avatar, photoOf } from '../Picture.tsx'
import { Pending } from '../StatusPill.tsx'
import { useAccess } from '../role.ts'
import { PaymentCard } from './PaymentCard.tsx'
import { IdentityCard } from './IdentityCard.tsx'
import { SignOutEverywhere } from './SignOutEverywhere.tsx'
import { CrewSignedIn } from './CrewSignedIn.tsx'
import { client } from '../sync.ts'
import { CREW, PEOPLE } from '../Up.tsx'
import { useToday } from '../view.ts'
import { CombineWith } from './Combine.tsx'
import { asBooking, BookingRow, stoppedBookings } from './BookingRow.tsx'
import { useMe } from './Leave.tsx'
import { linkFor, SendButtons } from './Messages.tsx'
import { PersonForm, personForm } from './People.tsx'
import { hasKept } from '../typed.ts'
import { Documents } from './Documents.tsx'
import { useFeedAddress } from './feed.ts'
import { OwnCalendarCard } from './OwnCalendar.tsx'
import { PersonPhoto } from './PersonPhoto.tsx'
import { useHoldTheDay } from './reach.tsx'
import { SkillGrades, showsGrades } from './SkillGrades.tsx'

/**
 * One person on a page of their own (#crew/person/<id>): who they are and
 * how to reach them, what they're booked on, offered and off for, what
 * they hold, what they've worked, and their private link. The People list
 * on Crew is one line each and opens this; before, all of it opened in
 * place inside the list. Their picture (ADR 0038) is beside their name.
 */

/** Where a person's page is. */
export const personHref = (id: string) => `#crew/person/${encodeURIComponent(id)}`

/** "Fri 3 Oct 2027": a certificate's expiry wants its year. */
const dateLabel = (d: string) => `${dayLabel(d)} ${d.slice(0, 4)}`

/** A person's page in parts (ADR 0082), one at a time under their name. */
export type PersonPart = 'coming' | 'details' | 'documents' | 'worked' | 'link'
const PERSON_PARTS: readonly PersonPart[] = ['coming', 'details', 'documents', 'worked', 'link']
// The time parts in the word table's names (UX sweep, 6 November 2026, move 4); the key stays 'worked' in addresses.
const PERSON_LABELS: Record<PersonPart, string> = { coming: TIME_GROUPS.coming, details: 'Details', documents: 'Documents', worked: TIME_GROUPS.past, link: 'Their link' }

export function PersonScreen({
  view,
  id,
  part: asked,
  onArchived,
}: {
  view: View
  id: string
  part?: string
  onArchived: (p: { id: string; name: string }) => void
}) {
  const person = view.crew.people.find((p) => p.id === id)
  const up = { steps: [CREW, PEOPLE], here: person?.name }
  const access = useAccess()
  // Their own page, by their account or, while sign-in is off, by who this device says it is, as Home › Me goes by: their
  // link is anyone's own to open (audit, 20 October 2026, finding 35), and the page says theirs in their words, its bookings
  // by the name Home › Me and their link give them (UX sweep, 6 November 2026, move 6).
  const { me } = useMe(view)
  const own = !!person && person.id === (access.personId ?? me?.id)
  // Not a tab holding only "your role doesn't see it" either (audit, 5 November 2026, finding 94).
  const parts = PERSON_PARTS.filter((p) => p !== 'link' || (person && !person.archived && (own || (access.can('crew') && !person.linkHidden))))
  const [part, pick] = useTab({ parts, asked, remember: 'sh.personPart', address: (p) => `${personHref(id)}/${p}` })
  if (!person)
    return (
      <Page view={view} title="Crew" className="crew person-page" up={up}>
        <section className="card">
          <p className="empty">This person isn't on this device. They may still be on their way: check again once it says “Up to date”.</p>
        </section>
      </Page>
    )
  return (
    <Page
      view={view}
      title="Crew"
      className="crew person-page"
      up={up}
      picture={<Avatar name={person.name} src={photoOf(person)} size="large" />}
      heading={person.name}
      badge={<Pending pending={person.pending} />}
      sub={<WhoLine person={person} />}
    >
      <Reach person={person} />
      <Warnings person={person} />
      <NewOnTheList person={person} emails={view.office.emailApplicants} />
      <Tabs
        label={`About ${person.name}`}
        id="person"
        parts={parts}
        labels={own ? { ...PERSON_LABELS, coming: 'Your bookings', link: 'Your page' } : PERSON_LABELS}
        current={part}
        counts={{ worked: person.worked.length || undefined }}
        onPick={pick}
      />
      <TabPanel id="person" current={part}>
        {part === 'coming' && (
          <>
            <ComingUp person={person} view={view} own={own} onArchived={onArchived} />
            <OwnCalendarCard person={person} view={view} />
          </>
        )}
        {part === 'details' && (
          <>
            <Who person={person} view={view} />
            <SkillGrades person={person} crew={view.crew} mayCrew={access.can('crew')} />
            <PaymentCard person={person} />
            <IdentityCard person={person} />
            <SignOutEverywhere person={person} />
            <CrewSignedIn person={person} on={view.office.crewSignIn} />
          </>
        )}
        {part === 'documents' && (
          <>
            <section className="card" aria-label="Certificates">
              <Heading icon="certificate">Certificates</Heading>
              <CertificateLines person={person} />
            </section>
            <Documents person={person} />
          </>
        )}
        {part === 'worked' && <Worked person={person} />}
        {part === 'link' && <TheirLink person={person} own={own} />}
      </TabPanel>
      {/* Who changed their details and when (audit, 5 November 2026, finding 51). */}
      <p className="hint page-foot">
        <a href={`#history/person/${person.id}`}>History of {person.name}'s details</a>
      </p>
    </Page>
  )
}

/** Under their name: staff or freelancer, department, an applicant not vetted yet, and the name they go by. */
function WhoLine({ person }: { person: PersonView }) {
  const kind = person.kind === 'staff' ? (person.role ? ROLE_LABELS[person.role] : 'Staff') : 'Freelancer'
  return (
    <>
      <p>{[kind, person.department, person.levelHidden ? null : vettingLine(person.level)].filter(Boolean).join(' · ')}</p>
      {person.knownAs && <p>Goes by {person.knownAs}</p>}
    </>
  )
}

/** Ringing, messaging or emailing them, under their name whichever part is open. */
function Reach({ person }: { person: PersonView }) {
  const phone = person.phone?.trim()
  const email = person.email?.trim()
  if (!phone && !email) return null
  return (
        <div className="actions reach">
          {phone && (
            <a className="button" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
              <Icon name="phone" />
              Call {phoneShown(phone)}
            </a>
          )}
          {phone && (
            <a className="button" href={`https://wa.me/${whatsappNumber(phone)}`} target="_blank" rel="noreferrer">
              <Icon name="message" />
              WhatsApp
            </a>
          )}
          {email && (
            <a className="button" href={`mailto:${email}`}>
              <Icon name="mail" />
              Email
            </a>
          )}
        </div>
  )
}

/** What the office must see whichever part is open (ADR 0082): archived. Someone who looks brought in twice is for Tidy up under Menu, not here. */
function Warnings({ person }: { person: PersonView }) {
  return person.archived ? (
    <p className="warn-line">Archived: kept for the record, and offered no work. Bring them back from the Archived list on Crew.</p>
  ) : null
}

/**
 * Someone taken on and not vetted yet (user flows of 24 November 2026, gap 6): after Take on nothing carried them
 * forward. Their page's address was two taps away as Copy link, and nothing said they were out of Offer to… until
 * moved up. Whichever part is open, for whoever can do either: send them their page from this phone, with the words
 * filled in, and mark them as vetted, which is when this goes.
 */
function NewOnTheList({ person, emails }: { person: PersonView; emails: boolean }) {
  const mayCrew = useAccess().can('crew')
  const { run, error } = useAct()
  if (!mayCrew || !notVetted(person) || person.levelHidden) return null
  const link = person.linkHidden ? '' : linkFor(person)
  const words = welcomeWords(person.firstName || firstName(person), link, TRADING_NAME)
  return (
    <section className="card" aria-label="New on the crew list">
      <Heading icon="person">New on the crew list</Heading>
      <p>
        An applicant, not vetted yet, so out of Offer to… until you mark them as vetted.{' '}
        {emails ? 'They’re emailed the link to their page when taken on; send it again here if it didn’t reach them.' : 'Nothing has been sent to them: send them their page, where they keep their details, days off and documents.'}
      </p>
      <div className="actions">
        {link && <SendButtons person={person} text={words.text} subject={words.subject} inJob />}
        <button type="button" onClick={() => void run(() => client.mutate('person.level', { id: person.id, level: DEFAULT_LEVEL }))}>
          Mark as vetted
        </button>
      </div>
      <Refusal error={error} />
    </section>
  )
}

/** Their photo, what the office keeps about them, and changing it. */
function Who({ person, view }: { person: PersonView; view: View }) {
  const access = useAccess()
  // Someone whose role doesn't cover crew sees a person as they are, with nothing to change (ADR 0034).
  const mayEdit = access.can('crew') && !person.archived
  const role = roleOfPerson(person)
  // Their main email is how they're written to; for someone with a role, only who changes settings changes it, as with the email itself.
  // And a freelancer's by whoever is sent their link (ADR 0356).
  const mayMakeMain = mayEdit && (!holdsARole(person) || access.can(signInAbility(person.role))) && !(person.kind === 'freelancer' && person.linkHidden)
  // Open again when it was left with something typed and not saved (ADR 0380): as it was, without taking the focus.
  const [editing, setEditing] = useState<boolean | 'left'>(() => (hasKept(personForm(person.id)) ? 'left' : false))
  // Saved or left, the focus goes back to Change details, which the form stood in for.
  const change = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef<boolean | 'left'>(false)
  useEffect(() => {
    if (wasEditing.current && !editing) change.current?.focus()
    wasEditing.current = editing
  }, [editing])
  const { run, error } = useAct()
  // Make main said, not done in silence (audit, 5 November 2026, finding 94).
  const [mainSaid, setMainSaid] = useState('')
  const phone = person.phone?.trim()
  const email = person.email?.trim()
  const kind = person.kind === 'staff' ? (person.role ? ROLE_LABELS[person.role] : 'Staff') : 'Freelancer'
  const gradesHere = showsGrades(person, access.can('crew'))
  return (
    <section className="card who-card" aria-label="Details">
      <PersonPhoto person={person} />

      {/* Not sent to staff crew or freelancers (ADR 0062): said, so it isn't taken for none. */}
      {person.detailsHidden && (
        <p className="hint">
          {person.phone ? 'Email, notes, company, address and emergency contact' : 'Phone, email, notes, company, address and emergency contact'}: {HIDDEN_FOR_YOUR_ROLE.toLowerCase()}. The office has them.
        </p>
      )}
      {editing ? (
        <PersonForm
          initial={person}
          submitLabel="Save"
          focusFirst={editing === true}
          onSubmit={(fields, seen) => client.mutate('person.upsert', { id: person.id, ...fields }, seen)}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          <dl className="facts">
            {email && (
              <div>
                <dt>Email</dt>
                <dd>{email}</dd>
              </div>
            )}
            {/* The addresses they had as someone combined with them (ADR 0055): a bring-in and their sign-in find them by these too.
                Any can be made the main one (ADR 0064); the one it replaces joins these, so it's undone the same way. */}
            {(person.otherEmails ?? []).length > 0 && (
              <div>
                <dt>Also found by</dt>
                <dd>
                  {mayMakeMain ? (
                    <ul className="also-emails">
                      {person.otherEmails!.map((e) => (
                        <li key={e}>
                          {e}{' '}
                          <button
                            type="button"
                            className="link quiet"
                            aria-label={`Make ${e} ${person.name}'s main email`}
                            onClick={() =>
                              void run(() => client.mutate('person.mainEmail', { id: person.id, email: e })).then((ok) => ok && setMainSaid(`${e} is ${person.name}'s main email now.`))
                            }
                          >
                            Make main
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    person.otherEmails!.join(', ')
                  )}
                  {mainSaid && (
                    <p className="added" role="status">
                      {mainSaid}
                    </p>
                  )}
                </dd>
              </div>
            )}
            {(person.dayRateCents !== null || person.rateHidden) && (
              <div>
                <dt>Own day rate</dt>
                {/* Not sent to a role that doesn't see crew rates (ADR 0046): said, so it isn't taken for none. */}
                <dd>{person.rateHidden ? 'Hidden for your role' : euro(person.dayRateCents)}</dd>
              </div>
            )}
            {/* Graded in the card of their own (ADR 0234) by whoever grades; listed here for everyone else. */}
            {person.skills.length > 0 && !gradesHere && (
              <div>
                <dt>Skills</dt>
                <dd>{person.skills.join(', ')}</dd>
              </div>
            )}
            {person.company && (
              <div>
                <dt>Business</dt>
                <dd>{companyLine(person)}</dd>
              </div>
            )}
            {person.company?.vatNumber && (
              <div>
                <dt>VAT number</dt>
                <dd>{person.company.vatNumber}</dd>
              </div>
            )}
            {person.company?.croNumber && (
              <div>
                <dt>CRO number</dt>
                <dd>{person.company.croNumber}</dd>
              </div>
            )}
            {/* From the crew form (ADR 0228). */}
            {person.homeAddress && (
              <div>
                <dt>Home address</dt>
                <dd className="lines">{person.homeAddress}</dd>
              </div>
            )}
            {person.emergencyContact && (
              <div>
                <dt>Emergency contact</dt>
                <dd>
                  {[person.emergencyContact.name, person.emergencyContact.phone ? phoneShown(person.emergencyContact.phone) : null].filter(Boolean).join(', ')}
                  {person.emergencyContact.phone && (
                    <>
                      {' '}
                      <a href={`tel:${person.emergencyContact.phone}`}>Call</a>
                    </>
                  )}
                </dd>
              </div>
            )}
            {person.dietary && (
              <div>
                <dt>Dietary needs</dt>
                <dd>{person.dietary}</dd>
              </div>
            )}
            {/* Offers on WhatsApp (ADR 0125), once the office sends them: theirs to choose on their own page. The office turns them off
                when someone asks; only they turn them back on. */}
            {view.office.whatsapp !== 'off' && phone && !person.archived && (
              <div>
                <dt>Offers on WhatsApp</dt>
                <dd>
                  {person.whatsappOff ? (
                    'Turned off. Only they can turn them back on, on their own page.'
                  ) : (
                    <>
                      On, to {phoneShown(phone)}
                      {view.office.whatsapp === 'test' ? ' if it’s one of the test numbers' : ''}.{' '}
                      {mayEdit && (
                        <button type="button" className="link" onClick={() => void run(() => client.mutate('person.whatsapp', { id: person.id, on: false }))}>
                          Turn off, as they asked
                        </button>
                      )}
                    </>
                  )}
                </dd>
              </div>
            )}
            {person.kind === 'staff' && person.approvesLeave && (
              <div>
                <dt>Time off</dt>
                <dd>
                  Approves time off ·{' '}
                  <a className="link" href="#crew/leave">
                    Leave
                  </a>
                </dd>
              </div>
            )}
          </dl>
          {person.notes && <p className="notes">{person.notes}</p>}
          {role && (
            <RolePick
              person={person}
              role={role}
              mayChange={access.can('company')}
              mine={access.personId === person.id}
              otherDirectors={view.crew.people.filter((p) => p.id !== person.id && !p.archived && roleOfPerson(p) === 'director').length}
              onChange={(next) => run(() => client.mutate('person.role', { id: person.id, role: next }))}
            />
          )}
          {mayEdit && (
            <button type="button" ref={change} onClick={() => setEditing(true)}>
              Change details
            </button>
          )}
          {mayEdit && (
            <Fold label="Combine with…" className="combine-open">
              <CombineWith view={view} person={person} />
            </Fold>
          )}
        </>
      )}
      <Refusal error={error} />
    </section>
  )
}

/**
 * What's ahead for them: bookings, offers still waiting on an answer, and days off, with marking more days off and archiving.
 * On their own page, their bookings by the name Home › Me and their link give them, and an offer opens their link, where
 * it's answered (UX sweep, 6 November 2026, move 6).
 */
function ComingUp({ person, view, own, onArchived }: { person: PersonView; view: View; own: boolean; onArchived: (p: { id: string; name: string }) => void }) {
  const crew = view.crew
  const today = useToday()
  const access = useAccess()
  const mayEdit = access.can('crew') && !person.archived
  // Staff answer their own offers on the job's page in the app (ADR 0111); a freelancer's own open their link.
  const answers = access.can('answer')
  const heading = own ? 'Your bookings' : 'Coming up'
  // A place on a job the client hasn't said yes to yet is a day to hold, not a booking (ADR 0150).
  const holdTheDay = useHoldTheDay()
  const { run, error, refuse } = useAct()
  const [away, setAway] = useState({ start: today, end: today, note: '' })
  // The job holding them back, as a way to it beside the refusal (audit, 5 November 2026, finding 94).
  const [heldOn, setHeldOn] = useState<{ href: string; name: string }>()
  const ahead = crew.calls.flatMap((c) =>
    c.status === 'open' && c.end >= today ? c.offers.filter((o) => o.personId === person.id).map((o) => ({ c, o })) : [],
  )
  const booked = ahead.filter(({ o }) => o.status === 'accepted' || o.status === 'confirmed')
  // Offers still waiting on them: like a booking, settled before they can be archived. The server checks the same.
  const waiting = ahead.filter(({ o }) => o.status === 'offered' || o.status === 'countered')
  const off = crew.unavailability.filter((u) => u.personId === person.id && u.end >= today)
  // In the order their link and Home › Me list them, with theirs on a job that was stopped in its place (UX sweep, 6 November 2026, move 6).
  const lines = soonestFirst<{ c: CallView; o: OfferView; job?: ProjectStatus }>([...booked, ...waiting, ...stoppedBookings(view, person.id, today)], today, asBooking)
  const drives = drivesOf(view.vehicles, person.id, today)
  // The rest guard over what they're booked for (ADR 0250): a long run or a short night, said before anyone opens an Offer form.
  const rest = restOutlook(bookedDaysByPerson(crew).get(person.id), shiftsByPerson(crew).get(person.id), today)
  const archive = () => {
    // The same test as the server's: held days from today on, or any offer still waiting.
    const hold = booked.find(({ o }) => o.days.some((d) => d >= today)) ?? waiting[0]
    setHeldOn(undefined)
    if (hold) {
      const job = hold.c.phase ? `${hold.c.project} (${hold.c.phase})` : hold.c.project
      if (hold.c.projectId) setHeldOn({ href: `#jobs/${encodeURIComponent(hold.c.projectId)}/crew`, name: hold.c.project })
      return refuse(
        hold.o.status === 'confirmed'
          ? `${person.name} is booked on ${job}; withdraw their booking on the job's crew first.`
          : hold.o.status === 'accepted'
            ? `${person.name} has accepted ${job}; release them first.`
            : `${person.name} has an open offer for ${job}; withdraw it first.`,
      )
    }
    void run(() => client.mutate('person.archive', { id: person.id, archived: true })).then((ok) => {
      if (!ok) return
      onArchived({ id: person.id, name: person.name })
      location.hash = '#crew/people'
    })
  }
  return (
    <section className="card" aria-label={heading}>
      <Heading icon="calendar">{heading}</Heading>
      {lines.length === 0 && off.length === 0 && drives.length === 0 && <Empty>Nothing booked or offered, and no days off.</Empty>}
      {lines.length > 0 && (
        <ul className="job-list">
          {lines.map(({ c, o, job }) => (
            <li key={o.id}>
              <BookingRow c={c} o={o} today={today} {...(c.projectId ? { href: `#jobs/${c.projectId}/crew` } : {})} {...(own ? { link: linkFor(person) } : {})} {...(own && answers && c.projectId ? { answerAt: `#jobs/${c.projectId}/answer` } : {})} {...(job ? { job } : {})} hold={holdTheDay(c.projectId)} />
            </li>
          ))}
        </ul>
      )}
      {rest.map((line) => (
        <p key={line} className="warn-line rest-line">
          {line}
        </p>
      ))}
      {/* What they're down to drive, on a call on the job or not (user flows of 24 November 2026, gap 5). */}
      <DriveRows drives={drives} today={today} />
      {off.map((u) => (
        <p key={u.id}>
          Off {daysLabel(eachDay(u.start, u.end))}
          {u.note && ` (${u.note})`}
          {/* Their link is "your page" when it's said to them, as the tab and its button say it. */}
          {u.source === 'self' && (own ? ' · said on your page' : ' · said on their link')}
          {/* Approved leave is cancelled on the Leave screen, so the two never disagree (ADR 0024). */}
          {u.source === 'leave' || !mayEdit ? (
            u.source === 'leave' && (
              <>
                {' · '}
                <a className="link" href="#crew/leave">
                  approved leave
                </a>
              </>
            )
          ) : (
            <>
              {' '}
              <button type="button" className="link quiet" onClick={() => void run(() => client.mutate('unavailability.remove', { id: u.id }))}>
                Remove
              </button>
            </>
          )}
        </p>
      ))}
      {mayEdit && (
        <Fold label="Mark days off">
          <form
            className="away-form"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() =>
                client.mutate('unavailability.add', {
                  id: newId(),
                  personId: person.id,
                  start: away.start,
                  end: away.end < away.start ? away.start : away.end,
                  note: away.note,
                }),
              )
            }}
          >
            {/* Each field's name is over it, not only inside it, so it stays once something is typed (audit finding 22). */}
            <label className="field">
              Off from <input type="date" value={away.start} onChange={(e) => setAway({ ...away, start: e.target.value })} />
            </label>
            <label className="field">
              Off until <input type="date" value={away.end} min={away.start} onChange={(e) => setAway({ ...away, end: e.target.value })} />
            </label>
            <label className="field wide">
              Note <input placeholder="e.g. on tour" value={away.note} onChange={(e) => setAway({ ...away, note: e.target.value })} />
            </label>
            <button type="submit">Mark days off</button>
          </form>
        </Fold>
      )}
      <Refusal error={error} />
      {error && heldOn && (
        <p>
          <a href={heldOn.href}>Open {heldOn.name}'s crew</a>
        </p>
      )}
      {mayEdit &&
        (mayArchive(access.role, person) ? (
          // Reversible, so done at once: the list it goes back to says who was archived, with the way back (rule 10).
          <button type="button" className="link" onClick={archive}>
            Archive
          </button>
        ) : (
          // Said in its place, not left out, so a head who looks for it knows who to ask (ADR 0356).
          <p className="hint">{archiveRefusal(person.name, person.role!)}</p>
        ))}
    </section>
  )
}

/**
 * What their own page is for, said to them. A member of staff's marks no days off, their time off being leave, asked for in
 * the app (UX sweep, 6 November 2026, move 6).
 */
const yourPage = (person: PersonView) =>
  `${person.kind === 'staff' ? 'Where you answer offers and send documents.' : 'Where you answer offers, mark days off and send documents.'} Your bookings go to your own calendar from there too.`

/**
 * Their private link and calendar feed (ADR 0002, ADR 0012): open it as they see it, copy it to send, or replace it. On
 * their own page, said to them, as the tab over it is (UX sweep, 6 November 2026, move 6).
 */
function TheirLink({ person, own }: { person: PersonView; own: boolean }) {
  const mayEdit = useAccess().can('crew')
  // Which address was just copied, said on its button (rule 10).
  const [copied, setCopied] = useState<'link' | 'feed' | undefined>()
  const copy = (what: 'link' | 'feed', text: string) => void navigator.clipboard?.writeText(text).then(() => setCopied(what))
  const [relinking, setRelinking] = useState(false)
  const { run, error } = useAct()
  const link = linkFor(person)
  const feed = useFeedAddress(person.linkToken)
  // Their own page, for someone who doesn't send links: open it and take the calendar address, as the reading sends them both.
  if (!mayEdit && !own) return null
  if (!mayEdit)
    return (
      <section className="card" aria-label="Your page">
        <Heading icon="link">Your page</Heading>
        <p className="hint">{yourPage(person)}</p>
        <div className="actions">
          {link && (
            <a className="button" href={link} target="_blank" rel="noreferrer">
              Open your page
            </a>
          )}
          {feed && (
            <button type="button" onClick={() => copy('feed', feed)}>
              {copied === 'feed' ? 'Copied' : 'Copy calendar address'}
            </button>
          )}
        </div>
        {!link && <p className="hint">Your page isn't made yet. The office can make it.</p>}
      </section>
    )
  const heading = own ? 'Your page' : 'Their link'
  return (
    <section className="card" aria-label={heading}>
      <Heading icon="link">{heading}</Heading>
      <p className="hint">
        {own ? (
          yourPage(person)
        ) : (
          <>
            {person.kind === 'staff'
              ? // Staff sign in with Google only (ADR 0052): their page asks for it, so the link alone opens nothing.
                'Where they answer calls and send documents. It asks for their Google sign-in first, so it only opens for them, the office or a director.'
              : 'Where they answer offers, mark days off and send documents, with no app or login.'}{' '}
            Their bookings go to their own calendar from there too.
          </>
        )}
      </p>
      {/* Not sent to this role (ADR 0046): said plainly, so it isn't taken for a link not made yet. */}
      {person.linkHidden && <p className="hint">Your role doesn't see {person.name}'s link. The office or a director can open it or send it.</p>}
      <div className="actions">
        {link && (
          <>
            <a className="button" href={link} target="_blank" rel="noreferrer">
              {own ? 'Open your page' : 'Open their page'}
            </a>
            <button type="button" onClick={() => copy('link', link)}>
              {copied === 'link' ? 'Copied' : 'Copy link'}
            </button>
          </>
        )}
        {feed && (
          <button type="button" onClick={() => copy('feed', feed)}>
            {copied === 'feed' ? 'Copied' : 'Copy calendar address'}
          </button>
        )}
        {/* A new link for someone whose link this role isn't sent would stop theirs working with nothing to send them (ADR 0046). */}
        {!relinking && !person.linkHidden && (
          <button type="button" className="link" onClick={() => setRelinking(true)}>
            New link
          </button>
        )}
      </div>
      {relinking && (
        <Confirm
          question={`Make a new link for ${person.name}? The old one stops working, so anything sent with it no longer opens.`}
          yes="Make a new link"
          loss
          no="Keep the old one"
          onYes={() => {
            setRelinking(false)
            void run(() => client.mutate('person.newLink', { id: person.id }))
          }}
          onNo={() => setRelinking(false)}
        >
          {person.kind === 'freelancer' && "Wherever they've signed in with a code, they're signed out too."}
        </Confirm>
      )}
      <Refusal error={error} />
    </section>
  )
}

/**
 * A member of staff's role (ADR 0034): what they can change once signed in.
 * A director picks it here, with what the role covers said under it; anyone
 * else sees it as a line. The server keeps at least one director.
 */
function RolePick({
  person,
  role,
  mayChange,
  mine,
  otherDirectors,
  onChange,
}: {
  person: PersonView
  role: Role
  mayChange: boolean
  /** The person signed in: taking Director off yourself is asked first, as you can't give it back. */
  mine: boolean
  otherDirectors: number
  onChange: (role: Role) => Promise<boolean>
}) {
  const hint = useId()
  // A pick that gives everything, or takes it from yourself, is a pick and a press (audit, 5 November 2026, finding 39); the last
  // director is kept on the device as the server keeps it, said here rather than snapping back (finding 11); and every change
  // says it was made.
  const [asking, setAsking] = useState<Role>()
  const [said, setSaid] = useState<{ ok: boolean; text: string }>()
  if (!mayChange) return <p className="muted">Role: {ROLE_LABELS[role]}</p>
  const make = (next: Role) => {
    setAsking(undefined)
    void onChange(next).then((ok) => ok && setSaid({ ok: true, text: `${person.name} is ${ROLE_LABELS[next]} now.` }))
  }
  const pick = (next: Role) => {
    setSaid(undefined)
    if (next === role) return
    if (role === 'director' && otherDirectors === 0)
      return setSaid({ ok: false, text: `${person.name} is the only director, and there has to be one. Make someone else a director first.` })
    if (next === 'director' || (mine && role === 'director')) return setAsking(next)
    make(next)
  }
  const first = person.name.split(/\s+/)[0] || person.name
  return (
    <div className="role-pick">
      <label className="level-pick">
        Role
        <select value={asking ?? role} onChange={(e) => pick(e.target.value as Role)} aria-label={`Role for ${person.name}`} aria-describedby={hint}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      <p className="hint" id={hint}>
        {ROLE_LINES[asking ?? role]}
      </p>
      {asking && (
        <Confirm
          question={
            asking === 'director'
              ? `Make ${person.name} a director? ${first} can then change roles, erase people and start fresh.`
              : `Make yourself ${ROLE_LABELS[asking]}? You'll no longer be a director, and only another director can give it back.`
          }
          yes={asking === 'director' ? `Make ${first} a director` : `Make me ${ROLE_LABELS[asking]}`}
          loss={asking !== 'director'}
          no={`Keep ${ROLE_LABELS[role]}`}
          onYes={() => make(asking)}
          onNo={() => setAsking(undefined)}
        />
      )}
      <div aria-live="polite">{said && <p className={said.ok ? 'added' : 'alert'}>{said.text}</p>}</div>
    </div>
  )
}

/**
 * The certificates someone holds, with any note such as an IPAF card's
 * categories, any running out in the next 30 days in the warn tone (ADR
 * 0028), and any run out in the bad tone (ADR 0025). Nothing for ones not
 * held or not known.
 */
function CertificateLines({ person }: { person: PersonView }) {
  const today = useToday()
  const states = CERTIFICATE_KINDS.map((kind) => ({ kind, c: person.certificates[kind], state: certificateState(person.certificates[kind], today) }))
  const held = states.filter((x) => x.state === 'held')
  const expired = states.filter((x) => x.state === 'expired')
  const soon = held.filter((x) => x.c?.expires && daysBetween(today, x.c.expires) <= CERTIFICATE_SOON_DAYS)
  if (!held.length && !expired.length) return <p className="hint">No certificates held that the office knows of.</p>
  return (
    <>
      {held.length > 0 && (
        <p className="muted">
          Holds{' '}
          {held
            .map(
              (x) =>
                `${certificateName(x.kind)}${x.c?.note.trim() ? ` ${x.c.note.trim()}` : ''}${x.c?.expires ? ` (to ${dateLabel(x.c.expires)})` : ''}`,
            )
            .join(', ')}
        </p>
      )}
      {soon.map((x) => (
        <p key={x.kind} className="warn-line">
          {CERTIFICATE_LABELS[x.kind]} runs out on {dateLabel(x.c!.expires!)}.
        </p>
      ))}
      {expired.map((x) => (
        <p key={x.kind} className="alert">
          {CERTIFICATE_LABELS[x.kind]} ran out on {dateLabel(x.c!.expires!)}.
        </p>
      ))}
    </>
  )
}

/** The jobs someone was booked on, newest first (ADR 0025), each opening its job: the first ten, and the rest a tap away. */
function Worked({ person }: { person: PersonView }) {
  const { worked } = person
  return (
    <section className="card" aria-label={`${TIME_GROUPS.past}: ${person.name}`}>
      <Heading icon="history">{TIME_GROUPS.past}{worked.length > 0 && ` (${worked.length === 1 ? '1 job' : `${worked.length} jobs`})`}</Heading>
      {worked.length === 0 && <Empty>No jobs worked yet. Each booking shows here from its first day.</Empty>}
      <ShowAll items={worked} limit={10} what="jobs">
        {(rows) => (
          <ul className="job-list">
            {rows.map((w) => {
              const inner = (
                <div>
                  <b>{w.name}</b>
                  <p>{[w.phase, daysLabel(eachDay(w.start, w.end))].filter(Boolean).join(' · ')}</p>
                </div>
              )
              return (
                <li key={w.callId}>
                  {w.projectId ? (
                    <a className="job-row" href={`#jobs/${w.projectId}/crew`}>
                      {inner}
                    </a>
                  ) : (
                    <div className="job-row">{inner}</div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </ShowAll>
    </section>
  )
}

