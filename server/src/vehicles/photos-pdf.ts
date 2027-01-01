import { FILE_HEAD_BYTES, fileTypeOf, MAX_FILE_BYTES, WRONG_FILE, type FileType } from '@sh/shared'
import PDFDocument from 'pdfkit'

/**
 * Photos of a paper document made into one PDF, a page each (ADR 0353),
 * so a receipt of three pages is one thing to open, and everything in a
 * vehicle's documents opens the same way. pdfkit turns a phone's photo the
 * way up it was taken.
 */

const MARGIN = 18
/** The most pixels a PNG may open to: one is unpacked in the server's memory, and a small file can hold an enormous picture. */
const MAX_PNG_PIXELS = 40_000_000

/** A PNG's own size, from its first chunk. */
const pngTooBig = (b: Buffer) => b.length < 24 || b.readUInt32BE(16) * b.readUInt32BE(20) > MAX_PNG_PIXELS

/** The pages as one PDF, or undefined when one of them isn't a photo that can go in it. */
export async function photosPdf(photos: readonly Buffer[], title: string): Promise<Buffer | undefined> {
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: title, Author: 'Session Hire' } })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  try {
    for (const photo of photos) {
      const img = (doc as unknown as { openImage(b: Buffer): { width: number; height: number; orientation?: number } }).openImage(photo)
      const turned = (img.orientation ?? 1) > 4
      const wide = turned ? img.height > img.width : img.width > img.height
      doc.addPage({ size: 'A4', layout: wide ? 'landscape' : 'portrait', margin: MARGIN })
      doc.image(img as never, MARGIN, MARGIN, { fit: [doc.page.width - 2 * MARGIN, doc.page.height - 2 * MARGIN], align: 'center', valign: 'center' })
    }
  } catch {
    // Named a photo by its first bytes, and not one inside.
    done.catch(() => {})
    return undefined
  }
  doc.end()
  return done
}

export const TOO_BIG = 'One of those is over 10 MB. Send a smaller photo, or the PDF as it came.'
export const ONE_PDF = 'Send one PDF, or photos, not both together.'
export const NOT_READ = "One of those photos couldn't be opened. Take it again, or send a PDF."

/** What was sent as one file to keep: a PDF as it came, or its photos as one PDF; or why not, in words. */
export async function asOneFile(files: readonly Buffer[], title: string): Promise<{ data: Buffer; type: FileType } | { refused: string }> {
  const types: FileType[] = []
  for (const f of files) {
    if (f.length > MAX_FILE_BYTES) return { refused: TOO_BIG }
    const found = fileTypeOf(f.subarray(0, FILE_HEAD_BYTES))
    if ('refused' in found) return found
    types.push(found.type)
  }
  if (types.includes('pdf')) return files.length === 1 ? { data: files[0]!, type: 'pdf' } : { refused: ONE_PDF }
  // A WebP or HEIC photo can't go in a PDF here. The page's own script sends a JPEG of it; without it, it's kept as it is when it's alone.
  if (types.some((t) => t !== 'jpeg' && t !== 'png')) return files.length === 1 && (types[0] === 'webp' || types[0] === 'heic') ? { data: files[0]!, type: types[0] } : { refused: WRONG_FILE }
  if (files.some((f, i) => types[i] === 'png' && pngTooBig(f))) return { refused: NOT_READ }
  const data = await photosPdf(files, title)
  return data ? { data, type: 'pdf' } : { refused: NOT_READ }
}
