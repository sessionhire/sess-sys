import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { departmentForRole, euroText, GRADE_LABELS, GRADES_NEEDED, gradeNeededWords, money, needsLabel, parseEuro, roleKey, withSkill, type CertificateKind, type Grade, type InWords, type View } from '@sh/shared'
import { Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { Icon } from '../Icon.tsx'
import { Top } from '../jobs/common.tsx'
import { refuseField } from '../required.ts'
import { useAccess } from '../role.ts'
import { client } from '../sync.ts'
import { UnitBox } from '../UnitBox.tsx'
import { CREW, ROLES } from '../Up.tsx'
import { NeedsField } from './Certificates.tsx'
import { CrewViews } from './CrewViews.tsx'
import { DepartmentField } from './Department.tsx'
import { RoleField } from './RoleField.tsx'
import { skillHref } from './SkillGrades.tsx'
import { GradeNeededField } from './Suggested.tsx'

export const roleHref = (role: string) => `#crew/roles/${encodeURIComponent(role)}`

/** What's set for a role, in a line: "€380 to the client · €250 to crew · Senior or above · Lighting · needs Safe Pass". */
function setLine(view: View, role: string, cents: number | undefined): string {
  const d = view.money.roleDefaults(role)
  const own = Object.keys(d.byGrade).length
  return [
    cents !== undefined && `${money(cents)} to the client`,
    d.payCents !== undefined && `${money(d.payCents)} to crew`,
    own > 0 && `${own} ${own === 1 ? 'grade' : 'grades'} at ${own === 1 ? 'its' : 'their'} own rates`,
    gradeNeededWords(d.gradeNeeded ?? null),
    d.department,
    d.needsCertificates.length > 0 && `needs ${needsLabel(d.needsCertificates)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Crew › Roles (ADR 0235): every role the company quotes or asks crew for, with what each starts from. One job: choose a
 * role to set up. Each opens its own page, where its price, its crew's day rate, the grade it needs, its department and
 * its certificates are set once, so Add a role and a quote start from them instead of being typed every time.
 */
export function RolesScreen({ view, role }: { view: View; role?: string }) {
  const mayMoney = useAccess().can('money')
  if (!mayMoney)
    return (
      <div className="app crew jobs">
        <Top view={view} title="Crew" views={<CrewViews view={view} current="roles" />} heading="Roles" />
        <section className="card">
          <p className="empty">What each role is priced and paid at is set by the office.</p>
        </section>
      </div>
    )
  return role ? <OneRole view={view} typed={role} /> : <AllRoles view={view} />
}

function AllRoles({ view }: { view: View }) {
  const roles = view.money.roles
  const [add, setAdd] = useState('')
  const open = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!add.trim()) return void refuseField(e.currentTarget, '[name="role"]', 'Say which role it is first.')
    location.hash = roleHref(add.trim().replace(/\s+/g, ' '))
  }
  const unset = roles.filter((r) => !setLine(view, r.role, r.cents)).length
  return (
    <div className="app crew jobs roles-page">
      <Top view={view} title="Crew" views={<CrewViews view={view} current="roles" />} heading="Roles" />
      <p className="hint">Set a role up once: its price, its crew's day rate, the grade it needs, its department and its certificates. Add a role on a job and a quote start from them.</p>
      <section className="card" aria-label="Roles">
        {roles.length === 0 ? (
          <p className="empty">No roles yet. Add one below, or they come as crew are added to jobs.</p>
        ) : (
          <>
            <p className="hint" role="status">
              {unset === 0 ? 'Every role has something set.' : `${unset} of ${roles.length} ${roles.length === 1 ? 'role has' : 'roles have'} nothing set yet.`}
            </p>
            <ul className="skill-list role-list">
              {roles.map((r) => {
                const line = setLine(view, r.role, r.cents)
                return (
                  <li key={roleKey(r.role)}>
                    <a href={roleHref(r.role)}>
                      <b>{r.role}</b>
                      <span className="role-set" data-set={line ? 'yes' : 'no'}>
                        {line || 'Nothing set yet'}
                      </span>
                      <Icon name="next" className="chevron" />
                    </a>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
      <section className="card" aria-label="Add a role">
        <form className="grid-form" onSubmit={open} aria-label="Add a role">
          <RoleField value={add} onChange={setAdd} placeholder="e.g. Rigger" className="wide" />
          <button type="submit" className="wide">
            Set this role up
          </button>
        </form>
      </section>
    </div>
  )
}

/** The boxes of a role's form: its own, and a price and a day rate for each grade that can have its own. */
interface RoleText {
  price: string
  pay: string
  need: Grade | null
  department: string | null | undefined
  needs: CertificateKind[]
  [grade: `price${number}`]: string
  [grade: `pay${number}`]: string
}
const ROLE_WORDS: InWords<RoleText> = {
  as: {
    price: 'price to the client',
    pay: 'payCents',
    need: 'gradeNeeded',
    needs: 'needsCertificates',
    ...Object.fromEntries(GRADES_NEEDED.flatMap((g) => [[`price${g}`, `${GRADE_LABELS[g]} price`], [`pay${g}`, `${GRADE_LABELS[g]} day rate`]])),
  },
  says: { price: (p) => `€${p}` },
}

/**
 * One role's defaults (ADR 0235). One job: say what a call and a quote for this role start with. Saved together with one
 * press; each can still be changed on the job or the quote, and nothing already added or quoted changes.
 */
function OneRole({ view, typed }: { view: View; typed: string }) {
  const m = view.money
  // In the spelling the price list or a call has it, else as the address has it.
  const role = m.roles.find((r) => roleKey(r.role) === roleKey(typed))?.role ?? typed.trim().replace(/\s+/g, ' ')
  const d = m.roleDefaults(role)
  const price = m.rolePrice(role)
  const was: RoleText = {
    price: price === undefined ? '' : euroText(price),
    pay: d.payCents === undefined ? '' : euroText(d.payCents),
    need: (d.gradeNeeded ?? null) as Grade | null,
    department: d.department,
    needs: d.needsCertificates,
    // Each grade's own price and day rate (ADR 0236), a box each, empty where it takes the role's.
    ...Object.fromEntries(
      GRADES_NEEDED.flatMap((g) => [
        [`price${g}`, d.byGrade[g]?.dayCents === undefined ? '' : euroText(d.byGrade[g]!.dayCents!)],
        [`pay${g}`, d.byGrade[g]?.payCents === undefined ? '' : euroText(d.byGrade[g]!.payCents!)],
      ])
    ),
  }
  const { f, setF, overtaken, seen, sent } = useBoxes('role.defaults', was, ROLE_WORDS)
  const gradeChanged = (g: number, k: 'price' | 'pay') => (f[`${k}${g}`] ?? '').trim() !== was[`${k}${g}`]
  const gradesChanged = GRADES_NEEDED.some((g) => gradeChanged(g, 'price') || gradeChanged(g, 'pay'))
  const [saved, setSaved] = useState(false)
  const { run, error, refuse } = useAct()
  const suggested = departmentForRole(role, { calls: view.crew.calls, people: view.crew.people })
  const department = f.department === undefined ? null : f.department
  const changed = f.price.trim() !== was.price || f.pay.trim() !== was.pay || f.need !== was.need || department !== (was.department ?? null) || f.needs.join() !== was.needs.join() || gradesChanged
  useEffect(() => {
    if (!changed) return
    setSaved(false)
    // What was said about the last press no longer applies.
    refuse('')
  }, [changed])
  const does = withSkill(view.crew.people.filter((p) => !p.archived), role).length
  const booked = m.roles.find((r) => roleKey(r.role) === roleKey(role))?.booked
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    refuse('')
    const p = parseEuro(f.price)
    if (p.reason) return void refuseField(form, 'input[aria-label="Price a day to the client, €"]', p.reason)
    const pay = parseEuro(f.pay)
    if (pay.reason) return void refuseField(form, 'input[aria-label="Day rate to crew, €"]', pay.reason)
    const grades: { grade: number; dayCents?: number | null; payCents?: number | null }[] = []
    for (const g of GRADES_NEEDED) {
      const gp = parseEuro(f[`price${g}`]!)
      if (gp.reason) return void refuseField(form, `input[aria-label="${GRADE_LABELS[g]}: price a day to the client, €"]`, gp.reason)
      const gpay = parseEuro(f[`pay${g}`]!)
      if (gpay.reason) return void refuseField(form, `input[aria-label="${GRADE_LABELS[g]}: day rate to crew, €"]`, gpay.reason)
      if (gradeChanged(g, 'price') || gradeChanged(g, 'pay'))
        grades.push({ grade: g, ...(gradeChanged(g, 'price') ? { dayCents: gp.cents ?? null } : {}), ...(gradeChanged(g, 'pay') ? { payCents: gpay.cents ?? null } : {}) })
    }
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    if (!changed) return refuse('Nothing to save: nothing here has changed.')
    void run(async () => {
      if (f.price.trim() !== was.price) await client.mutate('price.role', { role, dayCents: p.cents ?? null }, seen)
      const defaults = {
        ...(f.pay.trim() !== was.pay ? { payCents: pay.cents ?? null } : {}),
        ...(f.need !== was.need ? { gradeNeeded: f.need } : {}),
        ...(department !== (was.department ?? null) ? { department } : {}),
        ...(f.needs.join() !== was.needs.join() ? { needsCertificates: f.needs } : {}),
        ...(grades.length ? { grades } : {}),
      }
      if (Object.keys(defaults).length) await client.mutate('role.defaults', { role, ...defaults }, seen)
    }).then((ok) => {
      if (!ok) return
      sent()
      setSaved(true)
    })
  }
  return (
    <div className="app crew jobs roles-page">
      <Top view={view} title="Crew" up={{ steps: [CREW, ROLES], here: role }} heading={role} sub={does ? `${does} ${does === 1 ? 'person does' : 'people do'} it` : 'Nobody has it as a skill yet'} />
      <section className="card" aria-label={`What ${role} starts with`}>
        <p className="hint">
          What a call and a quote for {role} start with. Each can still be changed on the job or the quote, and nothing already added or quoted changes.{' '}
          <a href={skillHref(role)}>Everyone as {role}</a>
        </p>
        <form className="grid-form" onSubmit={save} aria-label={`What ${role} starts with`}>
          <fieldset className="role-rates wide">
            <legend>Price and pay, by grade</legend>
            <p className="hint">
              The first row is the role's own. A grade with its own figure uses that; a grade left empty takes the first row's. A call that needs Senior or above is priced and paid as Senior.
            </p>
            <div className="role-rates-grid" role="group" aria-label="Price and pay, by grade">
              <span className="role-rates-head" aria-hidden="true" />
              <span className="role-rates-head" aria-hidden="true">
                Price to the client
              </span>
              <span className="role-rates-head" aria-hidden="true">
                Day rate to crew
              </span>
              <b>Any grade</b>
              <UnitBox unit="€" before>
                <input aria-label="Price a day to the client, €" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="No price" />
              </UnitBox>
              <UnitBox unit="€" before>
                <input aria-label="Day rate to crew, €" inputMode="decimal" value={f.pay} onChange={(e) => setF({ ...f, pay: e.target.value })} placeholder="To agree" />
              </UnitBox>
              {GRADES_NEEDED.map((g) => (
                <Fragment key={g}>
                  <b>{GRADE_LABELS[g]}</b>
                  <UnitBox unit="€" before>
                    <input
                      aria-label={`${GRADE_LABELS[g]}: price a day to the client, €`}
                      inputMode="decimal"
                      value={f[`price${g}`]}
                      onChange={(e) => setF({ ...f, [`price${g}`]: e.target.value })}
                      placeholder={f.price.trim() || 'As any grade'}
                    />
                  </UnitBox>
                  <UnitBox unit="€" before>
                    <input
                      aria-label={`${GRADE_LABELS[g]}: day rate to crew, €`}
                      inputMode="decimal"
                      value={f[`pay${g}`]}
                      onChange={(e) => setF({ ...f, [`pay${g}`]: e.target.value })}
                      placeholder={f.pay.trim() || 'As any grade'}
                    />
                  </UnitBox>
                </Fragment>
              ))}
            </div>
            <small>
              The price is what a quote charges; with none, the role is quoted at what its crew are asked for at. The day rate is what Add a role starts at, and what a quote costs it at until someone is booked.
              {booked !== undefined ? ` Last asked for at ${money(booked)}.` : ''} Someone on their own rate keeps it.
            </small>
          </fieldset>
          <GradeNeededField role={role} value={f.need} onChange={(need) => setF((now) => ({ ...now, need }))} crew={view.crew} />
          <DepartmentField view={view} value={f.department} suggested={suggested} onChange={(dep) => setF({ ...f, department: dep })} className="wide" />
          <NeedsField value={f.needs} onChange={(needs) => setF({ ...f, needs })} />
          <Refusal error={error} className="wide" />
          <div className="actions wide">
            <button type="submit" className="primary">
              Save
            </button>
            <span className="grader-saved" role="status">
              {saved && !changed && (
                <>
                  <Icon name="done" /> Saved
                </>
              )}
            </span>
          </div>
        </form>
      </section>
    </div>
  )
}
