/**
 * Text follows a larger-text setting (audit of 3 December 2026, U9). The
 * app's sizes are the design system's, in pixels, so on their own they stay
 * as they are whatever a person has asked their phone or browser for. This
 * reads what was asked and says it to the styles as one number
 * (`--text-asked`, app.css), which every text size is multiplied by:
 *
 * - the browser's own default text size, where someone has raised it;
 * - on an iPhone or iPad, the system's text size (Dynamic Type), which the
 *   browser gives through its body text style.
 *
 * Android's system text size reaches the styles by itself, where the browser
 * says it. The styles keep the number between 1 and 1.3: never smaller than
 * the system's sizes, and no bigger than the screens are checked to hold.
 * The page is told when the text is larger (`data-text="larger"`), for the
 * few layouts that make room for it.
 * Read again when the app comes back into view, as the setting is changed
 * somewhere else.
 */

/** What the browser's default text size is measured against. */
const DEFAULT_PX = 16
/** iOS's body text at its default setting. */
const APPLE_BODY_PX = 17

function asked(): number {
  const probe = document.createElement('span')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.style.fontSize = 'medium'
  document.body.append(probe)
  let most = parseFloat(getComputedStyle(probe).fontSize) / DEFAULT_PX
  if (typeof CSS !== 'undefined' && CSS.supports('font', '-apple-system-body')) {
    probe.style.font = '-apple-system-body'
    most = Math.max(most, parseFloat(getComputedStyle(probe).fontSize) / APPLE_BODY_PX)
  }
  probe.remove()
  return Number.isFinite(most) ? most : 1
}

/** The scale the styles settled on, whoever asked: 1 to the most they allow. */
function settled(): number {
  const probe = document.createElement('span')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.style.fontSize = 'calc(100px * var(--text-scale, 1))'
  document.body.append(probe)
  const scale = parseFloat(getComputedStyle(probe).fontSize) / 100
  probe.remove()
  return Number.isFinite(scale) ? scale : 1
}

/** From here the few layouts that need it make room (app.css): a row's side wraps. */
const LARGER = 1.1

function follow() {
  const scale = Math.round(asked() * 100) / 100
  const root = document.documentElement
  if (scale > 1) root.style.setProperty('--text-asked', String(scale))
  else root.style.removeProperty('--text-asked')
  if (settled() >= LARGER) root.dataset.text = 'larger'
  else delete root.dataset.text
}

/** Starts following the setting; called once, as the app starts. */
export function followTextSize() {
  follow()
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && follow())
}
