import { closeGlb, openGlb, type Json } from '../venue/file.ts'

/**
 * A building's model made small to send and to keep (ADR 0334): its shapes packed with meshopt, which every app here
 * opens (web/src/venue/draw.ts), and most others do. Corners are kept to 18 bits, about half a millimetre in a hall
 * 100 m long; all else is as it was. Photographs are left alone: they're packed already.
 */

const NAME = 'EXT_meshopt_compression'
const WIDE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const FLOAT = 5126
const CORNER_BITS = 18

/** Compressed some other way already, or with a part this doesn't know: left as it is. */
const leaves = (json: Json) => ((json.extensionsUsed ?? []) as string[]).some((e) => /meshopt|draco|gpu_instancing/i.test(e)) || (json.buffers?.length ?? 0) !== 1

export async function squeeze(glb: ArrayBuffer): Promise<ArrayBuffer> {
  const { json, bin } = openGlb(glb)
  if (leaves(json)) return glb
  const { MeshoptEncoder } = await import('meshoptimizer/encoder')
  await MeshoptEncoder.ready

  const accessors: Json[] = json.accessors ?? []
  const views: Json[] = json.bufferViews ?? []
  // What each part of the file is read as: a list of triangles, or something of every corner.
  const triangles = new Set<number>()
  const lists = new Set<number>()
  const corners = new Set<number>()
  const attributes = new Set<number>()
  for (const mesh of (json.meshes ?? []) as Json[])
    for (const p of mesh.primitives as Json[]) {
      if (p.indices !== undefined) ((p.mode ?? 4) === 4 ? triangles : lists).add(p.indices as number)
      for (const [what, a] of Object.entries(p.attributes as Record<string, number>)) (what === 'POSITION' ? corners : attributes).add(a)
    }
  const readBy = new Map<number, number[]>()
  accessors.forEach((a, i) => {
    if (a.bufferView === undefined) return
    readBy.set(a.bufferView as number, [...(readBy.get(a.bufferView as number) ?? []), i])
  })

  const chunks: Uint8Array[] = []
  let length = 0
  const put = (b: Uint8Array) => {
    const at = length
    chunks.push(b)
    length += Math.ceil(b.length / 4) * 4
    return at
  }
  let unpacked = 0
  let packed = 0
  const next = views.map((v, i) => {
    const from = (v.byteOffset as number | undefined) ?? 0
    // Copied, so numbers of four bytes start on one.
    const bytes = bin.slice(from, from + (v.byteLength as number))
    const asItWas = () => ({ ...v, buffer: 0, byteOffset: put(bytes) })
    const readers = readBy.get(i) ?? []
    if (readers.length === 0 || readers.some((r) => accessors[r]!.sparse)) return asItWas()
    const one = accessors[readers[0]!]!
    const own = BYTES[one.componentType as number]! * (WIDE[one.type as string] ?? 0)
    const pack = (data: Uint8Array, count: number, stride: number, mode: string, filter?: string) => {
      const made = MeshoptEncoder.encodeGltfBuffer(data, count, stride, mode, 0)
      if (made.length >= bytes.length) return asItWas()
      packed++
      const at = unpacked
      unpacked += Math.ceil((count * stride) / 4) * 4
      const { byteStride: _, ...rest } = v
      return {
        ...rest,
        buffer: 1,
        byteOffset: at,
        byteLength: count * stride,
        ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
        extensions: { ...(v.extensions as Json | undefined), [NAME]: { buffer: 0, byteOffset: put(made), byteLength: made.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } },
      }
    }
    if (readers.every((r) => triangles.has(r) || lists.has(r))) {
      const count = Math.floor(bytes.length / own)
      const whole = readers.length === 1 && triangles.has(readers[0]!) && !one.byteOffset && one.count === count && count % 3 === 0
      // Read through a different start by each part, or not in threes: a list of numbers, in order.
      if (own < 2 || bytes.length % own) return asItWas()
      return pack(bytes, count, own, whole ? 'TRIANGLES' : 'INDICES')
    }
    if (!readers.every((r) => corners.has(r) || attributes.has(r))) return asItWas()
    const stride = (v.byteStride as number | undefined) ?? own
    if (!stride || stride % 4 || stride > 256) return asItWas()
    const count = Math.floor((bytes.length + (stride - own)) / stride)
    const full = bytes.length === count * stride ? bytes : new Uint8Array(count * stride)
    if (full !== bytes) full.set(bytes.subarray(0, full.length))
    // Corners on their own are rounded; anything sharing its place with something else is kept exactly.
    const onlyCorners = readers.every((r) => corners.has(r) && accessors[r]!.componentType === FLOAT) && stride === 12
    return onlyCorners
      ? pack(MeshoptEncoder.encodeFilterExp(new Float32Array(full.buffer, 0, count * 3), count, stride, CORNER_BITS), count, stride, 'ATTRIBUTES', 'EXPONENTIAL')
      : pack(full, count, stride, 'ATTRIBUTES')
  })
  if (!packed) return glb

  const out = new Uint8Array(length)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += Math.ceil(c.length / 4) * 4
  }
  const made = closeGlb(
    {
      ...json,
      bufferViews: next,
      buffers: [{ byteLength: length }, { byteLength: unpacked, extensions: { [NAME]: { fallback: true } } }],
      extensionsUsed: [...((json.extensionsUsed ?? []) as string[]), NAME],
      extensionsRequired: [...((json.extensionsRequired ?? []) as string[]), NAME],
    },
    out
  )
  return made.byteLength < glb.byteLength ? made : glb
}
