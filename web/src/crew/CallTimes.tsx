import { callTimeOn, dayLabel, eachDay } from '@sh/shared'
import { useId, useState } from 'react'

/**
 * The days of a call that start at another time than its call time (ADR 0344), under the Call time box. A call of one day has
 * nothing to say here. Most calls start at one time, so the days stay behind their button until a day has its own; a day's box
 * says when that day starts, so the usual time is there to be typed over, and clearing it goes back to the usual one.
 */
export function CallTimesField({
  start,
  end,
  callTime,
  value,
  onChange,
  today,
}: {
  start: string
  end: string
  callTime: string
  value: Readonly<Record<string, string>>
  onChange: (next: Record<string, string>) => void
  today: string
}) {
  const id = useId()
  const [opened, setOpened] = useState(false)
  if (!start || end <= start) return null
  const days = eachDay(start, end)
  const own = days.some((d) => value[d] && value[d] !== callTime)
  const open = opened || own
  return (
    <div className="wide call-times" role="group" aria-label="Call time on each day">
      {!own && (
        <button type="button" className="link quiet" aria-expanded={open} aria-controls={id} onClick={() => setOpened(!opened)}>
          Different on some days
        </button>
      )}
      {open && (
        <div id={id}>
          <p className="hint">{callTime ? `Change the days that don't start at ${callTime}. Clear a day to put it back.` : 'Set the days you know. A day left empty has no call time yet.'}</p>
          <div className="call-times-days">
            {days.map((d) => (
              <label key={d}>
                {dayLabel(d, today)}
                <input
                  type="time"
                  value={callTimeOn({ callTime: callTime || null, callTimes: value }, d) ?? ''}
                  onChange={(e) => {
                    const { [d]: _, ...rest } = value
                    onChange(e.target.value && e.target.value !== callTime ? { ...rest, [d]: e.target.value } : rest)
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
