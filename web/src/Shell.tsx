import { SearchPalette } from './SearchPalette.tsx'
import { closeSearch, openSearch, useSearchOpen } from './searchOpen.ts'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { APP_VERSION, dayLabel, gameOf, irishToday } from '@sh/shared'
import { AccountScreen } from './AccountScreen.tsx'
import { useAuth } from './auth.ts'
import { CrewBadge } from './crew/CrewBadge.tsx'
import { CrewScreen } from './crew/CrewScreen.tsx'
import { HistoryScreen } from './HistoryScreen.tsx'
import { HomeScreen } from './home/HomeScreen.tsx'
import { AreaIcon } from './home/icons.tsx'
import { PreviewSplash, useHoldPersona, usePreview } from './home/Preview.tsx'
// Holds every change to the person's role (ADR 0034).
import './role.ts'
import { FootContext, RailContext, useDesk } from './foot.tsx'
import { useMoreUpDown } from './more.tsx'
import { screenDrawn } from './move.ts'
import { canSeeGrid, GridButton, GridOverlay, useGrid } from './GridOverlay.tsx'
import { JobsScreen } from './jobs/JobsScreen.tsx'
import { QuotesScreen } from './jobs/QuotesScreen.tsx'
import { MenuScreen } from './MenuScreen.tsx'
import { NoticesScreen, Toaster } from './Notices.tsx'
import { watchAchievements } from './achievements.ts'
import { Unlocked } from './Unlocked.tsx'
import { TrophiesScreen } from './Trophies.tsx'
import { settlePlace } from './places.ts'
import { leftAt } from './leftAt.ts'
import { ScreenFault } from './ScreenFault.tsx'
import { AreaViews } from './AreaViews.tsx'
import { SignIn } from './SignIn.tsx'
import { StockScreen } from './stock/StockScreen.tsx'
import { StorageBanner, useUnkept } from './StorageBanner.tsx'
import { UpdateBar } from './update.tsx'
import { useAccess } from './role.ts'
import { YouScreen } from './YouScreen.tsx'
import { PlayScreen } from './games/PlayScreen.tsx'
import { watchSecrets } from './games/secrets.ts'
import { shortcutHint, ShortcutsSheet, usePaletteKey, useShortcuts } from './shortcuts.tsx'
import { ChangesScreen } from './ChangesScreen.tsx'
import { sayDaysWith } from './required.ts'
import { useRecordOn, useRecordScreens } from './use.ts'
import './ended.ts'

// A form's refusals say a day as the rest of the app does; required.ts can't take the shared code itself (it's in the page's first script).
sayDaysWith((day) => dayLabel(day, irishToday()))

/**
 * Switches between the app's areas. The address keeps the area, and within
 * it the record open (#jobs/<id>, #stock/item/<id>), the planner's days
 * (#jobs/plan/week/<day>) or bringing jobs in (#jobs/import), so a reload or a shared
 * link lands in the same place. Each move lands on the screen's heading
 * and names the tab after it (audit finding 22), so a screen reader says
 * where it is and the browser's history reads as pages; it starts at the
 * screen's top, and Back finds the place it was left at (places.ts).
 *
 * Five places, each a picture and a word (ADR 0033): Home first, the
 * three areas the work is done in, and the Menu (ADR 0035), which names
 * every place in the app and holds what's used now and then: Admin (the
 * company's settings, at #admin; the old #account lands there, ADR 0041),
 * History and You (a person's own settings), and Notifications, which the
 * bell in the top bar opens (ADR 0058). Those keep the Menu's tab.
 *
 * Quotes (ADR 0088) was a sixth, in the sidebar on a desk. It isn't a place any more (Colly, 12 November 2026): a quote is part of
 * its job. Its addresses still work, under Jobs' tab: #quotes/new is New quote, and the rest go on to Money › To follow up.
 */
const AREAS = [
  { hash: '#home', label: 'Home', Screen: HomeScreen },
  { hash: '#jobs', label: 'Jobs', Screen: JobsScreen },
  { hash: '#quotes', label: 'Quotes', Screen: QuotesScreen, hidden: true },
  { hash: '#stock', label: 'Stock', Screen: StockScreen },
  { hash: '#crew', label: 'Crew', Screen: CrewScreen },
  { hash: '#menu', label: 'Menu', Screen: MenuScreen },
] as const

/** The place that's open, in the list under its area in the sidebar. */
const HERE = "a[aria-current='page']"

/** Places reached from the Menu, which keep its tab. */
const UNDER_MENU = [
  { hash: '#admin/changes', Screen: ChangesScreen },
  { hash: '#admin', Screen: AccountScreen },
  { hash: '#history', Screen: HistoryScreen },
  { hash: '#me/trophies', Screen: TrophiesScreen },
  { hash: '#me', Screen: YouScreen },
  { hash: '#notifications', Screen: NoticesScreen },
  { hash: '#play', Screen: PlayScreen },
] as const

/**
 * The screen's heading: its first h1 that's on screen, or else its name in
 * the top bar. Found in the page rather than asked of each screen, so every
 * screen gets the same treatment without carrying a ref.
 */
function headingIn(root: HTMLElement | null): { el: HTMLElement; name: string } | undefined {
  if (!root) return undefined
  // A section opened beside or under its list (Sections.tsx) is where the move went: its own heading, under the name its list gives it.
  const lands = root.querySelector<HTMLElement>('[data-lands]')
  const landed = lands?.querySelector<HTMLElement>('h2, h3')
  if (lands && landed && landed.getClientRects().length > 0) return { el: landed, name: lands.dataset.lands || landed.textContent?.trim() || '' }
  const h1 = [...root.querySelectorAll<HTMLElement>('h1')].find((h) => h.getClientRects().length > 0)
  if (h1) return { el: h1, name: h1.textContent?.trim() ?? '' }
  const name = root.querySelector<HTMLElement>('.top .brand .where')
  // The name is the first words; "· made-up data" (ADR 0019) sits beside it in a span of its own.
  if (name) return { el: name, name: name.firstChild?.textContent?.trim() ?? '' }
  return undefined
}

/** Fields a person types into, as against buttons, ticks and links. */
const TYPED_INTO =
  'input:not([type=button], [type=submit], [type=reset], [type=checkbox], [type=radio], [type=file], [type=range]), textarea, select, [contenteditable]'

/**
 * True while the phone's keyboard is up or the page is pinched in: the
 * visible part of the page is then smaller than the page's frame. iOS keeps
 * a fixed bar on that frame, so it would float loose over the page, half
 * under the keyboard; the bar steps aside until the keyboard goes, as a
 * phone's own tab bars do. 120px is more than Safari's own bars shrink by.
 */
function useBarAway(): boolean {
  const [away, setAway] = useState(false)
  useEffect(() => {
    const seen = window.visualViewport
    if (!seen) return
    // From 900px across the places are a sidebar (ADR 0036), down the side rather than under the keyboard, so they stay.
    const wide = matchMedia('(min-width: 900px)')
    const look = () => setAway(!wide.matches && (document.documentElement.clientHeight - seen.height * seen.scale > 120 || seen.scale > 1.05))
    look()
    seen.addEventListener('resize', look)
    wide.addEventListener('change', look)
    return () => {
      seen.removeEventListener('resize', look)
      wide.removeEventListener('change', look)
    }
  }, [])
  return away
}


export function Shell() {
  const auth = useAuth()
  const unkept = useUnkept()
  const persona = usePreview()
  const barAway = useBarAway()
  const desk = useDesk()
  const gridAllowed = canSeeGrid(auth)
  const [grid, toggleGrid] = useGrid(gridAllowed)
  const [dock, setDock] = useState<HTMLElement | null>(null)
  // On a desk the open area's views are drawn under its place in the sidebar (foot.tsx's RailContext, ADR 0240).
  const [sub, setSub] = useState<HTMLElement | null>(null)
  // The sidebar's own row, drawn when the screen draws none. Either list scrolls in its own box when the screen is too short for
  // it, with the place that's open kept in sight, so the five areas never leave the screen (more.tsx; ADR 0383).
  const [own, setOwn] = useState<HTMLElement | null>(null)
  useMoreUpDown(sub, HERE)
  useMoreUpDown(own, HERE)
  // How many rows the screen has drawn there: with none, the sidebar draws the area's own (AreaViews), so the places under an area
  // stay where they are from its list to a record in it.
  const [claimed, setClaimed] = useState(0)
  const claim = useCallback(() => {
    setClaimed((n) => n + 1)
    return () => setClaimed((n) => n - 1)
  }, [])
  const rail = useMemo(() => (desk ? { slot: sub, claim } : null), [desk, sub, claim])
  const access = useAccess()
  const seesMoney = access.can('money')
  // A role without crew opens Crew on People: the calls and answers are the office's to-do list (audit, 20 October 2026, finding 34).
  // Each area's tab opens on the view it was left on, the days and filters with it (leftAt.ts): Week stays Week.
  const areaHref = (area: string) => {
    const hash = leftAt(area)
    return hash === '#crew' && !access.can('crew') ? '#crew/people' : hash
  }
  // The demo copy opens on a choice of whose eyes to see it through (ADR 0033), and the header says whose they are.
  const demo = auth.status === 'open' && auth.passcode === true
  useHoldPersona(demo ? persona : undefined)
  // Keys at a desk (ADR 0120): G then J for Jobs, N then Q for a new quote, ? for the list.
  const crewOk = access.can('crew')
  const go = useCallback((to: string) => void (location.hash = to === '#crew' && !crewOk ? '#crew/people' : to), [crewOk])
  // A hidden game (ADR 0232) has the keys while it's open.
  const keys = useShortcuts({ on: desk && !location.hash.startsWith('#play/'), money: seesMoney, go })
  // Search is a palette over the screen (ADR 0147), from the magnifier, Ctrl K or Command K, or / at a desk.
  const signedIn = auth.status === 'signed-in' || auth.status === 'open'
  usePaletteKey(signedIn)
  const searching = useSearchOpen()
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  // Search was a page (#search) before it was a palette: a link or bookmark to it opens the palette over Home.
  useEffect(() => {
    if (hash !== '#search') return
    history.replaceState(history.state, '', '#home')
    setHash('#home')
    openSearch()
  }, [hash])
  // The screens opened are noted for the directors (ADR 0215), by their shape alone, once someone is in and unless they turned it off.
  const recordOn = useRecordOn()
  useRecordScreens(hash, signedIn && recordOn && hash !== '#search', desk)
  // Trophies (ADR 0225): looked for once in, and after this person's own counted work lands.
  useEffect(() => {
    if (signedIn) watchAchievements()
  }, [signedIn])
  // The hidden games (ADR 0232): the presses that open them are listened for once in.
  useEffect(() => {
    if (signedIn) return watchSecrets()
  }, [signedIn])
  const within = (root: string) => hash === root || hash.startsWith(`${root}/`)
  // Every address starts with its area (ADR 0041), so its tab is the one it starts with; Admin, History and You keep the Menu's.
  const menu = AREAS[5]
  const under = UNDER_MENU.find((u) => within(u.hash))
  const area = under ? menu : (AREAS.find((a) => within(a.hash)) ?? AREAS[0])
  // Quotes' old addresses aren't drawn as a place: they're Jobs', so light its tab.
  const shown = AREAS.filter((a) => !('hidden' in a))
  const lit = shown.includes(area) ? area : AREAS[1]
  const Screen = under?.Screen ?? area.Screen

  // A move between screens (move.ts) waits for the new one to be drawn: said as it lands in the page, not a frame later,
  // as the browser holds its frames back until the move has both pictures.
  useLayoutEffect(() => screenDrawn(), [hash])

  const main = useRef<HTMLElement>(null)
  // The address the last move was to: the page's own load keeps focus where the browser put it, and a sign-in on the same address isn't a move.
  const movedTo = useRef<string | undefined>(undefined)
  useEffect(() => {
    // The screens listen for the same change of address and draw their part in turn, each after the last, so the heading is looked for once the browser is about to draw the frame and all of them have.
    const frame = requestAnimationFrame(() => {
      const heading = headingIn(main.current)
      document.title = `${heading?.name || area.label} · Session Hire`
      // A toggle that keeps its state in the address, such as the planner's jobs or people, changes what's shown, not the screen, so it keeps focus.
      const active = document.activeElement
      const toggled = active?.matches('[aria-pressed]') ?? false
      // Someone already typing on the new screen, in its search say, keeps their place: this runs a frame after the move, and a quick
      // hand can be in a field by then. Taking the focus away would send the rest of what they type, and their Enter, nowhere.
      // A form opened by the move, its first field focused, keeps it too: New's kind, a choice of radios, comes first (ADR 0160).
      const typing = !!active && !!main.current?.contains(active) && (active.matches(TYPED_INTO) || !!active.closest('.fold'))
      if (movedTo.current !== undefined && movedTo.current !== hash && heading && !toggled && !typing) {
        heading.el.tabIndex = -1
        heading.el.focus({ preventScroll: true })
      }
      movedTo.current = hash
      // A new screen starts at its top, Back finds its place again (audit finding 8); the toggle keeps the page where it is.
      // After the title has focus, so a part a count on Home landed on (arrival.ts) takes it from there.
      settlePlace(toggled)
    })
    return () => cancelAnimationFrame(frame)
  }, [hash, auth.status, area.label])

  // Only once the server has said so: offline, the device carries on. A new version is offered here too.
  const playing = hash.startsWith('#play/') && !!gameOf(hash.split('/')[1] ?? '')
  // The demo copy seen as a freelancer has no app round their page, so a game it hides is played as a freelancer's is.
  if (playing && demo && persona?.key === 'freelancer')
    return (
      <main ref={main}>
        <PlayScreen guest />
      </main>
    )
  if (auth.status === 'signed-out')
    // A hidden game opened from a freelancer's own page (ADR 0232) plays without a sign-in: it reads and keeps nothing of the office's.
    return playing ? (
      <main ref={main}>
        <PlayScreen guest />
      </main>
    ) : (
      <>
        <UpdateBar unkept={unkept} version={APP_VERSION} />
        <main ref={main}>
          <SignIn />
        </main>
      </>
    )
  if (demo && (!persona || persona.key === 'freelancer' || hash === '#preview'))
    return (
      <>
        <UpdateBar unkept={unkept} version={APP_VERSION} />
        <main ref={main}>
          <PreviewSplash />
        </main>
      </>
    )
  // The way past the places to the screen itself, first in the page (the design system's skip link). The address is the app's, so
  // it doesn't go by an id in it: it lands on the screen's heading, as a move does.
  const skip = (e: MouseEvent) => {
    e.preventDefault()
    const heading = headingIn(main.current)
    if (!heading) return
    heading.el.tabIndex = -1
    heading.el.focus()
  }
  // The places come before the screen, so a keyboard meets them first on a desk too, where they're the sidebar; the bar sits at
  // the foot of a phone's screen wherever it is in the page.
  return (
    <>
      <UpdateBar unkept={unkept} version={APP_VERSION} />
      <a className="skip-to-content" href={hash || '#home'} onClick={skip}>
        Skip to content
      </a>
      <StorageBanner />
      {/* The foot (foot.tsx): the page's one action, when it has one, over the places, as one footer; the rail on a desk. */}
      <footer className="foot" hidden={barAway}>
        <div className="foot-dock" ref={setDock} />
        <nav className="tabs" aria-label="Areas">
          {shown.map((a) => (
            <Fragment key={a.hash}>
              <a href={areaHref(a.hash)} aria-current={a === lit ? 'page' : undefined} title={desk ? shortcutHint(a.hash) : undefined}>
                <AreaIcon area={a.hash} />
                <span className="tab-word">{a.label}</span>
                {a.hash === '#crew' && <CrewBadge />}
              </a>
              {/* The open area's views and other places, on a desk (Views.tsx draws them here): straight after its place, so a
                  keyboard meets them there too. Empty, and so not shown, for an area or a screen without any. */}
              {desk && a === lit && <div className="tabs-sub more-edges more-y" ref={setSub} />}
              {desk && a === lit && claimed === 0 && signedIn && (
                <div className="tabs-sub more-edges more-y" ref={setOwn}>
                  <AreaViews area={a.hash} />
                </div>
              )}
            </Fragment>
          ))}
        </nav>
        {desk && gridAllowed && <GridButton on={grid} onToggle={toggleGrid} />}
      </footer>
      <main ref={main}>
        <FootContext.Provider value={dock}>
          <RailContext.Provider value={rail}>
            {/* A fault in one screen stays in it: the places above still work, and a move tries again (ScreenFault.tsx). */}
            <ScreenFault at={hash}>
              <Screen />
            </ScreenFault>
          </RailContext.Provider>
        </FootContext.Provider>
      </main>
      <Toaster />
      <Unlocked />
      {keys.help && <ShortcutsSheet money={seesMoney} onClose={keys.close} />}
      {searching && signedIn && <SearchPalette onGo={go} onClose={closeSearch} desk={desk} />}
      {grid && <GridOverlay />}
    </>
  )
}
