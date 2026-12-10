import { inApp } from './native.ts'

/**
 * A file the app has in hand (a PDF the server made, a document, a sheet made on this device), kept by the person: the one
 * way every screen does it, so it works the same in a browser, the iPhone app and the Android app (the review of the
 * three, 10 December 2026).
 *
 * - In a browser it is saved as a download, as it always was.
 * - Inside the iPhone or Android app a download goes nowhere: the web view has no downloads, and Android's has no share
 *   sheet and can't show a PDF either. So the app's own part takes the file (PhoneFile, in the iPhone app's
 *   SceneDelegate.swift and the Android app's PhoneFilePlugin.java). The iPhone shows its share sheet, which saves to
 *   Files, prints or sends it on. Android opens a PDF or a picture in the phone's own viewer, and offers anything else,
 *   or anything `send` asks for, to the apps that can take it.
 * - A copy of the app from before it has the part falls back to the download, as before.
 */
export async function keepFile(file: File, { send = false }: { send?: boolean } = {}): Promise<void> {
  if (await giveToPhone(file, send)) return
  saveAsDownload(file)
}

/** Text made on this device (a CSV, a printer's file), kept as `keepFile` keeps any file. */
export const keepText = (name: string, text: BlobPart | BlobPart[], type = 'text/csv') => keepFile(new File(Array.isArray(text) ? text : [text], name, { type }))

/**
 * Inside the app, hands the file to the phone and says it did. False in a browser, in a copy of the app without the part,
 * or when the phone wouldn't take it: the caller does what it did before.
 */
export async function giveToPhone(file: File, send = false): Promise<boolean> {
  if (!inApp()) return false
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core')
    if (!Capacitor.isPluginAvailable('PhoneFile')) return false
    plugin ??= registerPlugin<PhoneFile>('PhoneFile')
    const type = file.type || 'application/octet-stream'
    // Looked at where the phone has a viewer for it; anything else is only any use handed on to another app.
    const open = !send && (type === 'application/pdf' || type.startsWith('image/'))
    await plugin.give({ name: file.name, type, data: await base64Of(file), open })
    return true
  } catch {
    return false
  }
}

/** The app's own part (PhoneFilePlugin): the file, written where the phone's other apps may read it, and offered to them. */
interface PhoneFile {
  give(options: { name: string; type: string; data: string; open: boolean }): Promise<void>
}
let plugin: PhoneFile | undefined

const base64Of = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''))
    reader.onerror = () => reject(reader.error ?? new Error('Unreadable'))
    reader.readAsDataURL(file)
  })

/** Saved as a download, from the file in hand rather than its address, so it isn't made twice. */
export function saveAsDownload(file: File) {
  const url = URL.createObjectURL(file)
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * For a link that opens one of the server's files in a new tab ("Look at the PDF"). In a browser the link is left to do
 * that. Inside the app a new tab is the phone's browser, which isn't signed in, or on Android a blank page: so the file is
 * fetched here, where the person is signed in, and handed to the phone.
 */
export const lookInApp = (href: string, name: string) => (e: { preventDefault(): void }) => {
  if (!inApp()) return
  e.preventDefault()
  void (async () => {
    try {
      const res = await fetch(href, { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      if (!res.ok) return
      const blob = await res.blob()
      await keepFile(new File([blob], name, { type: blob.type || 'application/pdf' }))
    } catch {
      // No signal: the link does nothing, as a link without signal does.
    }
  })()
}
