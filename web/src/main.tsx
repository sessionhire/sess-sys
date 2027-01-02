import './noEval.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts.ts'
import './app.css'
import './crew/crew.css'
import './glass.css'
import './jobs/jobs.css'
import './home/home.css'
import { followMovedAddresses } from './addresses.ts'
import { startErrorReporting } from './errors.ts'
import { Opening } from './Opening.tsx'
import { listenForBack, listenForSignIn, markFloatingBar, markGlass, startPhoneNotifications } from './native.ts'
import { renewBrowser } from './webPush.ts'
import { currentAuth, onAuth, type Auth } from './auth.ts'
import { openOnStart } from './start.ts'
import { keepPlaces } from './places.ts'
import { watchBack } from './back.ts'
import { watchMoves } from './move.ts'
import { followTextSize } from './textSize.ts'
import { noteViews } from './leftAt.ts'
import { keepRecent } from './recent.ts'
import { followThemeInBar, printLight } from './theme.ts'
import { refuseEmptyFieldsInWords } from './required.ts'
import { leaveShellForServerPage } from './serverPages.ts'
import { watchForUpdates } from './update.tsx'

// A client's quote link or a freelancer's, answered by an older version's service worker as the app: let the server
// answer it instead (ADR 0186), and start nothing here.
if (!leaveShellForServerPage()) start()

function start() {
  followMovedAddresses()
  openOnStart()
  keepPlaces()
  watchBack()
  watchMoves()
  followTextSize()
  noteViews()
  keepRecent()
  printLight()
  followThemeInBar()
  markFloatingBar()
  markGlass()
  refuseEmptyFieldsInWords()
  void startErrorReporting()
  watchForUpdates()
  // The phone app's sign-in comes back by the app's own address (ADR 0112); the page starts again signed in, or saying why not.
  // Starts again in earnest: going to the address it is already at, but for the part after the #, loads nothing, and the
  // sign-in screen would stay up over a session that is in fact there.
  void listenForBack()
  void listenForSignIn((outcome) => {
    const to = new URL(
      'next' in outcome ? (outcome.next.startsWith('/') ? outcome.next : `/${outcome.next}`) : `/?signin=${outcome.problem}${location.hash}`,
      location.href
    )
    const samePage = to.pathname === location.pathname && to.search === location.search
    location.replace(to.href)
    if (samePage) location.reload()
  })

  // Signed in, in the iPhone or Android app: it asks once to show notifications, and says which phone it is (ADR 0267,
  // ADR 0270). In a browser they're turned on from Notifications; where they already are, the server hears it again.
  const notify = (auth: Auth) => {
    if (auth.status !== 'signed-in') return
    void startPhoneNotifications()
    void renewBrowser().catch(() => undefined)
  }
  notify(currentAuth())
  onAuth(notify)

  const root = createRoot(document.getElementById('root')!)

  // The app waits on its copy of the data before it draws the screens (sync.ts), which on a slow phone can be seconds: the
  // places and the screen's shape meanwhile, never a word alone (Opening.tsx; audit, 20 October 2026, finding 11). And
  // that's why the shell is loaded here rather than imported: should it fail, for whatever reason storage.ts hasn't
  // caught, the page still says something.
  root.render(<Opening />)
  import('./Shell.tsx').then(
    ({ Shell }) =>
      root.render(
        <StrictMode>
          <Shell />
        </StrictMode>
      ),
    (err: unknown) => root.render(<CouldNotStart why={err instanceof Error ? err.message : String(err)} />)
  )
}

/** The app couldn't load its copy of the data, so a plain page says so rather than nothing at all. */
function CouldNotStart({ why }: { why: string }) {
  return (
    <div className="app">
      <section className="card attention">
        <h2>The app couldn't start</h2>
        <p>{why}</p>
        <div className="actions">
          <button type="button" className="primary" onClick={() => location.reload()}>
            Try again
          </button>
        </div>
      </section>
    </div>
  )
}
