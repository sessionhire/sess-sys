import { z } from 'zod'
import { attachmentLink } from './attachments.ts'
import { day } from './day.ts'
import type { StoredFileInfo } from './documents.ts'
import { needed, text } from './plain.ts'
import { CHECK_KINDS, checkLabel, type CheckKind, type VehicleKind } from './vehicles.ts'

/**
 * What a vehicle carries besides its checks (ADR 0353): its documents (the
 * insurance certificate, the CVRT, a receipt for a service) and its faults.
 * Each vehicle has a page of its own on the web, behind the QR code printed
 * and put inside it, where whoever has the vehicle opens its documents,
 * sends photos of new ones and logs a fault, with no sign-in: most of the
 * people who drive one are freelancers.
 *
 * What comes from that page waits for whoever keeps the vehicles to check
 * it: a receipt has prices on it, and a photo can be of the wrong thing. A
 * document shows on the page only once they say so.
 */

const id = z.string().min(1).max(64)

/** What a vehicle's document is: one for each check, then the rest, in the order they're offered. */
export const VEHICLE_DOCUMENT_KINDS = ['insurance', 'test', 'tax', 'registration', 'tacho', 'service', 'receipt', 'other'] as const
export type VehicleDocumentKind = (typeof VEHICLE_DOCUMENT_KINDS)[number]

/** "CVRT" (or "NCT" on a car), "Insurance", "Service": a check's document goes by the check's own name. */
export function vehicleDocumentLabel(kind: VehicleDocumentKind, vehicle: VehicleKind): string {
  switch (kind) {
    case 'registration':
      return 'Registration'
    case 'receipt':
      return 'Receipt'
    case 'other':
      return 'Something else'
    default:
      return checkLabel(kind, vehicle)
  }
}

/** The title each kind starts with, which can be changed; one for something else is typed. */
export function vehicleDocumentTitle(kind: VehicleDocumentKind, vehicle: VehicleKind): string {
  switch (kind) {
    case 'insurance':
      return 'Insurance certificate'
    case 'test':
      return `${checkLabel('test', vehicle)} certificate`
    case 'registration':
      return 'Registration certificate'
    case 'service':
      return 'Service record'
    case 'other':
      return ''
    default:
      return vehicleDocumentLabel(kind, vehicle)
  }
}

/** The check a document is for, whose day it can move on, or none for a receipt and the rest. */
export const checkOfDocument = (kind: VehicleDocumentKind): CheckKind | undefined => ((CHECK_KINDS as readonly string[]).includes(kind) ? (kind as CheckKind) : undefined)

/** Kept in the vehicle from the start: what someone stopped on the road is asked for. A receipt never is, as it has prices on it. */
export const showsInVehicle = (kind: VehicleDocumentKind) => kind !== 'receipt' && kind !== 'service' && kind !== 'other'

export const vehicleDocumentDetails = z.object({
  id,
  vehicleId: id,
  kind: z.enum(VEHICLE_DOCUMENT_KINDS),
  title: needed(100, 'The title', 'What the document is'),
  link: attachmentLink.nullable(),
  /** On the page the vehicle's QR code opens, for whoever has the vehicle. */
  shown: z.boolean(),
  /** The day it runs out, when saving it should move the vehicle's check on to that day. */
  runsOut: day.optional(),
})
export type VehicleDocumentDetails = z.infer<typeof vehicleDocumentDetails>

export interface VehicleDocument extends Omit<VehicleDocumentDetails, 'runsOut'> {
  file: StoredFileInfo | null
  /** Who sent it from the vehicle's page, as they typed it; empty when it was added in the app. */
  sender: string
  /** When whoever keeps the vehicles checked it; null while it waits. One added in the app needs no check. */
  checkedAt: string | null
  addedAt: string
}

/** Sent from the vehicle's page and not looked at yet. */
export const toCheck = (d: Pick<VehicleDocument, 'checkedAt'>) => d.checkedAt === null

export const vehicleFaultReport = z.object({
  id,
  vehicleId: id,
  note: needed(1500, 'What is wrong', 'What is wrong'),
  /** False: whoever reported it says it shouldn't be driven. */
  safe: z.boolean(),
  /** Who reported it, by name. */
  reporter: text(100, 'The name'),
})
export type VehicleFaultReport = z.infer<typeof vehicleFaultReport>

export interface VehicleFault extends VehicleFaultReport {
  at: string
  /** Photos of it, as one PDF. */
  file: StoredFileInfo | null
  /** When it was fixed, or found to be nothing; null while it's open. */
  closedAt: string | null
  /** What was done about it. */
  repair: string
}

export interface VehiclePaperEntities {
  vehicleDocument: VehicleDocument
  vehicleFault: VehicleFault
}
export const VEHICLE_PAPER_ENTITY_NAMES = ['vehicleDocument', 'vehicleFault'] as const

export const vehiclePaperCommandSchemas = {
  /** Its details, saved whole. Saving one that came from the vehicle's page is what checks it. */
  'vehicleDocument.save': vehicleDocumentDetails,
  'vehicleDocument.remove': z.object({ id }),
  'vehicleFault.report': vehicleFaultReport,
  /** Fixed, with what was done; or open again, when it wasn't. */
  'vehicleFault.close': z.object({ id, closed: z.boolean(), repair: text(1500, 'What was done') }),
} as const

/** What the history calls a file put on a vehicle's document in the app, and what comes from the vehicle's own page. */
export const VEHICLE_DOCUMENT_FILE_ACTION = 'vehicleDocument.file'
export const VEHICLE_DOCUMENT_SENT_ACTION = 'vehicleDocument.sent'
export const VEHICLE_FAULT_SENT_ACTION = 'vehicleFault.sent'
export const VEHICLE_PAGE_ACTION = 'vehicle.newPage'

/** How many photos go in one document or fault from the page: a few pages of a report. */
export const VEHICLE_PHOTOS_AT_ONCE = 10
/** Waiting on one vehicle before its page takes no more: a code passed round can't fill the storage. */
export const MAX_WAITING = 30

/** Where a vehicle's page is, under this app's address. */
export const vehiclePagePath = (code: string) => `/v/${code}`

/** One vehicle's page, for printing its QR code. */
export interface VehiclePage {
  vehicleId: string
  url: string
}

/** The open faults first, the ones not safe to drive before the rest, then the newest. */
export const faultOrder = (a: Pick<VehicleFault, 'closedAt' | 'safe' | 'at' | 'id'>, b: Pick<VehicleFault, 'closedAt' | 'safe' | 'at' | 'id'>) =>
  Number(!!a.closedAt) - Number(!!b.closedAt) || (a.closedAt ? 0 : Number(a.safe) - Number(b.safe)) || b.at.localeCompare(a.at) || a.id.localeCompare(b.id)

/** As they're offered, then the newest. */
export const vehicleDocumentOrder = (a: Pick<VehicleDocument, 'kind' | 'addedAt' | 'id'>, b: Pick<VehicleDocument, 'kind' | 'addedAt' | 'id'>) =>
  VEHICLE_DOCUMENT_KINDS.indexOf(a.kind) - VEHICLE_DOCUMENT_KINDS.indexOf(b.kind) || b.addedAt.localeCompare(a.addedAt) || a.id.localeCompare(b.id)
