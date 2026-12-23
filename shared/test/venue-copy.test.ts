import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/** The code that reads and draws a venue is a copy of Pixel Map Maker's (ADR 0311): changed there, never here. */
it('is the venue code as it was copied', () => {
  const folder = new URL('../../web/src/venue/', import.meta.url)
  const read = (name: string) => readFileSync(new URL(name, folder), 'utf8')
  const { files, sha256 } = JSON.parse(read('SOURCE.json')) as { files: string[]; sha256: string }
  const hash = createHash('sha256')
  for (const name of files) hash.update(name).update(read(name))
  expect(hash.digest('hex'), "Change it in pixelmapmaker's src/lib/venue, then run its venue:sync").toBe(sha256)
})
