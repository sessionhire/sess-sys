import type { CommandArgs, Mutation } from '../commands.ts'
import { DEFAULT_CABLE_COLOURS, type CableColourStep } from '../cable-colours.ts'
import { USUAL_WORK_DAY, type TaskTimes, type WorkDay } from '../task-times.ts'
import { PUSH_SETTING_ID, USE_SETTING_ID, APPLICATIONS_SETTING_ID, ASSISTANT_SETTING_ID, CABLES_SETTING_ID, TODO_SETTING_ID, LINKS_SETTING_ID, LOGO_SETTING_ID, WHATSAPP_SETTING_ID, type WhatsAppMode, MESSAGES_SETTING_ID, OFFICE_NAME, OFFICE_SETTING_ID, READING_SETTING_ID, TIMESHEETS_SETTING_ID, type Setting, type SettingEntities } from '../office.ts'

/**
 * The office's details on a device: what the server has said, with this
 * device's own waiting change laid over it, as for the crew.
 */

export interface OfficeView {
  details: Setting | undefined
  /** Changed on this device and not yet on the server. */
  pending: boolean
  /** A director lets heads of department see crew rates (ADR 0046); off unless said. */
  headsSeeRates: boolean
  /** That choice changed on this device and not yet on the server. */
  headsPending: boolean
  /** The app prompts messages to crew (ADR 0048): Offer, Send, Tell and Ask open a WhatsApp, text or email. Off unless the office said. */
  promptMessages: boolean
  /** That choice changed on this device and not yet on the server. */
  messagesPending: boolean
  /** The company uses timesheets (ADR 0090): the Timesheets page, its counts and the freelancers' own. Off unless the office said. */
  useTimesheets: boolean
  /** That choice changed on this device and not yet on the server. */
  timesheetsPending: boolean
  /** Bookings that started before this day aren't asked for a timesheet (ADR 0110); null when none is set. */
  timesheetsFrom: string | null
  /** Claude is offered inside the app (ADR 0096). Off unless the office said. */
  useAssistant: boolean
  /** That choice changed on this device and not yet on the server. */
  assistantPending: boolean
  /** Freelancers' links ask for a code on a new phone, and a lost one can be emailed (ADR 0114). Off unless the office said. */
  checkLinks: boolean
  /** That choice changed on this device and not yet on the server. */
  linksPending: boolean
  /** Freelancers can sign in to their own page with an emailed code (ADR 0312). Off unless the office said. */
  crewSignIn: boolean
  /** That choice changed on this device and not yet on the server. */
  crewSignInPending: boolean
  /** Offers go on WhatsApp by themselves (ADR 0125): off, to the test numbers only, or on. Off unless the office said. */
  whatsapp: WhatsAppMode
  /** The numbers WhatsApp goes to in test mode, as typed. */
  whatsappTestTo: readonly string[]
  /** That choice changed on this device and not yet on the server. */
  whatsappPending: boolean
  /** The colour each cable length takes (ADR 0106): the company's list, or the default until one is saved. */
  cableColours: readonly CableColourStep[]
  /** The Brother cable-label printer's address on the warehouse Wi-Fi, for every phone; empty until someone types it. */
  ptouchAddress: string
  /** That list changed on this device and not yet on the server. */
  cablesPending: boolean
  /** The usual minutes for each kind of task the office changed (ADR 0288); the rest take the app's own. */
  taskTimes: TaskTimes
  taskTimesPending: boolean
  /** The working day tasks are planned against (ADR 0289). */
  workDay: WorkDay
  workDayPending: boolean
  /** When the company's logo was put up (ADR 0106), which makes its address; none until there is one. */
  logo: { at: string } | null
  /** Whether labels print the logo in pure black and white (ADR 0163). */
  logoBlackWhite: boolean
  /** That choice changed on this device and not yet on the server. */
  logoPending: boolean
  /** The public Apply page takes applications to join the crew (ADR 0190). Off unless the office said. */
  takeApplications: boolean
  emailApplicants: boolean
  /** PPS numbers are asked for with payment details (ADR 0193). */
  askPpsn: boolean
  /** That choice changed on this device and not yet on the server. */
  applicationsPending: boolean
  /** The screens people open are recorded (ADR 0215). On unless a director said not. */
  recordUse: boolean
  /** That choice changed on this device and not yet on the server. */
  usePending: boolean
  /** The iPhone app is sent a notification when a job's stage is given to someone (ADR 0267). Off unless the office said. */
  phonePush: boolean
  /** That choice changed on this device and not yet on the server. */
  pushPending: boolean
  /** Everyone booked is sent their call two hours before it (ADR 0345). Off unless the office said. */
  dayCards: boolean
  /** That choice changed on this device and not yet on the server. */
  dayCardsPending: boolean
}

type Tables = { [E in keyof SettingEntities]: Record<string, SettingEntities[E]> }

export function officeView(entities: Partial<Tables>, outbox: readonly (Mutation & { appliedSeq?: number })[], cursor: number, today?: string): OfficeView {
  // Snapshots saved before settings existed have no table for them.
  let details = entities.setting?.[OFFICE_SETTING_ID]
  let pending = false
  let headsSeeRates = entities.setting?.[READING_SETTING_ID]?.headsSeeRates === true
  let headsPending = false
  let promptMessages = entities.setting?.[MESSAGES_SETTING_ID]?.promptMessages === true
  let messagesPending = false
  let useTimesheets = entities.setting?.[TIMESHEETS_SETTING_ID]?.useTimesheets === true
  let timesheetsPending = false
  let timesheetsFrom = entities.setting?.[TIMESHEETS_SETTING_ID]?.timesheetsFrom ?? null
  let useAssistant = entities.setting?.[ASSISTANT_SETTING_ID]?.useAssistant === true
  let assistantPending = false
  let checkLinks = entities.setting?.[LINKS_SETTING_ID]?.checkLinks === true
  let linksPending = false
  let crewSignIn = entities.setting?.[LINKS_SETTING_ID]?.crewSignIn === true
  let crewSignInPending = false
  let whatsapp: WhatsAppMode = entities.setting?.[WHATSAPP_SETTING_ID]?.whatsapp ?? 'off'
  let whatsappTestTo: readonly string[] = entities.setting?.[WHATSAPP_SETTING_ID]?.whatsappTestTo ?? []
  let whatsappPending = false
  let cableColours: readonly CableColourStep[] = entities.setting?.[CABLES_SETTING_ID]?.cableColours ?? DEFAULT_CABLE_COLOURS
  let cablesPending = false
  let taskTimes: TaskTimes = (entities.setting?.[TODO_SETTING_ID]?.taskTimes as TaskTimes | undefined) ?? {}
  let taskTimesPending = false
  let workDay: WorkDay = entities.setting?.[TODO_SETTING_ID]?.workDay ?? USUAL_WORK_DAY
  let workDayPending = false
  let ptouchAddress: string = entities.setting?.[CABLES_SETTING_ID]?.ptouchAddress ?? ''
  const logo = entities.setting?.[LOGO_SETTING_ID]?.logo ?? null
  let logoBlackWhite = entities.setting?.[LOGO_SETTING_ID]?.logoBlackWhite === true
  let logoPending = false
  let takeApplications = entities.setting?.[APPLICATIONS_SETTING_ID]?.takeApplications === true
  let emailApplicants = entities.setting?.[APPLICATIONS_SETTING_ID]?.emailApplicants === true
  let askPpsn = entities.setting?.[APPLICATIONS_SETTING_ID]?.noPpsn !== true
  let applicationsPending = false
  let recordUse = entities.setting?.[USE_SETTING_ID]?.noUseRecord !== true
  let usePending = false
  let phonePush = entities.setting?.[PUSH_SETTING_ID]?.phonePush === true
  let pushPending = false
  let dayCards = entities.setting?.[PUSH_SETTING_ID]?.dayCards === true
  let dayCardsPending = false
  for (const m of outbox) {
    if (m.appliedSeq !== undefined && m.appliedSeq <= cursor) continue
    if (m.name === 'reading.heads') {
      headsSeeRates = (m.args as CommandArgs<'reading.heads'>).rates
      headsPending = true
    }
    if (m.name === 'messages.prompt') {
      promptMessages = (m.args as CommandArgs<'messages.prompt'>).on
      messagesPending = true
    }
    if (m.name === 'timesheets.use') {
      const args = m.args as CommandArgs<'timesheets.use'>
      // As the server sets it: the day given, or today when they go on, or the day already set.
      timesheetsFrom = args.from ?? (useTimesheets && timesheetsFrom ? timesheetsFrom : args.on ? (today ?? timesheetsFrom) : timesheetsFrom)
      useTimesheets = args.on
      timesheetsPending = true
    }
    if (m.name === 'assistant.use') {
      useAssistant = (m.args as CommandArgs<'assistant.use'>).on
      assistantPending = true
    }
    if (m.name === 'links.check') {
      checkLinks = (m.args as CommandArgs<'links.check'>).on
      linksPending = true
    }
    if (m.name === 'links.signIn') {
      crewSignIn = (m.args as CommandArgs<'links.signIn'>).on
      crewSignInPending = true
    }
    if (m.name === 'whatsapp.use') {
      const a = m.args as CommandArgs<'whatsapp.use'>
      whatsapp = a.mode
      whatsappTestTo = a.testTo
      whatsappPending = true
    }
    if (m.name === 'applications.use') {
      takeApplications = (m.args as CommandArgs<'applications.use'>).on
      applicationsPending = true
    }
    if (m.name === 'applications.email') {
      emailApplicants = (m.args as CommandArgs<'applications.email'>).on
      applicationsPending = true
    }
    if (m.name === 'applications.ppsn') {
      askPpsn = (m.args as CommandArgs<'applications.ppsn'>).on
      applicationsPending = true
    }
    if (m.name === 'push.use') {
      phonePush = (m.args as CommandArgs<'push.use'>).on
      pushPending = true
    }
    if (m.name === 'push.dayCards') {
      dayCards = (m.args as CommandArgs<'push.dayCards'>).on
      dayCardsPending = true
    }
    if (m.name === 'use.record') {
      recordUse = (m.args as CommandArgs<'use.record'>).on
      usePending = true
    }
    if (m.name === 'logo.blackWhite') {
      logoBlackWhite = (m.args as CommandArgs<'logo.blackWhite'>).on
      logoPending = true
    }
    if (m.name === 'cables.colours') {
      cableColours = (m.args as CommandArgs<'cables.colours'>).colours
      cablesPending = true
    }
    if (m.name === 'todo.times') {
      taskTimes = (m.args as CommandArgs<'todo.times'>).times as TaskTimes
      taskTimesPending = true
    }
    if (m.name === 'todo.hours') {
      workDay = m.args as CommandArgs<'todo.hours'>
      workDayPending = true
    }
    if (m.name === 'cables.printer') ptouchAddress = (m.args as CommandArgs<'cables.printer'>).address.trim()
    if (m.name === 'company.details') {
      // As the server keeps them: trimmed, and an empty one not said; the office's row made with its usual name if there's none.
      const a = m.args as CommandArgs<'company.details'>
      const next: Setting = { id: OFFICE_SETTING_ID, name: OFFICE_NAME, phone: null, email: null, ...details }
      for (const k of ['tradingName', 'legalName', 'croNumber', 'registeredAddress', 'directors', 'vatNumber', 'address'] as const) {
        const v = a[k]?.trim()
        if (v) next[k] = v
        else delete next[k]
      }
      details = next
      pending = true
      continue
    }
    if (m.name !== 'office.update') continue
    // Laid over what's known, so a change that doesn't say the VAT number or address keeps them, as the server does.
    const args = m.args as CommandArgs<'office.update'>
    details = { ...details, id: OFFICE_SETTING_ID, ...args }
    if (args.vatNumber === null || args.vatNumber === '') delete details.vatNumber
    if (args.address === null || args.address === '') delete details.address
    pending = true
  }
  return { taskTimes, taskTimesPending, workDay, workDayPending, details, pending, headsSeeRates, headsPending, promptMessages, messagesPending, useTimesheets, timesheetsPending, timesheetsFrom, useAssistant, assistantPending, checkLinks, linksPending, crewSignIn, crewSignInPending, whatsapp, whatsappTestTo, whatsappPending, cableColours, cablesPending, ptouchAddress, logo, logoBlackWhite, logoPending, takeApplications, emailApplicants, askPpsn, applicationsPending, recordUse, usePending, phonePush, pushPending, dayCards, dayCardsPending }
}
