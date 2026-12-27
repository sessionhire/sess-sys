import { useSyncExternalStore } from 'react'

/**
 * A small picture of a document, on its line in Documents (design review, 27 December 2026, step 4): a 3D plan as it was last drawn
 * here, a photo or drawing as it was last opened here. Made on this device the first time the thing is looked at and kept on it, so
 * a list costs no downloads and works with no signal; until then the line has the mark for its kind. Each is about 5 KB, and only
 * the latest few are kept.
 */

const KEY = 'sh.thumbs'
const MOST = 40
const SIDE = 96

interface Kept {
  /** The document's id, and its file's stamp: a new file is another picture. */
  id: string
  at: string
  url: string
}

const read = (): Kept[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? (kept as Kept[]) : []
  } catch {
    return []
  }
}

let all: Kept[] | undefined
const kept = () => (all ??= read())
const waiting = new Set<() => void>()

/** Keeps a picture of what `from` shows, cut square from its middle. Asked for nothing it can't do: a full store or a tainted picture is no picture. */
export function keepThumb(id: string, at: string, from: CanvasImageSource, width: number, height: number) {
  try {
    const side = Math.min(width, height)
    if (!side) return
    const small = document.createElement('canvas')
    small.width = small.height = SIDE
    small.getContext('2d')!.drawImage(from, (width - side) / 2, (height - side) / 2, side, side, 0, 0, SIDE, SIDE)
    const url = small.toDataURL('image/webp', 0.8)
    all = [{ id, at, url }, ...kept().filter((k) => k.id !== id)].slice(0, MOST)
    localStorage.setItem(KEY, JSON.stringify(all))
    for (const tell of waiting) tell()
  } catch {
    // Nothing kept: the line keeps its mark.
  }
}

/** A photo or a drawing kept as a picture, from its file. */
export async function keepPictureThumb(id: string, at: string, file: Blob) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return
  try {
    const picture = await createImageBitmap(file)
    keepThumb(id, at, picture, picture.width, picture.height)
    picture.close()
  } catch {
    // A picture this browser can't read has no small one.
  }
}

/** The picture kept of a document's file as it is now, if there is one. */
export function useThumb(id: string, at: string | undefined): string | undefined {
  return useSyncExternalStore(
    (tell) => {
      waiting.add(tell)
      return () => void waiting.delete(tell)
    },
    () => (at ? kept().find((k) => k.id === id && k.at === at)?.url : undefined)
  )
}
