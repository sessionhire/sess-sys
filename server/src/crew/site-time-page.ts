import { hoursShort, minutesOnSite } from '@sh/shared'
import { h } from './page.ts'

/**
 * Hours on site from a freelancer's own link (ADR 0284): on a day they're booked, one press as they get there and one as
 * they leave, the time being now. Plain forms, no script, like the rest of their page. Offered on their page, never sent.
 */

/** A booking of theirs today on a job, with what they've said of it so far. */
export interface LinkSiteDay {
  offerId: string
  job: string
  role: string
  callTime: string | null
  arrived: string | null
  left: string | null
}

export function siteTimesBlock(base: string, days: readonly LinkSiteDay[]): string {
  if (!days.length) return ''
  const one = (d: LinkSiteDay) => {
    const minutes = minutesOnSite(d)
    const said = d.arrived
      ? `Got there ${h(d.arrived)}${d.left ? `, left ${h(d.left)} · ${hoursShort(minutes ?? 0)}` : ''}`
      : d.callTime
        ? `Call ${h(d.callTime)}`
        : ''
    const button = !d.arrived
      ? `<button class="yes" name="stamp" value="arrived">I'm here</button>`
      : !d.left
        ? `<button class="yes" name="stamp" value="left">Finished for the day</button>`
        : ''
    return `<form method="post" action="${h(base)}/hours/${encodeURIComponent(d.offerId)}" class="site-day">
      <p><strong>${h(d.job)}</strong> · ${h(d.role)}${said ? `<small>${said}</small>` : ''}</p>
      ${button}
    </form>`
  }
  return `<section id="hours">
    <h2>On site today</h2>
    ${days.map(one).join('\n    ')}
    <p class="small">Press as you get there and as you leave, so the office has your hours. If a time is wrong, tell the office and they'll put it right.</p>
  </section>`
}
