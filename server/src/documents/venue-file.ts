/**
 * A venue's 3D plan as it's kept (ADRs 0311, 0334): JSON for a drawing, and for a model the GLB it is, with the venue's
 * settings among what the GLB says about itself. The app and the other apps read either with the same code
 * (web/src/venue/file.ts); this is the little the server needs, which never looks at the building itself.
 */

const FORMAT = 'letissier/venue'
const JSON_CHUNK = 0x4e4f534a

export interface PlanInFile {
  id: string
  name?: string
  kind?: string
  fileName?: string
  metresPerUnit?: number
  origin?: [number, number]
  zUp?: boolean
  layers?: { name: string; use?: string }[]
}
export interface VenueFile {
  format?: string
  version?: number
  venue: PlanInFile
  plan?: { name: string }[]
  glb?: string
}

export const isGlb = (file: Buffer): boolean => file.toString('latin1', 0, 4) === 'glTF'

type Said = { asset?: { extras?: Record<string, { version: number; venue: PlanInFile } | undefined> } }

function headOf(glb: Buffer): { said: Said; end: number } {
  const length = glb.length >= 20 ? glb.readUInt32LE(12) : 0
  if (glb.length < 20 + length || glb.readUInt32LE(16) !== JSON_CHUNK) throw new Error('That GLB is damaged.')
  return { said: JSON.parse(glb.toString('utf8', 20, 20 + length)) as Said, end: 20 + length }
}

/** Whether a GLB says which venue it is, and where that is among its own words. */
export function saysItsVenue(glb: Buffer): boolean {
  try {
    return typeof headOf(glb).said.asset?.extras?.[FORMAT]?.venue?.id === 'string'
  } catch {
    return false
  }
}

/** The venue file's settings: which drawing it is, its size and its layers. */
export function settingsOf(file: Buffer): PlanInFile {
  return isGlb(file) ? headOf(file).said.asset!.extras![FORMAT]!.venue : (JSON.parse(file.toString('utf8')) as VenueFile).venue
}

/** The same file with its settings changed, and the building byte for byte as it was. */
export function withSettings(file: Buffer, venue: PlanInFile): Buffer {
  if (!isGlb(file)) return Buffer.from(JSON.stringify({ ...(JSON.parse(file.toString('utf8')) as VenueFile), venue }))
  const { said, end } = headOf(file)
  said.asset!.extras![FORMAT] = { ...said.asset!.extras![FORMAT]!, venue }
  const words = Buffer.from(JSON.stringify(said))
  const padded = Math.ceil(words.length / 4) * 4
  const head = Buffer.alloc(20 + padded, 0x20)
  const rest = file.subarray(end)
  head.write('glTF', 0, 'latin1')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(head.length + rest.length, 8)
  head.writeUInt32LE(padded, 12)
  head.writeUInt32LE(JSON_CHUNK, 16)
  words.copy(head, 20)
  return Buffer.concat([head, rest])
}

/** The venue file as JSON, whichever way it's kept: for an app that was made before a model was kept as itself. */
export function asJson(file: Buffer): Buffer {
  if (!isGlb(file)) return file
  const { version, venue } = headOf(file).said.asset!.extras![FORMAT]!
  return Buffer.from(JSON.stringify({ format: FORMAT, version, venue, glb: file.toString('base64') }))
}

