/**
 * Dates for the daily question and the weekly look back, in local time. Pure.
 */

import type { DailyQuestion, WeekLookBack } from './types.ts'

export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Start of the local day (ms). */
export function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** The Monday that starts `d`'s week (yyyy-mm-dd). */
export function weekOf(d: Date): string {
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return localDay(monday)
}

/** The week before `now`'s week: what the look back covers. */
export function previousWeek(now: Date): { week: string; from: string; to: string } {
  const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  thisMonday.setDate(thisMonday.getDate() - ((thisMonday.getDay() + 6) % 7))
  const lastMonday = new Date(thisMonday)
  lastMonday.setDate(lastMonday.getDate() - 7)
  const lastSunday = new Date(thisMonday)
  lastSunday.setDate(lastSunday.getDate() - 1)
  return { week: localDay(lastMonday), from: localDay(lastMonday), to: localDay(lastSunday) }
}

export function buildLookBack(questions: readonly DailyQuestion[], now: Date): WeekLookBack {
  const { week, from, to } = previousWeek(now)
  const inWeek = questions.filter(q => q.day >= from && q.day <= to)
  return {
    week,
    lessons: inWeek
      .filter(q => q.lesson?.status === 'saved')
      .map(q => ({ day: q.day, text: q.lesson!.text, scope: q.lesson!.scope, sessionName: q.moment.sessionName })),
    answered: inWeek.filter(q => q.status === 'answered').length,
    skipped: inWeek.filter(q => q.status === 'skipped').length,
  }
}
