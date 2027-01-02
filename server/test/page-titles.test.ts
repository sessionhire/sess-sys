import { issuedRows, type FlyContent } from '@sh/shared'
import { describe, expect, it } from 'vitest'
import { renderDebrief } from '../src/crew/debrief-page.ts'
import { renderFly } from '../src/crew/fly-page.ts'
import { renderLoadOut } from '../src/crew/load-out-page.ts'
import { renderPhotos } from '../src/crew/photos-page.ts'

/** A name the office might type: it is words wherever a page shows it, the tab's title included (ADR 0388). */
const NAME = 'Rock <b>&</b> "Roll" at <title>The Point</title>'
const AS_WORDS = 'Rock &lt;b&gt;&amp;&lt;/b&gt; &quot;Roll&quot; at &lt;title&gt;The Point&lt;/title&gt;'

const title = (page: string) => /<title>([\s\S]*?)<\/title>/.exec(page)?.[1]

describe('a page opened from a link', () => {
  const base = 'https://example.test/f/abc'
  const today = '2027-01-02'
  const span = { start: '2027-01-01', end: '2027-01-02' }
  const hang: FlyContent = { name: 'Main left', design: 'Plot', box: 'J', boxes: ['J8'], splays: [], frame: '', frameAngle: null, top: null, bottom: null, weightKg: null, points: [], note: '' }
  const issue = { ...issuedRows(hang, null), at: '2027-01-02T10:00:00Z', by: null, sheet: hang }
  const fly = { ...hang, id: 's1', jobId: 'j1', rev: 1, issued: issue, ticks: [], opened: [] }
  const pages: Record<string, (flash?: { ok: boolean; text: string }) => string> = {
    'Add photos': (flash) => renderPhotos({ base, offerId: 'o1', job: NAME, until: '2027-01-09', today, mine: 0, flash }),
    'How it went': (flash) => renderDebrief({ base, job: { id: 'j1', name: NAME, span }, today, flash }),
    'Fly sheet': () => renderFly({ job: NAME, sheet: fly, issue, by: 'Aoife', state: { at: issue.at, version: 1, ticks: [] }, keepUntil: today }, base, 'c1'),
    'Load-out': (flash) => renderLoadOut({ base, job: { id: 'j1', name: NAME, span }, lines: [], today, flash }),
  }

  for (const [name, draw] of Object.entries(pages)) {
    it(`shows a job's name as the words typed, in the title of ${name} too`, () => {
      for (const flash of [undefined, { ok: false, text: 'Not saved.' }]) {
        const page = draw(flash)
        expect(title(page)).toContain(AS_WORDS)
        expect(page).not.toContain(NAME)
        expect(page).not.toContain('<b>&</b>')
        // One title, closed where the page closes it.
        expect(page.match(/<title>/g)).toHaveLength(1)
        expect(page.match(/<\/title>/g)).toHaveLength(1)
      }
    })
  }
})
