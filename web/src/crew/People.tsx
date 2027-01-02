import { UnitBox } from '../UnitBox.tsx'
import { PhoneField, phoneProblem } from '../PhoneField.tsx'
import {
  APPLICANT_LEVEL,
  CERTIFICATE_KINDS,
  CERTIFICATE_LABELS,
  CREW_DEPARTMENTS,
  DEFAULT_LEVEL,
  euro,
  euroText,
  gradeOf,
  GRADE_LABELS,
  vettingLine,
  newId,
  parseEuro,
  tidyDepartment,
  type CertificateKind,
  type Certificates,
  type CommandInput,
  type CrewView,
  type PersonView,
  type View,
  fullName,
  nameParts,
  departmentNotYours,
  emailInUseRefusal,
  emailNotYours,
  emailTakenBy,
  holdsARole,
  staffAddressRefusal,
  signInAbility,
  ROLE_LABELS,
  sameEmail,
  whoSignsInRefusal,
  nameKey,
  isVatRegistered,
  tradesAs,
  TRADES_AS,
  TRADES_AS_LABELS,
  type Company,
  type TradesAs,
  phoneShown,
} from '@sh/shared'
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { LeftTyped } from '../LeftTyped.tsx'
import { Pending } from '../StatusPill.tsx'
import { useAccess, useSeesRates } from '../role.ts'
import { client } from '../sync.ts'
import { useToday, useView } from '../view.ts'
import { personHref } from './PersonScreen.tsx'
import { Avatar, photoOf } from '../Picture.tsx'
import { SkillsField, withTyped } from './SkillsField.tsx'

/**
 * Crew › People's parts: finding someone, their line in the list, and the
 * form for adding or changing a person. The screen that lists them is
 * CrewScreen.tsx.
 */

/** A department as compared: free text, so "audio" and "Audio" are one. */
export const dept = (p: Pick<PersonView, 'department'>) => (p.department ?? '').toLowerCase()

/**
 * Lower case with the fadas off, so "padraig" finds Pádraig and "sean" finds Seán: names are often typed without them.
 * Apostrophes, straight or a phone's curly one, and hyphens go too, so "oconnor" and "o’connor" find O'Connor (audit,
 * 5 November 2026, finding 41).
 */
export const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘`´-]/g, '')

/** The words typed into a search for someone. */
export const wordsOf = (typed: string) => plain(typed).split(/\s+/).filter(Boolean)

/**
 * Whether every word typed is in someone's name, the name they go by, their
 * department or a skill (audit finding 16), their email or phone: the picker's search and the
 * people list's find people the same way.
 */
export function found(p: PersonView, words: readonly string[]): boolean {
  // Their phone by its digits, as typed with or without the country code, and their addresses: "who's this number that rang?".
  const digits = (p.phone ?? '').replace(/\D/g, '')
  const phones = digits ? [digits, digits.startsWith('353') ? `0${digits.slice(3)}` : ''] : []
  const text = plain([p.name, p.knownAs, p.department, ...p.skills, p.email, ...(p.otherEmails ?? []), ...phones].filter(Boolean).join(' '))
  return words.every((w) => text.includes(w))
}

/**
 * One person in the People list: their name and a line of who they are
 * and what's ahead, opening their page (#crew/person/<id>), where
 * everything else about them is.
 */
export function PersonRow({ person, crew }: { person: PersonView; crew: CrewView }) {
  const today = useToday()
  const held = crew.calls.flatMap((c) =>
    c.status === 'open' && c.end >= today ? c.offers.filter((o) => o.personId === person.id && (o.status === 'accepted' || o.status === 'confirmed')) : []
  )
  // Booked means confirmed; someone who has said yes is still to confirm.
  const confirmed = held.filter((o) => o.status === 'confirmed').length
  const toConfirm = held.length - confirmed
  const off = crew.unavailability.some((u) => u.personId === person.id && u.end >= today)
  return (
    <div className="row person">
      <a className="who pictured" href={personHref(person.id)}>
        <Avatar name={person.name} src={photoOf(person)} />
        <span>
          <b>{person.name}</b>
          <small>
            {[
              // A role set says more than "Staff"; none set is staff crew, which is what "Staff" says (ADR 0034).
              // Freelancer said too, so a department after it isn't read as a skill (audit, 5 November 2026, finding 94).
              person.kind === 'staff' ? (person.role ? ROLE_LABELS[person.role] : 'Staff') : 'Freelancer',
              person.department,
              // The office's, and not sent to staff crew or freelancers (audit, 5 November 2026, finding 44).
              person.levelHidden ? null : vettingLine(person.level),
              person.kind === 'staff' && person.approvesLeave ? 'approves time off' : null,
              // Each skill with its grade (ADR 0234), for those the grades are sent to.
              person.skills.map((s) => { const g = person.levelHidden ? null : gradeOf(person, s); return g ? `${s} (${GRADE_LABELS[g]})` : s }).join(', '),
              // A rate this device isn't sent (ADR 0046) isn't said in the list; their page says it's hidden.
              person.dayRateCents !== null && !person.rateHidden ? `own rate ${euro(person.dayRateCents)}/day` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            {confirmed > 0 && ` · ${confirmed} booking${confirmed === 1 ? '' : 's'}`}
            {toConfirm > 0 && ` · ${toConfirm} to confirm`}
            {off && ' · has days off'}
          </small>
        </span>
      </a>
      <Pending pending={person.pending} />
    </div>
  )
}

/** Adding someone; `onAdded` hears who once the device has them, so the list can keep them in view. */
export function NewPerson({ onAdded }: { onAdded: (p: { id: string; name: string }) => void }) {
  return (
    <PersonForm
      submitLabel="Add person"
      onSubmit={async (fields) => {
        const id = newId()
        await client.mutate('person.upsert', { id, ...fields })
        onAdded({ id, name: fields.name })
      }}
    />
  )
}

type PersonFields = Omit<CommandInput<'person.upsert'>, 'id'>

/**
 * A person's details: the Add form, and the same form again to correct
 * them (audit finding 7). A refused change says why under the fields and
 * keeps what was typed.
 */
/** A certificate as the form holds it: yes, no or not known, an expiry day or none, and a note, such as an IPAF card's categories (ADR 0028). */
type CertField = { held: '' | 'yes' | 'no'; expires: string; note: string }

type CertFields = Record<CertificateKind, CertField>

const blankCerts = (): CertFields => Object.fromEntries(CERTIFICATE_KINDS.map((kind) => [kind, { held: '', expires: '', note: '' }])) as CertFields

function certFieldsOf(c: Certificates): CertFields {
  const out = blankCerts()
  for (const kind of CERTIFICATE_KINDS) {
    const x = c[kind]
    if (x) out[kind] = { held: x.held === null ? '' : x.held ? 'yes' : 'no', expires: x.expires ?? '', note: x.note }
  }
  return out
}

/** Every kind goes back, one not known as not known: the server keeps a newer kind that's left out, for a version of the app that doesn't know it (ADR 0028). */
function certificatesOf(fields: CertFields): Certificates {
  const out: Certificates = {}
  for (const kind of CERTIFICATE_KINDS) {
    const f = fields[kind]
    out[kind] = { held: f.held === '' ? null : f.held === 'yes', expires: f.expires || null, note: f.note.trim() }
  }
  return out
}

/** The person form's boxes that go by another name in what's saved, or are part of one thing there. */
const PERSON_WORDS = {
  as: {
    rate: 'dayRateCents',
    certs: 'certificates',
    tradesAs: 'way they work for us',
    vatRegistered: 'VAT registration',
    companyName: 'company name',
    vatNumber: 'VAT number',
    croNumber: 'CRO number',
    emergencyName: 'emergencyContact',
    emergencyPhone: "emergency contact's phone",
  },
  says: { kind: (k: string) => k, level: () => undefined },
}

/** The name a person's form keeps its unsaved typing under (typed.ts): theirs, or the one for somebody new. */
export const personForm = (id?: string) => `person:${id ?? 'new'}`

export function PersonForm({
  initial,
  submitLabel,
  onSubmit,
  onDone,
  focusFirst = false,
}: {
  initial?: PersonView
  submitLabel: string
  /** `seen` goes with a change to someone already here, to send with it (boxes.ts). */
  onSubmit: (fields: PersonFields, seen: number) => Promise<unknown>
  onDone?: () => void
  /** Opened by a press that goes as it opens (Change details): the focus goes to the first field rather than nowhere (audit, 5 November 2026, finding 87). */
  focusFirst?: boolean
}) {
  const access = useAccess()
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (focusFirst) form.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')?.focus()
  }, [focusFirst])
  // Who approves time off is a permission, so it's a director's to give once roles are on (ADR 0034); the form keeps it as it was.
  const mayApprove = access.can('company')
  // The email and type of someone who holds a role are how they sign in as it, so only the office and directors change them (audit finding 12).
  const whoFixed = initial && initial.role && holdsARole(initial) && !access.can(signInAbility(initial.role)) ? initial.role : null
  // Every staff address signs in to the app, a Gmail too (ADR 0226), so a staff person's email and type are the office's and
  // directors' as well: fixed here for anyone else, as the server would refuse them.
  const staffFixed = !whoFixed && initial?.kind === 'staff' && !access.can('settings')
  // A freelancer's email gets them in to their own page, and a department decides whose head is sent their link, so for someone
  // whose link this device isn't sent both stay as they are (ADR 0356): shown and fixed, as the server would refuse them.
  const outside = !!initial?.linkHidden
  const emailFixed = outside && initial!.kind === 'freelancer'
  const people = useView().crew.people
  // A rate this device isn't sent (ADR 0046) isn't in the form, and the server keeps the one it has.
  const seesRates = useSeesRates() && !initial?.rateHidden
  const blank = {
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    skills: [] as string[],
    skillsTyped: '',
    rate: '',
    kind: 'freelancer' as 'freelancer' | 'staff',
    notes: '',
    approvesLeave: false,
    department: '',
    knownAs: '',
    level: String(DEFAULT_LEVEL),
    certs: blankCerts(),
    tradesAs: '' as TradesAs | '',
    vatRegistered: '' as '' | 'yes' | 'no',
    companyName: '',
    vatNumber: '',
    croNumber: '',
    homeAddress: '',
    emergencyName: '',
    emergencyPhone: '',
    dietary: '',
  }
  const from = (p: PersonView) => ({
    // Someone from before the two were asked for comes split from their whole name, to correct if it's wrong.
    ...nameParts(p),
    phone: p.phone ?? '',
    email: p.email ?? '',
    skills: p.skills,
    skillsTyped: '',
    rate: p.dayRateCents === null ? '' : euroText(p.dayRateCents),
    kind: p.kind,
    notes: p.notes,
    approvesLeave: p.approvesLeave,
    department: p.department ?? '',
    knownAs: p.knownAs ?? '',
    level: String(p.level),
    certs: certFieldsOf(p.certificates),
    tradesAs: (tradesAs(p) ?? '') as TradesAs | '',
    vatRegistered: (p.company?.vatRegistered === false ? 'no' : isVatRegistered(p) ? 'yes' : '') as '' | 'yes' | 'no',
    companyName: p.company?.name ?? '',
    vatNumber: p.company?.vatNumber ?? '',
    croNumber: p.company?.croNumber ?? '',
    homeAddress: p.homeAddress ?? '',
    emergencyName: p.emergencyContact?.name ?? '',
    emergencyPhone: p.emergencyContact?.phone ?? '',
    dietary: p.dietary ?? '',
  })
  // What's typed is kept on the device until it's saved or cancelled (ADR 0380).
  const { f, setF, overtaken, seen, back, reset } = useBoxes('person.upsert', initial ? from(initial) : blank, PERSON_WORDS, personForm(initial?.id))
  // The profile (ADR 0025) folds away on a phone, open when any of it is set; once open or shut by hand it stays so.
  // Where they live, who to ring and what they can't eat (ADR 0228): read as their email is, so a device not sent them
  // neither shows nor sends them, and the server keeps what it has.
  const readsDetails = !initial?.detailsHidden
  const [aboutOpen] = useState(() => !!initial && !!(initial.homeAddress || initial.emergencyContact || initial.dietary))
  const [moreOpen] = useState(() => !!initial && (!!initial.department || !!initial.knownAs || initial.level === APPLICANT_LEVEL || Object.values(initial.certificates).some((c) => c && (c.held !== null || !!c.expires || !!c.note))))
  const listId = useId()
  const { run, error, refuse } = useAct()
  const [badEmail, setBadEmail] = useState(false)
  const set = (k: Exclude<keyof typeof blank, 'approvesLeave' | 'certs' | 'skills' | 'skillsTyped' | 'tradesAs' | 'vatRegistered'>) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  // Only freelancers trade through a company (ADR 0025); one a member of staff already has (from the crew list, say)
  // stays in view so it can be seen and cleared, never dropped without a word.
  const showCompany = f.kind === 'freelancer' || !!initial?.company
  // How they trade goes with their pay (ADR 0184): asked only of a device that sees their rate, and left as it is by one that doesn't.
  const readsTrade = seesRates && !initial?.companyHidden
  const setCert = (kind: CertificateKind, field: Partial<CertField>) => setF({ ...f, certs: { ...f.certs, [kind]: { ...f.certs[kind], ...field } } })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const names = { firstName: f.firstName.trim(), lastName: f.lastName.trim() }
    if (!names.firstName) return
    const rate = parseEuro(f.rate)
    if (rate.reason !== undefined) return refuse(rate.reason)
    // Sole trader: the VAT answer, and the number only when registered. Company: its name, CRO and VAT numbers (ADR 0184).
    const trade: Company | null =
      f.tradesAs === 'sole-trader'
        ? { as: 'sole-trader', name: '', vatNumber: (f.vatRegistered === 'yes' && f.vatNumber.trim()) || null, croNumber: null, vatRegistered: f.vatRegistered === '' ? null : f.vatRegistered === 'yes' }
        : f.tradesAs === 'company'
          ? { as: 'company', name: f.companyName.trim(), vatNumber: f.vatNumber.trim() || null, croNumber: f.croNumber.trim() || null, vatRegistered: null }
          : null
    const email = f.email.trim() || null
    // Each email is one person's, as the server checks it (audit finding 12).
    const other = sameEmail(email, initial?.email) ? undefined : emailTakenBy(people, initial?.id ?? '', email)
    if (other) return refuse(emailInUseRefusal(other.name))
    const phoneWrong = phoneProblem(f.phone)
    if (phoneWrong) return refuse(phoneWrong)
    const emergencyWrong = phoneProblem(f.emergencyPhone)
    if (emergencyWrong) return refuse(`The emergency contact's phone: ${emergencyWrong}`)
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    void run(() =>
      onSubmit({
        name: fullName(names),
        ...names,
        kind: f.kind,
        phone: f.phone.trim() || null,
        email,
        skills: withTyped(f.skills, f.skillsTyped, people),
        ...(seesRates ? { dayRateCents: rate.cents } : {}),
        notes: f.notes.trim(),
        // Only staff approve time off (ADR 0024).
        approvesLeave: f.kind === 'staff' && f.approvesLeave,
        department: tidyDepartment(f.department),
        knownAs: f.knownAs.trim() || null,
        level: Number(f.level),
        certificates: certificatesOf(f.certs),
        ...(readsTrade ? { company: showCompany ? trade : null } : {}),
        ...(readsDetails
          ? {
              homeAddress: f.homeAddress.trim() || null,
              emergencyContact: f.emergencyName.trim() || f.emergencyPhone.trim() ? { name: f.emergencyName.trim(), phone: f.emergencyPhone.trim() || null } : null,
              dietary: f.dietary.trim() || null,
            }
          : {}),
      }, seen)
    ).then((taken) => {
      if (!taken) return
      reset()
      if (initial) onDone?.()
    })
  }
  return (
    <form className="grid-form" ref={form} onSubmit={submit} aria-label={initial ? `Edit ${initial.name}` : 'Add person'}>
      <LeftTyped back={back} onStartAgain={reset} />
      <div className="pair">
        <label>
          First name <input value={f.firstName} onChange={set('firstName')} autoComplete="off" spellCheck={false} maxLength={100} required />
        </label>
        <label>
          Last name <span className="optional">(optional)</span> <input value={f.lastName} onChange={set('lastName')} autoComplete="off" spellCheck={false} maxLength={100} />
        </label>
      </div>
      {/* Said before a second one is made, not found later in Tidy up (audit, 5 November 2026, finding 94). */}
      {!initial && (() => {
        const typed = nameKey(fullName({ firstName: f.firstName.trim(), lastName: f.lastName.trim() }))
        const already = f.lastName.trim() ? people.filter((p) => !p.archived && nameKey(p.name) === typed) : []
        return already.length > 0 ? (
          <p className="hint wide" role="status">
            There's already {already.length === 1 ? 'a' : already.length} {already[0]!.name}:{' '}
            {already.map((p, i) => (
              <Fragment key={p.id}>
                {i > 0 && ', '}
                <a href={personHref(p.id)}>{p.email ?? (p.phone ? phoneShown(p.phone) : 'their page')}</a>
              </Fragment>
            ))}
            . Add another only if it's someone else.
          </p>
        ) : null
      })()}
      <PhoneField label="Mobile" value={f.phone} onChange={(phone) => setF((was) => ({ ...was, phone }))} />
      <label>
        Email{' '}
        <input
          type="email"
          value={f.email}
          onChange={(e) => {
            if (badEmail) {
              setBadEmail(false)
              refuse('')
            }
            set('email')(e)
          }}
          readOnly={!!whoFixed || staffFixed || emailFixed}
          aria-invalid={badEmail || undefined}
          // Said in a line that stays, with the form's other refusals, not in the browser's bubble that goes as soon as it's read
          // (audit, 20 October 2026, finding 60a).
          onInvalid={(e) => {
            e.preventDefault()
            setBadEmail(true)
            refuse("That email address doesn't look right: it needs an @ and the rest, as name@example.com.")
          }}
        />
      </label>
      {emailFixed && <p className="hint wide">{emailNotYours(initial!.name)}</p>}
      <SkillsField
        className="wide"
        value={f.skills}
        onChange={(skills) => setF((was) => ({ ...was, skills }))}
        text={f.skillsTyped}
        onText={(skillsTyped) => setF((was) => ({ ...was, skillsTyped }))}
      />
      {seesRates && (
        <label>
          Own day rate <UnitBox unit="€" before><input aria-label="Own day rate €" inputMode="decimal" value={f.rate} onChange={set('rate')} /></UnitBox>
          {/* A rate agreed with them (ADR 0167): what offers pay where it's above the call's, never below it. Office and directors only. */}
          <small className="hint">Only for a freelancer who has agreed a rate with us. Offers pay it where it's above the call's rate. The client is still charged the quote's price.</small>
        </label>
      )}
      <label>
        Type
        <select value={f.kind} onChange={set('kind')} disabled={!!whoFixed || staffFixed}>
          <option value="freelancer">Freelancer</option>
          <option value="staff">Staff</option>
        </select>
      </label>
      {whoFixed && <p className="hint wide">{whoSignsInRefusal(initial!.name, whoFixed)}</p>}
      {staffFixed && <p className="hint wide">{staffAddressRefusal(initial!.name)}</p>}
      {showCompany && readsTrade && (
        <>
          <fieldset className="wide trades-as">
            <legend>
              Works for us as <span className="optional">(optional)</span>
            </legend>
            {TRADES_AS.map((t) => (
              <label className="tick" key={t}>
                <input type="radio" name={`${listId}-trades`} value={t} checked={f.tradesAs === t} onChange={() => setF((was) => ({ ...was, tradesAs: t }))} /> {TRADES_AS_LABELS[t]}
              </label>
            ))}
          </fieldset>
          {f.tradesAs === 'sole-trader' && (
            <>
              <fieldset className="wide trades-as">
                <legend>VAT registered?</legend>
                {(['yes', 'no'] as const).map((v) => (
                  <label className="tick" key={v}>
                    <input type="radio" name={`${listId}-vat`} value={v} checked={f.vatRegistered === v} onChange={() => setF((was) => ({ ...was, vatRegistered: v }))} /> {v === 'yes' ? 'Yes' : 'No'}
                  </label>
                ))}
              </fieldset>
              {f.vatRegistered === 'yes' && (
                <label className="wide">
                  VAT number <input value={f.vatNumber} onChange={set('vatNumber')} placeholder="IE1234567T" maxLength={40} autoComplete="off" spellCheck={false} />
                </label>
              )}
            </>
          )}
          {f.tradesAs === 'company' && (
            <>
              <label className="wide">
                Company name <input value={f.companyName} onChange={set('companyName')} placeholder="As registered, e.g. Quinn Audio Ltd" maxLength={200} />
              </label>
              <label>
                CRO number <input value={f.croNumber} onChange={set('croNumber')} inputMode="numeric" maxLength={40} autoComplete="off" />
              </label>
              <label>
                VAT number <input value={f.vatNumber} onChange={set('vatNumber')} placeholder="If registered" maxLength={40} autoComplete="off" spellCheck={false} />
              </label>
            </>
          )}
        </>
      )}
      {f.kind === 'staff' && mayApprove && (
        <label className="wide tick">
          <input type="checkbox" checked={f.approvesLeave} onChange={(e) => setF({ ...f, approvesLeave: e.target.checked })} />
          <span>
            Can approve time off
            <small>Decides other staff's leave and days in lieu, and sets allowances, on the Leave screen.</small>
          </span>
        </label>
      )}
      <label className="wide">
        Notes <textarea rows={2} value={f.notes} onChange={set('notes')} placeholder="Notes for the office" />
      </label>
      <p className="hint wide">They can read these in their own data download.</p>
      {readsDetails && (
        <details className="wide more" open={aboutOpen}>
          <summary>Home, emergency contact, dietary needs</summary>
          <div className="more-grid">
            <label className="wide">
              Home address <textarea rows={3} value={f.homeAddress} onChange={set('homeAddress')} maxLength={400} autoComplete="off" />
            </label>
            <label>
              Emergency contact <input value={f.emergencyName} onChange={set('emergencyName')} placeholder="Their name" maxLength={100} autoComplete="off" />
            </label>
            <PhoneField label="Their phone" value={f.emergencyPhone} onChange={(emergencyPhone) => setF((was) => ({ ...was, emergencyPhone }))} />
            <label className="wide">
              Dietary needs or allergies <input value={f.dietary} onChange={set('dietary')} placeholder="Vegan, peanut allergy…" maxLength={200} />
            </label>
            <p className="hint wide">Only the office, directors and heads of department see these.</p>
          </div>
        </details>
      )}
      <details className="wide more" open={moreOpen}>
        <summary>More: department, certificates</summary>
        <div className="more-grid">
          <label>
            Department <input list={listId} value={f.department} onChange={set('department')} placeholder="Audio, LX…" maxLength={60} readOnly={outside} />
            <datalist id={listId}>
              {CREW_DEPARTMENTS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </label>
          <label>
            Known as <input value={f.knownAs} onChange={set('knownAs')} placeholder="The name they go by" maxLength={100} />
          </label>
          {outside && <p className="hint wide">{departmentNotYours(initial!.name)}</p>}
          {/* What is left of the level since grades on skills took its place (ADR 0234): vetted or not. Unticking keeps the level they had. */}
          <label className="wide tick">
            <input
              type="checkbox"
              checked={Number(f.level) === APPLICANT_LEVEL}
              onChange={(e) => setF({ ...f, level: String(e.target.checked ? APPLICANT_LEVEL : Math.max(initial?.level ?? DEFAULT_LEVEL, DEFAULT_LEVEL)) })}
            />
            <span>
              An applicant, not vetted yet
              <small>Out of the Offer to… picker unless asked for, until you untick this.</small>
            </span>
          </label>
          {CERTIFICATE_KINDS.map((kind) => (
            <div className="cert wide" key={kind}>
              <label>
                {CERTIFICATE_LABELS[kind]}
                <select value={f.certs[kind].held} onChange={(e) => setCert(kind, { held: e.target.value as CertField['held'] })}>
                  <option value="">Unknown</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label>
                Expires <input type="date" value={f.certs[kind].expires} onChange={(e) => setCert(kind, { expires: e.target.value })} aria-label={`${CERTIFICATE_LABELS[kind]} expires`} />
              </label>
              {/* Only for one held, or one with a note already: a phone's form stays short. */}
              {(f.certs[kind].held === 'yes' || !!f.certs[kind].note) && (
                <label className="cert-note">
                  Note
                  <input
                    value={f.certs[kind].note}
                    onChange={(e) => setCert(kind, { note: e.target.value })}
                    placeholder={kind === 'ipaf' ? 'Categories, e.g. 3a, 3b' : ''}
                    maxLength={200}
                    aria-label={`${CERTIFICATE_LABELS[kind]} note`}
                  />
                </label>
              )}
            </div>
          ))}
        </div>
      </details>
      <Refusal error={error} className="wide" />
      {/* Red either way, as the page's one next thing: a change being saved, or a new person once Add person has opened the form,
          as every list's add opens onto (UX sweep, 6 November 2026, move 1). */}
      {initial ? (
        // A change's Save with its Cancel beside it, each as wide as its words: loose in the form's two columns, Save ran
        // 560px across a desk with Cancel adrift in the other half (audit of 1 January 2027).
        <div className="actions wide">
          <button type="submit" className="primary">
            {submitLabel}
          </button>
          <button
            type="button"
            className="link quiet"
            onClick={() => {
              reset()
              onDone?.()
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button type="submit" className="primary wide">
          {submitLabel}
        </button>
      )}
    </form>
  )
}
