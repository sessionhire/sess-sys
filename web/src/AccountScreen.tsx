import { useAuth } from './auth.ts'
import { useDesk } from './foot.tsx'
import { BackupsCard } from './BackupsCard.tsx'
import { CalendarCard } from './CalendarCard.tsx'
import { ChangesCard } from './ChangesScreen.tsx'
import { CurrentRmsCard } from './CurrentRmsCard.tsx'
import { RmsMembersCard } from './RmsMembersCard.tsx'
import { RmsPricesCard } from './RmsPricesCard.tsx'
import { StockChangesCard } from './StockChangesCard.tsx'
import { ValuesFromListCard } from './ValuesFromListCard.tsx'
import { SameProductsCard } from './stock/CombineProducts.tsx'
import { DataCard } from './DataCard.tsx'
import { ExportCard } from './ExportCard.tsx'
import { LabelsCard } from './LabelsCard.tsx'
import { WarehouseCard } from './WarehouseCard.tsx'
import { CompanyCard } from './CompanyCard.tsx'
import { LogoCard } from './LogoCard.tsx'
import { ListsCard } from './ListsCard.tsx'
import { Top } from './jobs/common.tsx'
import { MessagesCard } from './MessagesCard.tsx'
import { LinksCard } from './LinksCard.tsx'
import { CrewSignInCard } from './CrewSignInCard.tsx'
import { ApplicationsCard } from './ApplicationsCard.tsx'
import { OfficeCard } from './OfficeCard.tsx'
import { QuotingCard } from './QuotingCard.tsx'
import { TaskTimesCard, WorkDayCard } from './TaskTimesCard.tsx'
import { TimesheetsUseCard } from './TimesheetsUseCard.tsx'
import { AssistantCard } from './AssistantCard.tsx'
import { MailboxCard } from './MailboxCard.tsx'
import { CompanyAccountsCard } from './CompanyAccountsCard.tsx'
import { LeaderboardCard } from './Leaderboard.tsx'
import { OutsideSignInsCard } from './OutsideSignInsCard.tsx'
import { VenueFeedCard } from './VenueFeedCard.tsx'
import { WhatsAppCard } from './WhatsAppCard.tsx'
import { CallsCard, PushCard } from './PushCard.tsx'
import { OnlineCard } from './OnlineCard.tsx'
import { TravelCard } from './TravelCard.tsx'
import { OwnKitCard } from './OwnKitCard.tsx'
import { MarginTargetCard } from './MarginTargetCard.tsx'
import { DeliveryCard } from './DeliveryCard.tsx'
import { ReducedDaysCard } from './ReducedDaysCard.tsx'
import { ReadingCard } from './ReadingCard.tsx'
import { TrackersCard } from './stock/Trackers.tsx'
import { LabelPrinterCard } from './LabelPrinterCard.tsx'
import { PtouchRelayCard } from './PtouchRelayCard.tsx'
import { StatusPanel } from './StatusPanel.tsx'
import { ReportsCard } from './ReportsCard.tsx'
import { UsePanel } from './UsePanel.tsx'
import { ClaudeLogCard } from './ClaudeLog.tsx'
import { useAccess } from './role.ts'
import { TabPanel, Tabs, useTab } from './Tabs.tsx'
import { useView } from './view.ts'
import { ADMIN, MENU } from './Up.tsx'
import { sectionAsked, Sections, type SectionGroup, type SectionOf } from './Sections.tsx'

/** The company's settings, at #admin from the Menu: how sign-in stands, the office, Google Calendar, backups and data, made-up data and starting fresh, Current RMS (ADR 0078), the way to where each list is brought in (ADR 0041), and the app's version with what changed in it (ADR 0071). A person's own things (their role, signing out, their feed, this device) are under You (YouScreen.tsx). */

/** Admin in parts (ADR 0082), one at a time: the company, what it's connected to, its data, and how everything it relies on stands (ADR 0093). */
type AdminPart = 'company' | 'connections' | 'claude' | 'data' | 'use' | 'reports' | 'status'
const ADMIN_LABELS: Record<AdminPart, string> = { company: 'Company', connections: 'Connections', claude: 'Claude', data: 'Data', use: 'Use', reports: 'Reports', status: 'Status' }

export function AccountScreen() {
  const auth = useAuth()
  const view = useView()
  const access = useAccess()
  // A part, and under Company the one section of it that's open (Sections.tsx): #admin/company/quotes.
  const [, asked, section] = /^#admin\/([a-z]+)(?:\/([a-z-]+))?$/.exec(location.hash) ?? []
  const settings = access.can('settings')
  const company = access.can('company')
  const shown = auth.status === 'signed-in' || auth.status === 'open'
  // Claude has its own part (ADR 0200): its switch, what it's doing now, and what it read, for those who see money.
  const claude = settings && access.can('money')
  const parts: AdminPart[] = !shown ? [] : settings ? ['company', 'connections', ...(claude ? (['claude'] as const) : []), 'data', ...(company ? (['use'] as const) : []), 'reports', 'status'] : company ? ['company', 'data', 'use'] : []
  const [part, pick] = useTab({ parts: parts.length ? parts : (['company'] as AdminPart[]), asked, remember: 'sh.adminPart', address: (p) => `#admin/${p}` })

  // Company's settings as a list of sections that each open (audit of 3 December 2026, U7; ADR 0240), in the order the cards stood in
  // and grouped by what they're about. Each is shown to whoever its card was: the office's, money's for the prices, the directors'.
  const money = settings && access.can('money')
  const onOff = (on: boolean) => (on ? 'On' : 'Off')
  const maybe = (show: boolean, s: SectionOf) => (show ? [s] : [])
  const companyGroups: SectionGroup[] = [
    {
      key: 'company',
      label: 'The company',
      sections: [
        ...maybe(settings, { key: 'office', label: 'Office details', about: 'The phone and email on every freelancer\'s page', body: <OfficeCard office={view.office} /> }),
        ...maybe(settings, { key: 'details', label: 'Company details', about: 'Names, numbers and addresses along the foot of every quote', body: <CompanyCard office={view.office} /> }),
        ...maybe(settings, { key: 'logo', label: 'Logo', about: 'Heads every quote and prints on every label', body: <LogoCard office={view.office} /> }),
        ...maybe(settings, { key: 'warehouse', label: 'Warehouse', about: 'Where the vans leave from, on the map', body: <WarehouseCard trackers={view.trackers} /> }),
      ],
    },
    {
      key: 'quotes',
      label: 'Quotes and prices',
      sections: [
        ...maybe(money, { key: 'quotes', label: 'Printed quotes', about: 'The next number, terms and bank details', body: <QuotingCard money={view.money} /> }),
        ...maybe(money, { key: 'travel', label: 'Travel and subsistence', about: 'Fuel, per diems and rooms a quote works out', body: <TravelCard money={view.money} /> }),
        ...maybe(money, { key: 'delivery', label: 'Delivery and collection', about: 'What a van\'s trip is charged at', body: <DeliveryCard money={view.money} /> }),
        ...maybe(money, { key: 'days', label: 'Travel and warehouse days', about: 'The share of a day rate they pay', body: <ReducedDaysCard money={view.money} /> }),
        ...maybe(money, { key: 'own-kit', label: 'Own kit in the margin', about: 'What our own kit costs to run', body: <OwnKitCard money={view.money} /> }),
        ...maybe(money, { key: 'margin', label: 'Margin target', about: 'What a product should make a day', body: <MarginTargetCard money={view.money} /> }),
        ...maybe(money, {
          key: 'online',
          label: 'Quotes accepted online',
          about: 'Clients accept from the quote\'s own link',
          state: onOff(!!view.money.quoting.acceptOnline),
          body: <OnlineCard money={view.money} />,
        }),
      ],
    },
    {
      key: 'stock',
      label: 'Stock',
      sections: [...maybe(settings, { key: 'labels', label: 'Labels', about: 'The colours cable labels print in', body: <LabelsCard office={view.office} /> })],
    },
    {
      key: 'crew',
      label: 'Crew',
      sections: [
        ...maybe(settings, {
          key: 'messages',
          label: 'Messages to crew',
          about: 'Offers and call sheets open a message to send',
          state: onOff(view.office.promptMessages),
          body: <MessagesCard office={view.office} />,
        }),
        ...maybe(settings, {
          key: 'links',
          label: 'Freelancers\' links',
          about: 'A new phone is asked for an emailed code',
          state: onOff(view.office.checkLinks),
          body: <LinksCard office={view.office} />,
        }),
        ...maybe(settings, {
          key: 'crew-sign-in',
          label: 'Freelancers signing in',
          about: 'To their own page, with an emailed code',
          state: onOff(view.office.crewSignIn),
          body: <CrewSignInCard office={view.office} />,
        }),
        ...maybe(settings, {
          key: 'applications',
          label: 'Applications to join',
          about: 'A page anyone can open to apply',
          state: onOff(view.office.takeApplications),
          body: <ApplicationsCard office={view.office} />,
        }),
        ...maybe(settings, {
          key: 'timesheets',
          label: 'Timesheets',
          about: 'Crew send their days from their own link',
          state: onOff(view.office.useTimesheets),
          body: <TimesheetsUseCard office={view.office} />,
        }),
      ],
    },
    {
      key: 'todo',
      label: 'To do',
      sections: [...maybe(settings, { key: 'times', label: 'How long tasks take', about: 'The usual time for each kind of task', body: <TaskTimesCard office={view.office} learnt={view.moves.learntPick()} /> }), ...maybe(settings, { key: 'day', label: 'The working day', about: 'The hours each person has for tasks', body: <WorkDayCard office={view.office} staff={view.leave.staff} /> })],
    },
    {
      key: 'sees',
      label: 'Who sees what',
      sections: [
        ...maybe(company && !access.rolesOff, {
          key: 'heads',
          label: 'What heads of department see',
          about: 'Crew rates and timesheet amounts',
          state: onOff(view.office.headsSeeRates),
          body: <ReadingCard office={view.office} />,
        }),
        // The leaderboard (ADR 0227): the directors' to turn off for everyone.
        ...maybe(company, { key: 'leaderboard', label: 'Leaderboard', about: 'Trophies counted up for everyone to see', body: <LeaderboardCard /> }),
      ],
    },
  ]
  const open = part === 'company' ? sectionAsked(companyGroups, section) : undefined
  // On a phone a section is a page of its own (ADR 0240, decision 6), so the page's title is the section's, as the tab's name and
  // the bar's trail already were (audit of 1 January 2027). On a desk it stands beside the list of them, on the page called Admin.
  const desk = useDesk()
  const own = open && !desk ? open.label : undefined

  return (
    <div className="app account">
      {/* A section open under Company is a step further down: on a phone the bar's way up goes back to the list of them. */}
      <Top
        view={view}
        title="Admin"
        up={open ? { steps: [MENU, ADMIN, { href: '#admin/company', label: 'Company', up: 'All of Company' }], here: open.label } : { steps: [MENU], here: 'Admin' }}
        heading={own ?? 'Admin'}
      />

      {auth.status === 'open' && auth.passcode && (
        <section className="card">
          <h2>Demo copy</h2>
          <p>
            This copy is locked with a shared passcode instead of Google sign-in, so anyone who has the passcode can use it. Keep to made-up jobs and
            people here.
          </p>
        </section>
      )}

      {auth.status === 'open' && !auth.passcode && (
        <section className="card attention">
          <h2>Sign-in is off</h2>
          <p>
            Anyone with this app's address can use it, so keep to made-up jobs and people for now. Sign-in with Google switches on once it is set up
            on the server.
          </p>
        </section>
      )}

      {auth.status === 'unknown' && (
        <section className="card">
          <h2>Not checked yet</h2>
          <p>This device hasn't reached the server yet to find out who it's signed in as.</p>
        </section>
      )}

      {/* Settings are for the office and directors, and the data's own switches for directors (ADR 0034); a role without them doesn't see them. */}
      {parts.length > 0 && (
        <>
          <Tabs label="Parts of Admin" id="admin" parts={parts} labels={ADMIN_LABELS} current={part} onPick={pick} />
          <TabPanel id="admin" current={part}>
            {part === 'company' && <Sections label="Company settings" base="#admin/company" groups={companyGroups} asked={section} />}
            {part === 'connections' && (
              <>
                <CalendarCard view={view} available={auth.status === 'signed-in'} />
                {access.can('money') && <MailboxCard money={view.money} people={view.crew.people} />}
                {settings && <WhatsAppCard office={view.office} />}
                {settings && <PushCard office={view.office} />}
                {settings && <CallsCard office={view.office} />}
                {access.can('money') && <CurrentRmsCard />}
                {access.can('money') && <RmsPricesCard view={view} canRead={settings} />}
                {access.can('jobs') && <RmsMembersCard view={view} canRead={settings} />}
                {settings && <TrackersCard view={view} />}
                {settings && <LabelPrinterCard />}
                {settings && <PtouchRelayCard />}
                {/* Links that let other apps open venues' 3D plans (ADR 0314): the directors', as they let someone in. */}
                {company && <VenueFeedCard />}
                {/* Who holds a company email address (ADR 0221): the directors', as everything about who can get in is. */}
                {company && <CompanyAccountsCard />}
                {/* Staff signing in with their own Google account (ADR 0226): the directors', for the same reason. */}
                {company && auth.status === 'signed-in' && <OutsideSignInsCard />}
              </>
            )}
            {part === 'claude' && claude && (
              <>
                <AssistantCard office={view.office} />
                <ClaudeLogCard view={view} />
              </>
            )}
            {part === 'data' && (
              <>
                {settings && <BackupsCard />}
                {settings && <ExportCard />}
                {settings && <ListsCard calendar={access.can('jobs')} />}
                {access.can('stock') && <ValuesFromListCard view={view} />}
                {/* Products typed in twice (ADR 0231): combining moves jobs, quotes and prices too, so it's the office's and directors'. */}
                {settings && <SameProductsCard view={view} />}
                {/* Many decisions about the stock list at once, from a sheet (ADR 0340): combining among them, so the same people. */}
                {settings && access.can('stock') && <StockChangesCard view={view} />}
                {company && <DataCard view={view} />}
              </>
            )}
            {/* How the app is used (ADRs 0215 and 0216): the directors' alone, as the record is. */}
            {part === 'use' && company && <UsePanel office={view.office} />}
            {/* Bugs and ideas about the app, from freelancers' own pages (ADR 0317). */}
            {part === 'reports' && settings && <ReportsCard view={view} />}
            {part === 'status' && <StatusPanel />}
          </TabPanel>
        </>
      )}

      <ChangesCard />
    </div>
  )
}
