import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * What the app's look is held to by a rule rather than by habit (ADR 0381; audit of 1 January 2027, finding 35: "nothing
 * automatic checks them"). Each of these reads the app's own files, so a change that drifts fails here and is told what to
 * use instead, before anyone has to notice it on a screen.
 *
 * The counts are what the code held on 2 January 2027. One that goes up fails. One that goes down is good news: lower the
 * number in the same change, so the next one can't climb back to it.
 */

const ROOT = join(import.meta.dirname, '..', '..')
const WEB = join(ROOT, 'web', 'src')

/** Every file under web/src with one of these endings, but the games, which keep their own look. */
function files(...endings: string[]): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name !== 'games') walk(full)
      } else if (endings.some((x) => e.name.endsWith(x))) out.push({ path: relative(WEB, full), text: readFileSync(full, 'utf8') })
    }
  }
  walk(WEB)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

const code = files('.ts', '.tsx')
const styles = files('.css')

/** Where a pattern is found, as "file:line", so a failure says where to look. */
function found(among: { path: string; text: string }[], pattern: RegExp): string[] {
  return among.flatMap((f) => f.text.split('\n').flatMap((line, i) => (pattern.test(line) ? [`${f.path}:${i + 1}`] : [])))
}

describe('held by a rule, not by habit', () => {
  it('writes no date or time its own way: shared/src/dates.ts and dayLabel write them all, in the day in Ireland', () => {
    // A number written with its thousands (`n.toLocaleString('en-IE')`) is not a date, and stays.
    expect(
      found(
        code,
        /toLocaleDateString\(|toLocaleTimeString\(|Intl\.DateTimeFormat|toLocaleString\([^)]*\b(day|month|year|hour|minute|weekday|dateStyle|timeStyle)\b/,
      ),
    ).toEqual([])
  })

  it('draws no button at a level the stylesheet has no rule for (ADR 0239): filled, outline, words or a loss', () => {
    expect(found(code, /className=[^>]*\bsecondary\b/)).toEqual([])
    expect(found(styles, /\.secondary\b/)).toEqual([])
  })

  it('knows everything that opens over a page, and how each one closes', () => {
    // sheet: a press on the veil closes it, by the one shared rule (veil.ts). popover: a press outside closes it, its own way,
    // since it's placed by hand and the dialog is its own veil. viewer: the whole screen, so there's no outside to press.
    // dialog: it asks something or lists something short, and stays until its own buttons or Escape close it.
    const over: Record<string, 'sheet' | 'popover' | 'viewer' | 'dialog'> = {
      'DocumentViewer.tsx': 'viewer',
      'ReportShots.tsx': 'viewer',
      'SearchPalette.tsx': 'popover',
      'jobs/JobPhotos.tsx': 'viewer',
      'jobs/QuickQuote.tsx': 'popover',
      'jobs/QuoteDelete.tsx': 'dialog',
      'jobs/ScreenRoomSheet.tsx': 'sheet',
      'jobs/ScreenSheet.tsx': 'sheet',
      'jobs/lookRound.ts': 'viewer',
      'jobs/wholeScreen.ts': 'viewer',
      'shortcuts.tsx': 'dialog',
      'stock/NewProductSheet.tsx': 'sheet',
      'stock/ProductPhoto.tsx': 'viewer',
      'stock/ProductSheet.tsx': 'sheet',
    }
    const opening = code.filter((f) => /\.showModal\(\)/.test(f.text))
    // A new one is named here with its kind, so how it closes is chosen rather than left out.
    expect(opening.map((f) => f.path)).toEqual(Object.keys(over).sort((a, b) => a.localeCompare(b)))
    for (const f of opening) {
      const kind = over[f.path]
      if (kind === 'sheet') expect(f.text, `${f.path} is a sheet, so it takes its press outside from veil.ts`).toMatch(/useVeil\(/)
      else expect(f.text, `${f.path} is a ${kind}, which doesn't take the sheet's press outside`).not.toMatch(/useVeil\(/)
      // Back closes whatever is open (back.ts), which it does for every modal dialog by itself: none listens for it alone.
      expect(f.text, `${f.path} leaves Back to back.ts`).not.toMatch(/addEventListener\('popstate'/)
    }
  })

  it('adds no layer, gap, corner, colour or text size written as a plain number', () => {
    const count = (pattern: RegExp) => styles.reduce((n, f) => n + (f.text.match(pattern)?.length ?? 0), 0)
    const held = {
      // A layer is one of the system's (--ds-layer-*), so two parts can't both claim to be on top.
      layers: count(/z-index:\s*-?\d+/g),
      // A gap is a step of the 4px grid (--ds-space-*).
      gaps: count(/(?<![-a-z])(?:gap|row-gap|column-gap):\s*[^;{}]*\d+px/g),
      spacing: count(/(?<![-a-z])(?:margin|padding)(?:-[a-z-]+)?:\s*[^;{}]*\d+px/g),
      // A corner is the app's own role (--radius and its kin), not a number.
      corners: count(/border-radius:\s*[^;{}]*\d+px/g),
      // A colour is a role, so both themes follow it; paper has its own few.
      colours: count(/#[0-9a-fA-F]{3,8}\b/g),
      // Text is a --text-* role, so it follows the phone's larger text (ADR 0242).
      textSizes: count(/font-size:\s*[\d.]+px/g),
    }
    const today = { layers: 36, gaps: 14, spacing: 38, corners: 32, colours: 99, textSizes: 1 }
    for (const [what, n] of Object.entries(held))
      expect(n, `${what}: ${n} written as plain numbers, ${today[what as keyof typeof today]} allowed`).toBeLessThanOrEqual(today[what as keyof typeof today])
  })
})
