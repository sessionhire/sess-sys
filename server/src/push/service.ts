/**
 * Notifications to a person's phones and browsers (ADR 0267, ADR 0270): one message, sent the way each device takes it.
 * The iPhone app by Apple (apns.ts), the Android app by Google's Firebase (fcm.ts), and a browser by the web's own push
 * (webpush.ts). Each is a channel; the server sends through whichever the device is, and a channel with no key on the
 * server is skipped rather than failing the others.
 */

export type Platform = 'ios' | 'android' | 'web'

export interface PushMessage {
  title: string
  body: string
  /** Where tapping it takes them in the app, "#jobs/<id>", or on a freelancer's own page, "/f/me/sheet/<id>". */
  open?: string
  /** Notifications with the same one replace each other on the phone rather than stack. */
  group?: string
  /** The Android app's channel for it, which the phone's settings name: 'calls' for when someone is wanted (ADR 0345); jobs given to them unless said. */
  channel?: 'jobs' | 'calls'
  /** When it stops being worth showing, for a phone that's off or out of signal: a day from now unless said. */
  until?: number
}

export interface PushResult {
  ok: boolean
  /** The service says this device is no good any more (the app was removed, the phone reset, the browser unsubscribed): forget it. */
  gone?: boolean
  problem?: string
}

/** How many seconds a service should go on trying a phone that's off. */
export const secondsLeft = (m: Pick<PushMessage, 'until'>, now = Date.now()) => (m.until === undefined ? 86_400 : Math.max(60, Math.min(86_400, Math.round((m.until - now) / 1000))))

/** A device as the server keeps it: the token or address its service gave it, and for a browser the keys to write to it with. */
export interface PushDevice {
  token: string
  platform: Platform
  keys?: { p256dh: string; auth: string } | null
}

/** One way of sending: Apple's, Google's or the web's. */
export interface Channel {
  readonly configured: boolean
  send(token: string, message: PushMessage, keys?: PushDevice['keys']): Promise<PushResult>
}

/** What the server sends through: each device by its own channel. */
export interface PushService {
  /** Whether any channel could send, so there's anything to look for. */
  readonly configured: boolean
  /** Which channels have what they need. */
  readonly ready: Record<Platform, boolean>
  send(device: PushDevice, message: PushMessage): Promise<PushResult>
}

const NOT_SET: Record<Platform, string> = {
  ios: 'Apple’s push key isn’t set on the server.',
  android: 'Google’s Firebase key isn’t set on the server.',
  web: 'This server can’t send to browsers yet.',
}

export class Pushers implements PushService {
  constructor(private readonly channels: Partial<Record<Platform, Channel>>) {}

  get ready(): Record<Platform, boolean> {
    return { ios: !!this.channels.ios?.configured, android: !!this.channels.android?.configured, web: !!this.channels.web?.configured }
  }

  get configured(): boolean {
    return Object.values(this.ready).some(Boolean)
  }

  send(device: PushDevice, message: PushMessage): Promise<PushResult> {
    const channel = this.channels[device.platform]
    if (!channel?.configured) return Promise.resolve({ ok: false, problem: NOT_SET[device.platform] })
    return channel.send(device.token, message, device.keys)
  }
}
