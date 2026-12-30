import { anglesFor, heard, type AnglesAsk, type HeardAsk } from '@sh/shared/pa-sound'

/** The sums of what the seats hear (ADR 0344), off the page: a big room is a second or two of them, and the app stays live meanwhile. */
type Asked = { kind: 'heard'; ask: HeardAsk } | { kind: 'angles'; ask: AnglesAsk }
const here = self as unknown as { onmessage: (e: MessageEvent<Asked>) => void; postMessage: (m: unknown) => void }
here.onmessage = ({ data }) => {
  try {
    here.postMessage({ got: data.kind === 'heard' ? heard(data.ask) : anglesFor(data.ask) })
  } catch {
    here.postMessage({ wrong: true })
  }
}
