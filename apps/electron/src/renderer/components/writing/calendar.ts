/**
 * The month on Today, as data: which days the grid shows, how long each day's writing bar is,
 * and how the arrow keys move between days. Pure, so it's tested without a DOM.
 *
 * Days are local calendar days as `yyyy-mm-dd` strings, the same keys the writing log uses
 * (`.writing/log.json`), so a day never shifts with the time zone.
 */

export interface CalendarDay {
  /** yyyy-mm-dd */
  day: string
  /** Day of the month, 1–31 */
  date: number
  /** False for the leading and trailing days from the months either side */
  inMonth: boolean
}

export function dayKey(year: number, monthIndex: number, date: number): string {
  const at = new Date(year, monthIndex, date)
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

/** Moves a day by whole days (the arrows: ±1, ±7), across months and years */
export function addDays(day: string, delta: number): string {
  const at = parseDay(day)
  return dayKey(at.getFullYear(), at.getMonth(), at.getDate() + delta)
}

/** Moves a day by whole months (Page Up/Down), keeping the date where the month allows */
export function addMonths(day: string, delta: number): string {
  const at = parseDay(day)
  const target = new Date(at.getFullYear(), at.getMonth() + delta, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  return dayKey(target.getFullYear(), target.getMonth(), Math.min(at.getDate(), last))
}

/**
 * The weeks a month view shows, each seven days long, starting on `firstDay` (0 = Sunday …
 * 6 = Saturday, from the reader's locale). Always whole weeks; 4 to 6 of them.
 */
export function monthWeeks(year: number, monthIndex: number, firstDay: number): CalendarDay[][] {
  const first = new Date(year, monthIndex, 1)
  const lead = (first.getDay() - firstDay + 7) % 7
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const total = Math.ceil((lead + daysInMonth) / 7) * 7
  const weeks: CalendarDay[][] = []
  for (let i = 0; i < total; i++) {
    const at = new Date(year, monthIndex, 1 - lead + i)
    if (i % 7 === 0) weeks.push([])
    weeks[weeks.length - 1]!.push({
      day: dayKey(at.getFullYear(), at.getMonth(), at.getDate()),
      date: at.getDate(),
      inMonth: at.getMonth() === monthIndex,
    })
  }
  return weeks
}

/** Minimum bar, as a fraction of the longest, so a day with a few words still shows a mark */
export const MIN_BAR = 0.12

/**
 * Bar lengths (0–1) for the days shown: each day's words against the busiest day in view. The
 * amount is told by length only, never by colour or brightness, and every day also has a text
 * label, so the bar is never the only way to know.
 */
export function barLengths(days: string[], log: Record<string, number>): Map<string, number> {
  const max = Math.max(0, ...days.map(d => log[d] ?? 0))
  const out = new Map<string, number>()
  for (const d of days) {
    const words = log[d] ?? 0
    out.set(d, words > 0 && max > 0 ? Math.max(MIN_BAR, words / max) : 0)
  }
  return out
}

/** The first day of the week for a locale (0 = Sunday), from Intl where it's known */
export function firstDayOfWeek(locale: string | undefined): number {
  try {
    const loc = new Intl.Locale(locale ?? 'en-US') as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
      weekInfo?: { firstDay: number }
    }
    const info = loc.getWeekInfo?.() ?? loc.weekInfo
    if (info) return info.firstDay % 7 // Intl: 1 = Monday … 7 = Sunday
  } catch {
    // Unknown locale: fall through
  }
  return 0
}
