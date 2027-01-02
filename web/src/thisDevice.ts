/**
 * What the app is open on, as the person holding it would say it: "phone", "tablet" or "computer" (audit, 1 January
 * 2027). Lines written for crew on phones said "kept on this phone" to the office at a desk, and the printer's lines said
 * "plug it into this computer" to a phone. The pages the server draws for a link choose the same way (phone-page.ts).
 *
 * A phone and an Android tablet say what they are. An iPad says it is a Mac, so it is told by having only a finger to
 * point with, and a window that size with nothing said is a tablet unless it is as narrow, or as low, as a phone.
 */
export function deviceWord(): 'phone' | 'tablet' | 'computer' {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/iPhone|iPod|Mobi/.test(agent)) return 'phone'
  if (/iPad|Android/.test(agent)) return 'tablet'
  if (typeof matchMedia !== 'function') return 'computer'
  const fingerOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches
  if (!fingerOnly) return 'computer'
  return matchMedia('(max-width: 719px), (max-height: 519px)').matches ? 'phone' : 'tablet'
}

/** "this phone", "this tablet" or "this computer", for a sentence about what is kept or done here. */
export const thisDevice = (): string => `this ${deviceWord()}`

/** Held in the hand: a phone or a tablet, in the apps or in a browser. */
export const handheld = (): boolean => deviceWord() !== 'computer'
