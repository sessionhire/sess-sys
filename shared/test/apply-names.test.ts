import { describe, expect, it } from 'vitest'
import { readApplyForm, type ApplyForm } from '../src/applications.ts'

/** A name on the Apply page (ADR 0190) is a name: it opens the email the office may send them, so it holds no address (ADR 0388). */
const form = (more: Partial<ApplyForm>): ApplyForm => ({
  firstName: 'Aoife',
  lastName: 'Ní Bhriain',
  email: 'aoife@example.com',
  phone: '087 123 4567',
  country: '353',
  skills: 'FOH',
  rate: '',
  tradesAs: '',
  basedIn: '',
  about: '',
  ppsn: '',
  vatNumber: '',
  accountName: '',
  iban: '',
  bic: '',
  agree: true,
  ...more,
})

describe("a name on the Apply page", () => {
  it('is taken as people write theirs', () => {
    for (const firstName of ['Aoife', 'Mary-Kate', "D'Arcy", 'Seán Óg', 'J. P.', 'J.P.', 'Anne Marie', 'Zoë'])
      for (const lastName of ['Ní Bhriain', "O'Brien-Smith", 'St. John', 'de la Cruz', 'Ó Súilleabháin Jr.', 'MacGiolla Phádraig'])
        expect(readApplyForm(form({ firstName, lastName })), `${firstName} ${lastName}`).toMatchObject({ ok: true, application: { firstName, lastName } })
  })

  it('is sent back to fix with a web or an email address in it', () => {
    for (const name of ['See https://example.com', 'http://example.com', 'www.example.com', 'me@example.com', 'Win at example.com/prize', 'example.com', 'Aoife example.ie', 'a:b', 'C:\\Aoife']) {
      expect(readApplyForm(form({ firstName: name })), name).toEqual({ ok: false, errors: { firstName: 'Put in your first name on its own, with no web or email address in it.' } })
      expect(readApplyForm(form({ lastName: name })), name).toEqual({ ok: false, errors: { lastName: 'Put in your last name on its own, with no web or email address in it.' } })
    }
  })
})
