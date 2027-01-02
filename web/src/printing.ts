import { useEffect, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { inApp } from './native.ts'

/**
 * Printing a sheet the app draws (a quote, a pick list, labels, a rack sheet, a call sheet, a wiring plan), the same way
 * everywhere (Colly, 9 December 2026: "the Print or save PDF button is stuck spinning" on an iPhone).
 *
 * - The sheet goes on the page and the print is asked for in the press itself. Safari on an iPhone prints only straight
 *   from a press: asked a frame later, as these did, it does nothing at all and never says it is done (Kormac, 2 December).
 * - Inside the iPhone or Android app a web page can't print, so the app's own part prints the page as drawn (PagePrint, in
 *   the app's SceneDelegate.swift and MainActivity.java). Its print sheet also saves to Files or shares, as Safari's does.
 *   A copy of the app from before it says it can't, and the caller offers what it has instead (a quote's PDF).
 * - Nothing is greyed out or spun while the print sheet is up: an iPhone doesn't always say when it is put away, and the
 *   press must still work the second time.
 */
export async function printNow(): Promise<boolean> {
  if (!inApp()) {
    print()
    return true
  }
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core')
    if (!Capacitor.isPluginAvailable('PagePrint')) return false
    plugin ??= registerPlugin<PagePrint>('PagePrint')
    await plugin.print({ name: document.title })
    return true
  } catch {
    return false
  }
}

/** The app's own part (PagePrintPlugin): the phone's print sheet for the page as it is drawn for paper, answering once it is put away. */
interface PagePrint {
  print(options: { name: string }): Promise<void>
}
let plugin: PagePrint | undefined

/**
 * Whether a sheet is on the page to print, and the press that prints it. `browser` is the browser's own Print (Ctrl+P, the
 * menu), which gets the same sheet rather than the screen as it is, when `ownPrint` is set. The sheet comes off when the
 * print is done; a press that can't print says so with `false`, and the sheet comes straight off.
 */
export function usePrintSheet({ ownPrint = false }: { ownPrint?: boolean } = {}) {
  const [printing, setPrinting] = useState<false | 'button' | 'browser'>(false)
  useEffect(() => {
    if (!ownPrint) return
    // Drawn before the browser takes its picture of the page.
    const before = () => flushSync(() => setPrinting((p) => p || 'browser'))
    addEventListener('beforeprint', before)
    ownSheets++
    return () => {
      removeEventListener('beforeprint', before)
      ownSheets--
    }
  }, [ownPrint])
  useEffect(() => {
    if (!printing) return
    const done = () => setPrinting(false)
    addEventListener('afterprint', done)
    return () => removeEventListener('afterprint', done)
  }, [printing])
  const press = async (): Promise<boolean> => {
    flushSync(() => setPrinting('button'))
    const printed = await printNow()
    // The app's print answers once its sheet is put away, and a browser that blocks on print() is done too; Safari on a
    // phone goes on at once and says so with afterprint, or the sheet stays drawn for paper only, out of sight, till then.
    if (!printed || inApp()) setPrinting(false)
    return printed
  }
  return { printing, press }
}

/** How many screens on the page answer the browser's own Print with a sheet of theirs. */
let ownSheets = 0

/**
 * Whether the screen itself is going to paper: the browser's own Print on a screen with no sheet of its own (audit of 1 January
 * 2027: a list printed its first rows and then blank pages).
 *
 * Kept for the whole page and not by each part, and drawn at once as printing begins, before the browser lays the page out and
 * counts its pages. Two things follow it. A long list draws every row (windowed.ts), since on paper there is no screen to be near.
 * And a screen that picks its layout by the window's width (foot.tsx, view.ts) takes the layout of a tablet held upright, which is
 * about what a sheet of paper is: left to the window's own width, a desk's layout was laid out first and changed for paper's after
 * the pages were counted, so the last page came out blank. A sheet the app draws is none of this: the screen under it isn't printed.
 */
let onPaper = false
const paperWatchers = new Set<() => void>()

function setOnPaper(on: boolean) {
  if (onPaper === on) return
  onPaper = on
  flushSync(() => paperWatchers.forEach((tell) => tell()))
}

if (typeof addEventListener === 'function') {
  addEventListener('beforeprint', () => {
    if (ownSheets === 0 && !document.querySelector('.print-sheet')) setOnPaper(true)
  })
  addEventListener('afterprint', () => setOnPaper(false))
}

function watchPaper(tell: () => void) {
  paperWatchers.add(tell)
  return () => {
    paperWatchers.delete(tell)
  }
}

/** True from the moment the screen starts to print until it is back on the screen. */
export function usePrinting(): boolean {
  return useSyncExternalStore(watchPaper, () => onPaper)
}
