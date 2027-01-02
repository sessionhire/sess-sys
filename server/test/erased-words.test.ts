import { describe, expect, it } from 'vitest'
import { withoutTheirs } from '../src/erasure/places.ts'

/** What a person's own words say of them goes when they are erased (ADR 0388): the words of a bug or an idea they sent stay, about the app. */
describe('words someone wrote, once they are erased', () => {
  const dara = { name: 'Dara Kelly', emails: ['dara@example.com', 'dk@work.example'], phones: ['+353871234567'] }

  it('read "Erased person" where they had their whole name, however it was typed', () => {
    expect(withoutTheirs('Dara Kelly here. My offers are gone.', dara)).toBe('Erased person here. My offers are gone.')
    expect(withoutTheirs("dara  kelly's page shows DARA KELLY twice", dara)).toBe("Erased person's page shows Erased person twice")
    // Someone else's name that holds theirs is someone else's.
    for (const other of ['Dara Kelly-Byrne rang', "Dara Kelly'Brien", 'Sindara Kelly', 'Dara Kellyanne']) expect(withoutTheirs(other, dara)).toBe(other)
    // A name still kept for the records the law keeps stays in the words too, until it goes.
    expect(withoutTheirs('Dara Kelly here.', { ...dara, name: undefined })).toBe('Dara Kelly here.')
  })

  it('lose their email addresses, and nobody else’s', () => {
    expect(withoutTheirs('Mail me at Dara@Example.com, or dk@work.example.', dara)).toBe('Mail me at , or .')
    for (const other of ['jordara@example.com', 'dara@example.com.au', 'dara@example.community']) expect(withoutTheirs(`Ask ${other} instead`, dara)).toBe(`Ask ${other} instead`)
  })

  it('lose their phone number, with its country code or as dialled at home, and no other number', () => {
    for (const typed of ['+353871234567', '+353 87 123 4567', '00353 87 1234567', '353871234567', '087 123 4567', '(087) 123-4567', '087.123.4567', '0871234567'])
      expect(withoutTheirs(`Ring ${typed} about it`, dara), typed).toBe('Ring  about it')
    for (const other of ['087 123 4568', '10871234567', '08712345670', '+353 86 123 4567', 'job 871234567', '1.439.16', '2027-01-02'])
      expect(withoutTheirs(`Ring ${other} about it`, dara), other).toBe(`Ring ${other} about it`)
    // A number too short to be a phone is left alone.
    expect(withoutTheirs('Bay 12345', { ...dara, phones: ['12345'] })).toBe('Bay 12345')
  })
})
