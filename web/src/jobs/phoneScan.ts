import type { PhoneScans, WayIn } from '@sh/shared'
import { inApp } from '../native.ts'

/**
 * Scanning a venue with the iPhone's own lidar (ADR 0337): the page's side of the app's VenueScan part (VenueScan.swift).
 * The phone says what it saw; it's made into a venue's plan here (scanModel.ts), on the phone.
 */

export type ScanWay = Extract<WayIn, 'rooms' | 'shape'>

/** A door the room scan measured, in metres from the middle of the plan. */
export interface FoundDoor {
  right: number
  toward: number
  width: number
  high: number
}
export interface MadeScan {
  way: ScanWay
  file: File
  doors: FoundDoor[]
  /** What was found, in words. */
  said: string
}

interface VenueScan {
  ways(): Promise<{ rooms: boolean; several: boolean; shape: boolean }>
  scan(o: { way: ScanWay }): Promise<{ cancelled?: boolean; bytes?: number; rooms?: number }>
  read(o: { at: number; length: number }): Promise<{ data: string }>
  done(): Promise<void>
}

let plugin: VenueScan | undefined
/** Handed over inside an object: a promise asks whatever it's given for its `then`, and a phone's part answers to any name. */
async function scanner(): Promise<{ phone?: VenueScan }> {
  if (!inApp()) return {}
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  return Capacitor.isPluginAvailable('VenueScan') ? { phone: (plugin ??= registerPlugin<VenueScan>('VenueScan')) } : {}
}

/** Why there's nothing to scan with here, in words for whoever is looking for it. */
export const NO_SCAN = {
  elsewhere: 'To scan it yourself, open this in the Session Hire app on an iPhone Pro.',
  old: 'This copy of the app is from before it could scan. Update Session Hire in TestFlight, then open it again.',
  lidar: 'This phone has no lidar, which scanning needs. An iPhone Pro has it, from the 12 Pro on.',
  silent: "The phone's scanner didn't answer. Close the app fully, open it again, and if it's still the same tell the office.",
} as const

/** What this phone can scan itself, and if that's nothing, why: a missing button on its own looks like a fault. */
export async function phoneScans(): Promise<{ can?: PhoneScans; why?: string }> {
  try {
    const { phone } = await scanner()
    if (!phone) {
      if (!inApp()) return { why: NO_SCAN.elsewhere }
      const { Capacitor } = await import('@capacitor/core')
      return { why: Capacitor.getPlatform() === 'ios' ? NO_SCAN.old : NO_SCAN.elsewhere }
    }
    const can = await Promise.race([phone.ways(), new Promise<undefined>((r) => setTimeout(r, 5000))])
    if (!can) return { why: NO_SCAN.silent }
    return { can, why: can.rooms || can.shape ? undefined : NO_SCAN.lidar }
  } catch {
    return { why: NO_SCAN.silent }
  }
}

const WHY: Record<string, string> = {
  camera: "The app isn't allowed to use the camera. Turn it on for Session Hire in the iPhone's Settings, then scan again.",
  unsupported: "This phone can't do this scan. It needs an iPhone Pro, or an iPad Pro.",
  busy: 'Something else is open over the app. Close it, then scan again.',
}

/** Kept to a size the phone's bridge passes in one go; a multiple of three, so each part is whole in base64. */
const PART = 1_500_000

/** Opens the scanner and gives back the plan it made, or nothing if it was cancelled. */
export async function scanVenue(way: ScanWay): Promise<MadeScan | undefined> {
  const { phone } = await scanner()
  if (!phone) throw new Error(WHY.unsupported)
  let got
  try {
    got = await phone.scan({ way })
  } catch (err) {
    throw new Error(WHY[(err as { code?: string }).code ?? ''] ?? "The scan didn't start. Try it again.")
  }
  if (got.cancelled || !got.bytes) return undefined
  const all = new Uint8Array(got.bytes)
  for (let at = 0; at < all.length; ) {
    const { data } = await phone.read({ at, length: PART })
    const part = atob(data)
    if (!part.length) throw new Error("The scan couldn't be read from the phone. Scan it again.")
    for (let i = 0; i < part.length; i++) all[at + i] = part.charCodeAt(i)
    at += part.length
  }
  const { fromRooms, fromShape } = await import('./scanModel.ts')
  const made = way === 'rooms' ? fromRooms(JSON.parse(new TextDecoder().decode(all)), crypto.randomUUID()) : fromShape(all.buffer)
  // Only now it's whole here does the phone let go of it.
  void phone.done().catch(() => undefined)
  const { file, ...rest } = made
  return { way, ...rest, file: new File([file], way === 'rooms' ? 'Rooms scan.glb' : 'Shape scan.glb', { type: 'model/gltf-binary' }) }
}
