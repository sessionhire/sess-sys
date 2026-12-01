import { useEffect, useState, type FormEvent } from 'react'
import { departmentForRole, euroText, gradeNeededWords, money, needsLabel, parseEuro, roleKey, withSkill, type CertificateKind, type Grade, type View } from '@sh/shared'
import { Refusal, useAct } from '../act.tsx'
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
  return [
    cents !== undefined && `${money(cents)} to the client`,
    d.payCents !== undefined && `${money(d.payCents)} to crew`,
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
  const was = {
    price: price === undefined ? '' : euroText(price),
    pay: d.payCents === undefined ? '' : euroText(d.payCents),
    need: (d.gradeNeeded ?? null) as Grade | null,
    department: d.department ?? null,
    needs: d.needsCertificates,
  }
  const [f, setF] = useState<{ price: string; pay: string; need: Grade | null; department: string | null | undefined; needs: CertificateKind[] }>({ ...was, department: d.department })
  const [saved, setSaved] = useState(false)
  const { run, error, refuse } = useAct()
  const suggested = departmentForRole(role, { calls: view.crew.calls, people: view.crew.people })
  const department = f.department === undefined ? null : f.department
  const changed = f.price.trim() !== was.price || f.pay.trim() !== was.pay || f.need !== was.need || (department ?? null) !== was.department || f.needs.join() !== was.needs.join()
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
    if (!changed) return refuse('Nothing to save: nothing here has changed.')
    void run(async () => {
      if (f.price.trim() !== was.price) await client.mutate('price.role', { role, dayCents: p.cents ?? null })
      const defaults = {
        ...(f.pay.trim() !== was.pay ? { payCents: pay.cents ?? null } : {}),
        ...(f.need !== was.need ? { gradeNeeded: f.need } : {}),
        ...((department ?? null) !== was.department ? { department } : {}),
        ...(f.needs.join() !== was.needs.join() ? { needsCertificates: f.needs } : {}),
      }
      if (Object.keys(defaults).length) await client.mutate('role.defaults', { role, ...defaults })
    }).then((ok) => ok && setSaved(true))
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
          <label>
            Price a day to the client{' '}
            <UnitBox unit="€" before>
              <input aria-label="Price a day to the client, €" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="No price" />
            </UnitBox>
            <small>What a quote charges for it. With none, it is quoted at what its crew are asked for at.</small>
          </label>
          <label>
            Day rate to crew{' '}
            <UnitBox unit="€" before>
              <input aria-label="Day rate to crew, €" inputMode="decimal" value={f.pay} onChange={(e) => setF({ ...f, pay: e.target.value })} placeholder="To agree" />
            </UnitBox>
            <small>
              What Add a role starts at, and what a quote costs it at until someone is booked.{booked !== undefined ? ` Last asked for at ${money(booked)}.` : ''} Someone on their own rate keeps it.
            </small>
          </label>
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
