/**
 * Today's month: a calendar where each day carries a bar as long as that day's writing (the
 * Today board). The amount is told by the bar's length only, never colour or brightness, and
 * every day's button says it in words ("Monday, November 23, 412 words"), so the bar is never
 * the only way to know.
 *
 * Keyboard (the APG date grid): one day is in the tab order; the arrows move a day or a week,
 * Home/End go to the start or end of the week, Page Up/Down move a month (with Shift, a year),
 * and Enter or Space opens the day. Moving past the month's edge turns the month.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import { addDays, addMonths, barLengths, firstDayOfWeek, monthWeeks, parseDay } from './calendar'

export interface WritingCalendarProps {
  /** The day that's open (yyyy-mm-dd) */
  selected: string
  /** Today, local (yyyy-mm-dd) */
  today: string
  /** Words written per day */
  log: Record<string, number>
  onSelect(day: string): void
  className?: string
}

export function WritingCalendar({ selected, today, log, onSelect, className }: WritingCalendarProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage
  // The day the keyboard is on; the month shown follows it
  const [cursor, setCursor] = React.useState(selected)
  React.useEffect(() => setCursor(selected), [selected])
  const focusCursor = React.useRef(false)
  const grid = React.useRef<HTMLTableElement>(null)

  const at = parseDay(cursor)
  const firstDay = React.useMemo(() => firstDayOfWeek(locale), [locale])
  const weeks = React.useMemo(() => monthWeeks(at.getFullYear(), at.getMonth(), firstDay), [at.getFullYear(), at.getMonth(), firstDay]) // eslint-disable-line react-hooks/exhaustive-deps
  const bars = React.useMemo(() => barLengths(weeks.flat().map(d => d.day), log), [weeks, log])

  const monthTitle = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(at)
  const longDay = React.useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }), [locale])
  const weekdayShort = React.useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'narrow' }), [locale])
  const weekdayLong = React.useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long' }), [locale])

  // After a key moves the cursor, focus follows it (also into the next month's grid)
  React.useEffect(() => {
    if (!focusCursor.current) return
    focusCursor.current = false
    grid.current?.querySelector<HTMLButtonElement>(`button[data-day="${cursor}"]`)?.focus()
  }, [cursor])

  const move = (to: string) => {
    focusCursor.current = true
    setCursor(to)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, day: string, column: number) => {
    const keys: Record<string, () => string> = {
      ArrowLeft: () => addDays(day, -1),
      ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7),
      ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, -column),
      End: () => addDays(day, 6 - column),
      PageUp: () => addMonths(day, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(day, event.shiftKey ? 12 : 1),
    }
    const next = keys[event.key]
    if (!next) return
    event.preventDefault()
    move(next())
  }

  const dayLabel = (day: string) => {
    const words = log[day] ?? 0
    const parts = [longDay.format(parseDay(day)), words > 0 ? t('writing.words', { count: words }) : t('writing.calendar.noWriting')]
    if (day === today) parts.push(t('writing.today'))
    return parts.join(', ')
  }

  const headingId = React.useId()

  return (
    <div className={cn('px-3', className)}>
      <div className="flex items-center gap-1 pb-1.5">
        <h3 id={headingId} aria-live="polite" className="flex-1 text-label font-semibold text-foreground">{monthTitle}</h3>
        <button
          type="button"
          aria-label={t('writing.calendar.previousMonth')}
          onClick={() => setCursor(addMonths(cursor, -1))}
          className="inline-flex size-control items-center justify-center rounded-md text-secondary state-overlay"
        >
          <Glyph name="chevron-left" size={16} />
        </button>
        <button
          type="button"
          aria-label={t('writing.calendar.nextMonth')}
          onClick={() => setCursor(addMonths(cursor, 1))}
          className="inline-flex size-control items-center justify-center rounded-md text-secondary state-overlay"
        >
          <Glyph name="chevron-right" size={16} />
        </button>
      </div>

      <table ref={grid} role="grid" aria-labelledby={headingId} className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {weeks[0]!.map(d => (
              <th key={d.day} scope="col" abbr={weekdayLong.format(parseDay(d.day))} className="pb-1 text-center text-caption font-normal text-tertiary">
                {weekdayShort.format(parseDay(d.day))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map(week => (
            <tr key={week[0]!.day}>
              {week.map((d, column) => {
                const isSelected = d.day === selected
                const isToday = d.day === today
                const length = bars.get(d.day) ?? 0
                return (
                  <td key={d.day} role="gridcell" aria-selected={isSelected} className="p-0 text-center">
                    <button
                      type="button"
                      data-day={d.day}
                      tabIndex={d.day === cursor ? 0 : -1}
                      aria-label={dayLabel(d.day)}
                      aria-current={isToday ? 'date' : undefined}
                      onClick={() => { setCursor(d.day); onSelect(d.day) }}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') return // the button's own click
                        onKeyDown(event, d.day, column)
                      }}
                      className={cn(
                        'relative mx-auto flex h-9 w-full max-w-9 flex-col items-center justify-center gap-[3px] rounded-md text-label tabular-nums outline-none state-overlay focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                        d.inMonth ? 'text-foreground' : 'text-tertiary',
                        // Selected: a filled tile; today: a ring. Neither relies on colour alone
                        isSelected && 'bg-[var(--fill-selected)] font-semibold',
                        isToday && !isSelected && 'ring-1 ring-inset ring-[var(--border-strong)]',
                      )}
                    >
                      <span aria-hidden="true" className="leading-none">{d.date}</span>
                      {/* The bar: length is the amount; same tone for every day */}
                      <span aria-hidden="true" className="flex h-[3px] w-7 justify-center">
                        {length > 0 && (
                          <span className="h-full rounded-full bg-[var(--text-secondary)]" style={{ width: `${Math.round(length * 100)}%` }} />
                        )}
                      </span>
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pt-1.5 text-caption text-tertiary">{t('writing.calendar.legend')}</p>
    </div>
  )
}
