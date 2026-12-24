import { getDocument, GlobalWorkerOptions, version, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Refusal } from '../act.tsx'

/**
 * A PDF's pages, drawn by the app with Mozilla's PDF.js (ADR 0321), fetched the first time one is opened. Each page is only a
 * picture: nothing in the file runs, and its links go nowhere. A page is drawn as it comes near the screen and let go once
 * it's well past, so a long policy doesn't fill a phone's memory.
 */

GlobalWorkerOptions.workerSrc = worker
/** What it needs only for some files: faces for a PDF that doesn't carry its own, and readers of a scanner's pictures (vite.config.ts). */
const EXTRAS = `${location.origin}/assets/pdfjs-${version}/`
/** The most dots in one page's picture: an iPhone draws nothing past about 16 million. */
const MOST_DOTS = 12_000_000

export default function PdfPages({ file, zoom, notShown }: { file: File; zoom: number; notShown: string }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    let task: ReturnType<typeof getDocument> | undefined
    void (async () => {
      try {
        const data = new Uint8Array(await file.arrayBuffer())
        if (!live) return
        // The page's policy lets no WebAssembly run, so the plain script readers are used.
        task = getDocument({ data, standardFontDataUrl: EXTRAS, wasmUrl: EXTRAS, useWasm: false })
        const opened = await task.promise
        if (live) setPdf(opened)
      } catch (err) {
        if (!live) return
        setError((err as { name?: string }).name === 'PasswordException' ? "It's locked with a password, so it can't be shown here. Save it, then open it with another app." : notShown)
      }
    })()
    return () => {
      live = false
      void task?.destroy()
    }
  }, [file, notShown])
  if (error) return <Refusal error={error} />
  if (!pdf) return <p className="hint">Opening…</p>
  return Array.from({ length: pdf.numPages }, (_, i) => <Page key={i} pdf={pdf} n={i + 1} zoom={zoom} notShown={notShown} />)
}

function Page({ pdf, n, zoom, notShown }: { pdf: PDFDocumentProxy; n: number; zoom: number; notShown: string }) {
  const at = useRef<HTMLDivElement>(null)
  // An A4 page until it's read, so the pages below don't jump far.
  const [shape, setShape] = useState(210 / 297)
  const [near, setNear] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const box = at.current
    if (!box) return
    const eye = new IntersectionObserver((seen) => setNear(seen.at(-1)!.isIntersecting), { root: box.parentElement, rootMargin: '100%' })
    eye.observe(box)
    return () => eye.disconnect()
  }, [])
  useEffect(() => {
    const box = at.current
    if (!box) return
    if (!near) return box.replaceChildren()
    let live = true
    let drawing: { cancel(): void } | undefined
    // Zooming stretches the page drawn already; it's drawn sharp once the zoom has settled.
    const timer = setTimeout(
      async () => {
        try {
          const page = await pdf.getPage(n)
          if (!live) return
          const plain = page.getViewport({ scale: 1 })
          setShape(plain.width / plain.height)
          const wanted = (box.clientWidth * Math.min(devicePixelRatio || 1, 3)) / plain.width
          const scale = Math.min(wanted, Math.sqrt(MOST_DOTS / (plain.width * plain.height)))
          const viewport = page.getViewport({ scale })
          const canvas = Object.assign(document.createElement('canvas'), { width: Math.floor(viewport.width), height: Math.floor(viewport.height) })
          const task = page.render({ canvas, viewport })
          drawing = task
          await task.promise
          if (live) box.replaceChildren(canvas)
        } catch {
          if (live) setFailed(true)
        }
      },
      box.firstChild ? 200 : 0
    )
    return () => {
      live = false
      clearTimeout(timer)
      drawing?.cancel()
    }
  }, [pdf, n, zoom, near])
  if (failed) return <Refusal error={`Page ${n}: ${notShown}`} />
  return <div className="document-page" ref={at} role="img" aria-label={`Page ${n} of ${pdf.numPages}`} style={{ '--shape': shape } as CSSProperties} />
}
