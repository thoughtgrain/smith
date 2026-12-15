/**
 * Day arithmetic for Tasks on local yyyy-mm-dd dates (browser-safe, pure): repeating tasks and
 * the days Upcoming lays out. Dates are built from their parts, never parsed as UTC.
 */

import type { TodoRepeat } from './types.ts'

export function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number)
  return [y!, m!, d!]
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = parts(date)
  return localDateKey(new Date(y, m - 1, d + n))
}

/** Adds months, keeping the day where the month has it (Jan 31 + 1 month = Feb 28/29) */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = parts(date)
  const last = new Date(y, m - 1 + n + 1, 0).getDate()
  return localDateKey(new Date(y, m - 1 + n, Math.min(d, last)))
}

export function stepDate(date: string, repeat: TodoRepeat): string {
  switch (repeat.unit) {
    case 'day': return addDays(date, repeat.every)
    case 'week': return addDays(date, repeat.every * 7)
    case 'month': return addMonths(date, repeat.every)
    case 'year': return addMonths(date, repeat.every * 12)
  }
}

/**
 * The next date a repeating task comes back: one step on from its own date, then on in whole steps
 * until it's after today, so finishing a late task doesn't bring back a pile of missed ones.
 */
export function nextRepeatDate(from: string, repeat: TodoRepeat, today: string): string {
  let next = stepDate(from, repeat)
  for (let i = 0; next <= today && i < 5000; i++) next = stepDate(next, repeat)
  return next
}

/** Whole days from one date to another (negative when `to` is earlier) */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parts(from)
  const [y2, m2, d2] = parts(to)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}
