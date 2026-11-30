import type { StatKey, Tier } from '@sh/shared'
import { Icon, type IconName } from './Icon.tsx'

/** Each count's mark, from the shared icons: what the work is, inside the trophy. */
export const STAT_ICONS: Record<StatKey, IconName> = {
  gigs: 'calendar',
  picked: 'pick-list',
  returned: 'undo',
  counted: 'count',
  labels: 'label',
  finished: 'done',
  tested: 'inspection',
  faults: 'attention',
  fixed: 'repair',
  photos: 'camera',
}

/**
 * A trophy (ADR 0225): a six-sided plate in its tier's metal with the count's mark on it, drawn here rather than taken
 * from an icon set, so it is the app's own. Not reached yet, it's an outline in the line colour with the mark muted.
 * Always beside words that name it, so hidden from screen readers.
 */
export function Badge({ stat, tier, size = 'small' }: { stat: StatKey; tier: Tier | null; size?: 'small' | 'large' }) {
  return (
    <span className="badge" data-tier={tier ?? 'locked'} data-size={size} aria-hidden="true">
      <svg viewBox="0 0 48 52" focusable="false">
        <path className="badge-plate" d="M24 2.5 44.5 14.25v23.5L24 49.5 3.5 37.75v-23.5Z" />
        <path className="badge-ring" d="M24 7.5 40.2 16.8v18.4L24 44.5 7.8 35.2V16.8Z" />
      </svg>
      <Icon name={STAT_ICONS[stat]} className="badge-mark" />
    </span>
  )
}
