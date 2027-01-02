import {
  blankSupplier,
  listed,
  nameWithLength,
  newId,
  phoneShown,
  plural,
  spanLabel,
  supplierKey,
  SUPPLIER_FILTERS,
  SUPPLIER_NOTICE_MAX,
  SUPPLIER_SORTS,
  type Contact,
  type SupplierForList,
  type SupplierView,
  type View,
} from '@sh/shared'
import { useMemo, useState, type FormEvent } from 'react'
import { Confirm, Refusal, useAct } from '../act.tsx'
import { useBoxes } from '../boxes.ts'
import { plain, wordsOf } from '../crew/People.tsx'
import { Empty } from '../Empty.tsx'
import { Fold, ShowAll } from '../Fold.tsx'
import { Heading } from '../Icon.tsx'
import { Page, Top } from '../jobs/common.tsx'
import { ListTools, useListChoices } from '../ListTools.tsx'
import { More } from '../MoreMenu.tsx'
import { PhoneField, phoneProblem } from '../PhoneField.tsx'
import { useAccess } from '../role.ts'
import { Pending } from '../StatusPill.tsx'
import { client } from '../sync.ts'
import { STOCK, SUPPLIERS } from '../Up.tsx'
import { useToday } from '../view.ts'
import { StockViews } from '../Views.tsx'
import { SearchField } from '../SearchField.tsx'

/**
 * Suppliers (ADR 0253), the first step of sub-hire: Stock › Suppliers lists
 * everyone we hire kit in from (#stock/suppliers), each on a page of its own
 * with who to talk to, where their kit is collected from, what we usually
 * hire from them, and the jobs we hired from them for. A name typed on a
 * job's kit with no details yet is listed too, and filled in from its page
 * (#stock/suppliers/~<name>); one with details has its id
 * (#stock/suppliers/<id>). Whoever changes a job's kit changes suppliers.
 */

export const supplierHref = (s: Pick<SupplierView, 'id' | 'name'>) =>
  s.id ? `#stock/suppliers/${encodeURIComponent(s.id)}` : `#stock/suppliers/~${encodeURIComponent(s.name)}`

/** The supplier a page's address names: by id, or by name for one with no details yet. */
export function supplierFrom(view: View, said: string): SupplierView | undefined {
  return said.startsWith('~') ? view.suppliers.named(said.slice(1)) : view.suppliers.of(said)
}

type Row = SupplierForList & { of: SupplierView }

export function SuppliersScreen({ view }: { view: View }) {
  const today = useToday()
  const mayChange = useAccess().can('kit')
  const [find, setFind] = useState('')
  const [choices, setChoices] = useListChoices('suppliers')
  const { suppliers } = view.suppliers
  const all = useMemo<Row[]>(
    () =>
      suppliers.map((s) => ({
        of: s,
        name: s.name,
        jobs: s.jobs.length,
        lastJob: s.jobs.find((j) => j.job.span)?.job.span?.start,
        comingUp: s.jobs.filter((j) => j.job.span && j.job.span.end >= today).length,
        details: !!s.record,
      })),
    [suppliers, today],
  )
  const words = wordsOf(find)
  const searched = words.length
    ? all.filter((r) =>
        words.every((w) => plain([r.of.name, r.of.record?.hires ?? '', ...(r.of.record?.contacts ?? []).map((x) => x.name)].join(' ')).includes(w)),
      )
    : all
  const shown = listed(searched, SUPPLIER_FILTERS, SUPPLIER_SORTS, choices)
  return (
    <div className="app warehouse">
      <Top
        view={view}
        title="Stock"
        views={<StockViews view={view} current="suppliers" />}
        heading="Suppliers"
        add={mayChange ? { key: 'supplier', label: 'New supplier' } : undefined}
      />
      <section className="card plain" aria-label="Every supplier">
        {mayChange && (
          <Fold label="New supplier" from="supplier">
            <NewSupplier view={view} />
          </Fold>
        )}
        {suppliers.length === 0 && (
          <Empty>Add the companies we hire kit in from with New supplier, at the top, or name one when you sub-hire kit on a job.</Empty>
        )}
        {suppliers.length > 0 && (
          <>
            <SearchField
              className="search"
              type="search"
              placeholder="Name, contact or what we hire"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Find a supplier"
            />
            <ListTools
              name="suppliers"
              items={searched}
              filters={SUPPLIER_FILTERS}
              sorts={SUPPLIER_SORTS}
              choices={choices}
              onChange={setChoices}
              shown={shown.length}
              what="suppliers"
            />
          </>
        )}
        {suppliers.length > 0 && shown.length === 0 && <p className="empty">No supplier matches.</p>}
        <ShowAll items={shown} limit={20} what="suppliers" name="suppliers">
          {(rows) => (
            <ul className="job-list">
              {rows.map((r) => (
                <li key={r.of.key}>
                  <SupplierRow s={r.of} />
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      </section>
    </div>
  )
}

/** "4 jobs · Moving heads, hazers · Ciarán Murphy", or "Only a name so far" for one with no details. */
function SupplierRow({ s }: { s: SupplierView }) {
  const said = [
    plural(s.jobs.length, 'job'),
    s.record?.hires.trim() || undefined,
    s.record?.contacts.find((x) => x.name.trim())?.name,
    s.record ? undefined : 'Only a name so far',
  ].filter(Boolean)
  return (
    <a className="job-row" href={supplierHref(s)}>
      <div>
        <b>{s.name}</b>
        <p>{said.join(' · ')}</p>
      </div>
      <div className="side">
        <Pending pending={!!s.record?.pending} />
      </div>
    </a>
  )
}

/** The name, then its own page, where the rest is filled in, as New client does. A name already here is said, with the way to it. */
function NewSupplier({ view }: { view: View }) {
  const [name, setName] = useState('')
  const { run, error, refuse } = useAct()
  const add = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    const was = view.suppliers.named(n)
    if (was?.record) return refuse(`There's already a supplier called ${was.name}.`)
    const id = newId()
    // A name typed on a job's kit becomes this supplier, as it is spelled here.
    void run(() => client.mutate('supplier.upsert', blankSupplier(id, n))).then((ok) => {
      if (ok) location.hash = `#stock/suppliers/${encodeURIComponent(id)}`
    })
  }
  return (
    <form className="grid-form" onSubmit={add} aria-label="New supplier">
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      </label>
      <button type="submit" className="primary">
        Add supplier
      </button>
      <Refusal error={error} />
    </form>
  )
}

export function SupplierScreen({ view, said }: { view: View; said: string }) {
  const s = supplierFrom(view, said)
  const up = { steps: [STOCK, SUPPLIERS], here: s?.name }
  if (!s)
    return (
      <Page view={view} title="Stock" className="warehouse" up={up}>
        <section className="card">
          <p className="empty">This supplier isn't on this device. It may still be on its way: check again once it says “Up to date”.</p>
        </section>
      </Page>
    )
  return (
    <Page
      view={view}
      title="Stock"
      className="warehouse"
      up={up}
      heading={s.name}
      badge={<Pending pending={!!s.record?.pending} />}
      sub={<p>{supplierLine(s)}</p>}
    >
      <Details view={view} s={s} />
      <Jobs s={s} />
      {s.products.length > 0 && (
        <section className="card" aria-label="Dry hire products">
          <Heading icon="kit">Dry hire from them</Heading>
          <ul className="job-list">
            {s.products.map((m) => (
              <li key={m.id}>
                <a className="job-row" href={`#stock/product/${encodeURIComponent(m.id)}`}>
                  <div>
                    <b>{nameWithLength(m)}</b>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  )
}

/** "Supplier · 4 jobs · Ciarán Murphy": its kind, jobs and who to ask for first, as a client's page says. */
function supplierLine(s: SupplierView): string {
  return ['Supplier', plural(s.jobs.length, 'job'), s.record?.contacts.find((x) => x.name.trim())?.name].filter(Boolean).join(' · ')
}

function Details({ view, s }: { view: View; s: SupplierView }) {
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const mayChange = useAccess().can('kit')
  const { run, error } = useAct()
  const r = s.record
  const remove = () => {
    if (!r) return
    void run(() => client.mutate('supplier.remove', { id: r.id })).then((ok) => {
      if (ok) location.hash = '#stock/suppliers'
    })
  }
  return (
    <section className="card" aria-label="Details">
      {!r && <p className="empty">Only a name so far, typed on a job's kit. Add their details so anyone can find who to ring and where to collect from.</p>}
      {r && (
        <dl className="facts">
          {r.contacts.length === 0 && (
            <div>
              <dt>Contacts</dt>
              <dd>None yet</dd>
            </div>
          )}
          {r.contacts.map((x, i) => (
            <div key={i}>
              <dt>{x.role || 'Contact'}</dt>
              <dd>
                {x.name}
                {x.phone && (
                  <>
                    <br />
                    <a href={`tel:${x.phone.replace(/[^+\d]/g, '')}`}>{phoneShown(x.phone)}</a>
                  </>
                )}
                {x.email && (
                  <>
                    <br />
                    <a href={`mailto:${x.email}`}>{x.email}</a>
                  </>
                )}
              </dd>
            </div>
          ))}
          <div>
            <dt>Collect from</dt>
            <dd className="lines">{r.address.trim() || 'None yet'}</dd>
          </div>
          <div>
            <dt>We hire</dt>
            <dd>{r.hires.trim() || 'Not said yet'}</dd>
          </div>
          <div>
            <dt>Notice they need</dt>
            <dd>{noticeWords(r.noticeDays)}</dd>
          </div>
          {r.website && (
            <div>
              <dt>Website</dt>
              <dd>
                <a href={r.website} target="_blank" rel="noreferrer">
                  {r.website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
                </a>
              </dd>
            </div>
          )}
        </dl>
      )}
      {r?.notes && <p className="notes">{r.notes}</p>}
      {!mayChange ? null : editing ? (
        <EditSupplier view={view} s={s} onDone={() => setEditing(false)} />
      ) : removing && r ? (
        <Confirm question={`Take ${s.name} off the suppliers list?`} yes="Take it off" loss onYes={remove} onNo={() => setRemoving(false)}>
          <p>Their details go. The jobs that name them keep the name, so they stay listed with only a name.</p>
        </Confirm>
      ) : (
        <div className="actions">
          <button type="button" className={r ? undefined : 'primary'} onClick={() => setEditing(true)}>
            {r ? 'Change details' : 'Add details'}
          </button>
          {r && <More items={[{ key: 'remove', label: 'Take off the list…', loss: true, onChoose: () => setRemoving(true) }]} />}
        </div>
      )}
      <Refusal error={error} />
    </section>
  )
}

/** A supplier's notice in words: "A week, the usual" when they haven't said. */
export const noticeWords = (days: number | null | undefined) =>
  days == null ? 'A week, the usual' : days === 0 ? 'None: same day' : days === 7 ? 'A week' : days === 1 ? 'A day' : `${days} days`

const blankContact = (): Contact => ({ name: '', role: '', email: null, phone: null })

function EditSupplier({ view, s, onDone }: { view: View; s: SupplierView; onDone: () => void }) {
  const r = s.record
  const { f, setF, overtaken, seen } = useBoxes(
    'supplier.upsert',
    {
      name: s.name,
      contacts: r?.contacts.length ? r.contacts : [blankContact()],
      address: r?.address ?? '',
      website: r?.website ?? '',
      hires: r?.hires ?? '',
      notes: r?.notes ?? '',
      notice: r?.noticeDays == null ? '' : String(r.noticeDays),
    },
    { as: { notice: 'noticeDays' } },
  )
  const { run, error, refuse } = useAct()
  const setContact = (i: number, changes: Partial<Contact>) =>
    setF((was) => ({ ...was, contacts: was.contacts.map((x, j) => (j === i ? { ...x, ...changes } : x)) }))
  const save = (e: FormEvent) => {
    e.preventDefault()
    const name = f.name.trim()
    if (!name) return
    const other = view.suppliers.named(name)
    if (other?.record && other.record.id !== r?.id) return refuse(`There's already a supplier called ${other.name}.`)
    const phoneWrong = f.contacts.map((x) => (x.name.trim() ? phoneProblem(x.phone) : undefined)).find(Boolean)
    if (phoneWrong) return refuse(phoneWrong)
    const notice = f.notice.trim() === '' ? null : Number(f.notice)
    if (notice !== null && !(Number.isInteger(notice) && notice >= 0 && notice <= SUPPLIER_NOTICE_MAX))
      return refuse(`Days' notice is a whole number from 0 to ${SUPPLIER_NOTICE_MAX}, or leave it empty for the usual week.`)
    const contacts = f.contacts
      .filter((x) => x.name.trim())
      .map((x) => ({ name: x.name.trim(), role: x.role.trim(), email: x.email?.trim() || null, phone: x.phone?.trim() || null }))
    const theirs = overtaken()
    if (theirs) return refuse(theirs)
    const id = r?.id ?? newId()
    const renamed = supplierKey(name) !== s.key || !r
    void run(() =>
      client.mutate('supplier.upsert', {
        id,
        name,
        contacts,
        address: f.address.trim(),
        website: f.website.trim(),
        hires: f.hires.trim(),
        notes: f.notes.trim(),
        noticeDays: notice,
        ...(r ? {} : { from: s.name }),
      }, seen),
    ).then((ok) => {
      if (!ok) return
      onDone()
      // A name-only supplier, once saved, has an id: its page moves to it, as does one renamed.
      if (renamed) location.hash = `#stock/suppliers/${encodeURIComponent(id)}`
    })
  }
  return (
    <form className="grid-form" onSubmit={save} aria-label={`Change ${s.name}`}>
      <label className="wide">
        Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={200} />
        {r && s.jobs.length > 0 && <small>Renaming them renames them on every job's kit too.</small>}
      </label>
      {f.contacts.map((x, i) => (
        <fieldset className="wide contact" key={i}>
          <legend>Contact {i + 1}</legend>
          <label>
            Name <input value={x.name} onChange={(e) => setContact(i, { name: e.target.value })} />
          </label>
          <label>
            Role <input value={x.role} onChange={(e) => setContact(i, { role: e.target.value })} placeholder="e.g. Hire desk" />
          </label>
          <PhoneField label="Mobile" value={x.phone ?? ''} onChange={(phone) => setContact(i, { phone })} />
          <label>
            Email <input type="email" value={x.email ?? ''} onChange={(e) => setContact(i, { email: e.target.value })} />
          </label>
        </fieldset>
      ))}
      <button type="button" className="wide" onClick={() => setF({ ...f, contacts: [...f.contacts, blankContact()] })}>
        Add a contact
      </button>
      <label className="wide">
        Collect from{' '}
        <textarea
          rows={3}
          value={f.address}
          onChange={(e) => setF({ ...f, address: e.target.value })}
          maxLength={500}
          placeholder="Their warehouse, a line each, with the Eircode"
        />
      </label>
      <label className="wide">
        We hire{' '}
        <input value={f.hires} onChange={(e) => setF({ ...f, hires: e.target.value })} maxLength={500} placeholder="e.g. Moving heads, hazers, LED wall" />
      </label>
      <label>
        Days' notice they need{' '}
        <input value={f.notice} onChange={(e) => setF({ ...f, notice: e.target.value })} inputMode="numeric" placeholder="7" maxLength={2} />
        <small>Shortages says to order this many days before kit is short. Empty for the usual week.</small>
      </label>
      <label className="wide">
        Website{' '}
        <input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} maxLength={500} inputMode="url" placeholder="e.g. murthire.ie" />
      </label>
      <label className="wide">
        Notes <textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={2000} />
      </label>
      <Refusal error={error} className="wide" />
      <div className="actions wide">
        <button type="submit" className="primary">
          Save supplier
        </button>
        <button type="button" className="link quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** The jobs we hired kit in from them for, the latest first, each with what came from them. */
function Jobs({ s }: { s: SupplierView }) {
  const today = useToday()
  return (
    <section className="card" aria-label="Jobs">
      <Heading icon="calendar">Jobs we hired from them for</Heading>
      {s.jobs.length === 0 && <p className="empty">None yet. Sub-hire kit from them on a job's Kit tab and the job shows here.</p>}
      {s.jobs.length > 0 && (
        <ShowAll items={s.jobs} limit={10} what="jobs" name={`supplier-jobs-${s.key}`}>
          {(rows) => (
            <ul className="job-list">
              {rows.map((j) => (
                <li key={j.job.id}>
                  <a className="job-row" href={`#jobs/${encodeURIComponent(j.job.id)}`}>
                    <div>
                      <b>{j.job.name}</b>
                      <p>
                        {[
                          j.job.span ? spanLabel(j.job.span, today) : 'No days yet',
                          j.lines.map((l) => `${l.subhireQty} × ${l.model ? nameWithLength(l.model) : 'a product'}`).join(', '),
                        ].join(' · ')}
                      </p>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </ShowAll>
      )}
    </section>
  )
}
