import { CALENDAR_ENTITY_NAMES, type CalendarEntities } from './calendar.ts'
import { COUNT_ENTITY_NAMES, type CountEntities } from './counts.ts'
import { CREW_ENTITY_NAMES, type CrewEntities } from './crew.ts'
import { DOCUMENT_ENTITY_NAMES, type DocumentEntities } from './documents.ts'
import { ERASURE_ENTITY_NAMES, type ErasureEntities } from './erasure.ts'
import { FAULT_ENTITY_NAMES, type FaultEntities } from './faults.ts'
import { INSPECTION_ENTITY_NAMES, type InspectionEntities } from './inspections.ts'
import { JOB_ENTITY_NAMES, type JobEntities } from './jobs.ts'
import { KIT_ENTITY_NAMES, type KitEntities } from './kit.ts'
import { NOTES_KIT_ENTITY_NAMES, type NotesKitEntities } from './kit-notes.ts'
import { LABEL_ENTITY_NAMES, type LabelEntities } from './labels.ts'
import { LATE_ENTITY_NAMES, type LateEntities } from './late.ts'
import { LEAVE_ENTITY_NAMES, type LeaveEntities } from './leave.ts'
import { MOVE_ENTITY_NAMES, type MoveEntities } from './moves.ts'
import { SETTING_ENTITY_NAMES, type SettingEntities } from './office.ts'
import { STOCK_ENTITY_NAMES, type StockEntities } from './stock.ts'
import { TIMESHEET_ENTITY_NAMES, type TimesheetEntities } from './timesheets.ts'
import { ATTACHMENT_ENTITY_NAMES, type AttachmentEntities } from './attachments.ts'
import { VENUE_LAYOUT_ENTITY_NAMES, type VenueLayoutEntities } from './venue-layout.ts'
import { VENUE_SIGHT_ENTITY_NAMES, type VenueSightEntities } from './venue-sights.ts'
import { VENUE_MARK_ENTITY_NAMES, type VenueMarkEntities } from './venue-marks.ts'
import { QUOTE_ENTITY_NAMES, type QuoteEntities } from './quotes.ts'
import { OWN_CALENDAR_ENTITY_NAMES, type OwnCalendarEntities } from './own-calendar.ts'
import { VEHICLE_ENTITY_NAMES, type VehicleEntities } from './vehicles.ts'
import { VEHICLE_PAPER_ENTITY_NAMES, type VehiclePaperEntities } from './vehicle-papers.ts'
import { STEP_ENTITY_NAMES, type StepEntities } from './steps.ts'
import { RACK_ENTITY_NAMES, type RackEntities } from './racks.ts'
import { PURCHASE_ENTITY_NAMES, type PurchaseEntities } from './purchases.ts'
import { APPLICATION_ENTITY_NAMES, type ApplicationEntities } from './applications.ts'
import { TRACKER_ENTITY_NAMES, type TrackerEntities } from './trackers.ts'
import { JOB_PHOTO_ENTITY_NAMES, type JobPhotoEntities } from './job-photos.ts'
import { SUPPLIER_ENTITY_NAMES, type SupplierEntities } from './suppliers.ts'
import { FLY_SHEET_ENTITY_NAMES, type FlySheetEntities } from './fly-sheet.ts'
import { DEBRIEF_ENTITY_NAMES, type DebriefEntities } from './debriefs.ts'
import { TASK_ENTITY_NAMES, type TaskEntities } from './tasks.ts'
import { SITE_TIME_ENTITY_NAMES, type SiteTimeEntities } from './site-times.ts'
import { LOAD_OUT_ENTITY_NAMES, type LoadOutEntities } from './load-outs.ts'
import { CONSUMABLE_ENTITY_NAMES, type ConsumableEntities } from './consumables.ts'
import { SUBHIRE_ENTITY_NAMES, type SubhireEntities } from './subhire.ts'

/** Every record a device keeps, by the name the change feed gives it, gathered from each module. */
export interface Entities
  extends CrewEntities,
    JobEntities,
    CalendarEntities,
    StockEntities,
    KitEntities,
    NotesKitEntities,
    LabelEntities,
    MoveEntities,
    FaultEntities,
    InspectionEntities,
    TimesheetEntities,
    SettingEntities,
    LeaveEntities,
    LateEntities,
    ErasureEntities,
    DocumentEntities,
    CountEntities,
    AttachmentEntities,
    VenueMarkEntities,
    VenueLayoutEntities,
    VenueSightEntities,
    QuoteEntities,
    OwnCalendarEntities,
    VehicleEntities,
    VehiclePaperEntities,
    StepEntities,
    RackEntities,
    PurchaseEntities,
    ApplicationEntities,
    TrackerEntities,
    JobPhotoEntities,
    SupplierEntities,
    DebriefEntities,
    TaskEntities,
    SiteTimeEntities,
    LoadOutEntities,
    FlySheetEntities,
    ConsumableEntities,
    SubhireEntities {}
export type EntityName = keyof Entities
export const ENTITY_NAMES: readonly EntityName[] = [
  ...CREW_ENTITY_NAMES,
  ...JOB_ENTITY_NAMES,
  ...CALENDAR_ENTITY_NAMES,
  ...STOCK_ENTITY_NAMES,
  ...KIT_ENTITY_NAMES,
  ...NOTES_KIT_ENTITY_NAMES,
  ...LABEL_ENTITY_NAMES,
  ...MOVE_ENTITY_NAMES,
  ...FAULT_ENTITY_NAMES,
  ...INSPECTION_ENTITY_NAMES,
  ...TIMESHEET_ENTITY_NAMES,
  ...SETTING_ENTITY_NAMES,
  ...LEAVE_ENTITY_NAMES,
  ...LATE_ENTITY_NAMES,
  ...ERASURE_ENTITY_NAMES,
  ...DOCUMENT_ENTITY_NAMES,
  ...COUNT_ENTITY_NAMES,
  ...ATTACHMENT_ENTITY_NAMES,
  ...VENUE_MARK_ENTITY_NAMES,
  ...VENUE_LAYOUT_ENTITY_NAMES,
  ...VENUE_SIGHT_ENTITY_NAMES,
  ...QUOTE_ENTITY_NAMES,
  ...OWN_CALENDAR_ENTITY_NAMES,
  ...VEHICLE_ENTITY_NAMES,
  ...VEHICLE_PAPER_ENTITY_NAMES,
  ...STEP_ENTITY_NAMES,
  ...RACK_ENTITY_NAMES,
  ...PURCHASE_ENTITY_NAMES,
  ...APPLICATION_ENTITY_NAMES,
  ...TRACKER_ENTITY_NAMES,
  ...JOB_PHOTO_ENTITY_NAMES,
  ...SUPPLIER_ENTITY_NAMES,
  ...DEBRIEF_ENTITY_NAMES,
  ...TASK_ENTITY_NAMES,
  ...SITE_TIME_ENTITY_NAMES,
  ...LOAD_OUT_ENTITY_NAMES,
  ...FLY_SHEET_ENTITY_NAMES,
  ...CONSUMABLE_ENTITY_NAMES,
  ...SUBHIRE_ENTITY_NAMES,
]
