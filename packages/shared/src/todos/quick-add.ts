/**
 * Quick add in plain words (browser-safe, pure): "call Mom tomorrow 5pm #home every week" becomes
 * a title plus a date, a time, tags and a repeat. The add field shows what it understood before you
 * press Return, so a word taken by mistake is seen, and the title keeps anything it didn't take.
 *
 * Understood (English words for now):
 * - when: today, tonight / this evening, tomorrow, someday, a weekday ("fri", "next monday"),
 *   "in 3 days|weeks|months", "dec 17", "17 dec", "12/17", "2026-12-17"
 * - a time: "5pm", "5:30 pm", "at 17:00", "noon"
 * - a deadline: "due fri", "by dec 20", "deadline 12/20"
 * - tags: "#home"; a project: "@trail-app" (matched against the projects passed in)
 * - repeats: "every day|week|month|year", "every 2 weeks", "every monday", "daily", "weekly"…
 * - how much it matters: "!" (or "!!", "!important") marks it as mattering more (high priority)
 */

import { addDays, addMonths } from './schedule.ts'
import { cleanTag, type TodoDue, type TodoRepeat } from './types.ts'

export interface QuickAddResult {
  title: string
  due?: TodoDue
  evening?: boolean
  someday?: boolean
  deadline?: string
  tags: string[]
  project?: string
  repeat?: TodoRepeat
  /** "!": it matters more (saved as high priority) */
  important?: boolean
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const WEEKDAY = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)'
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'

/** A date phrase, as one alternation; its parts are read again by `readDate` */
const DATE_PHRASE = [
  'today', 'tonight', 'this evening', 'tomorrow', 'tmrw',
  `(?:next |on )?${WEEKDAY}`,
  'in \\d{1,3} (?:days?|weeks?|months?)',
  `${MONTH} \\d{1,2}(?:st|nd|rd|th)?`,
  `\\d{1,2}(?:st|nd|rd|th)? ${MONTH}`,
  '\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?',
  '\\d{4}-\\d{2}-\\d{2}',
].join('|')

function weekdayIndex(word: string): number {
  return WEEKDAYS.findIndex(d => d.startsWith(word.slice(0, 3)))
}

/** The next such weekday after today (a week on when today is that day) */
function nextWeekday(today: string, index: number): string {
  const [y, m, d] = today.split('-').map(Number)
  const now = new Date(y!, m! - 1, d!).getDay()
  const ahead = ((index - now + 7) % 7) || 7
  return addDays(today, ahead)
}

/** A date with this month and day, this year or next if it's already past */
function monthDay(today: string, month: number, day: number, year?: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const thisYear = Number(today.slice(0, 4))
  const pick = (yy: number) => `${yy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  if (year) return pick(year < 100 ? 2000 + year : year)
  const candidate = pick(thisYear)
  return candidate < today ? pick(thisYear + 1) : candidate
}

function readDate(phrase: string, today: string): { date: string; evening?: boolean } | null {
  const p = phrase.toLowerCase().trim()
  if (p === 'today') return { date: today }
  if (p === 'tonight' || p === 'this evening') return { date: today, evening: true }
  if (p === 'tomorrow' || p === 'tmrw') return { date: addDays(today, 1) }
  let m = p.match(new RegExp(`^(?:next |on )?${WEEKDAY}$`))
  if (m) return { date: nextWeekday(today, weekdayIndex(m[1]!)) }
  m = p.match(/^in (\d{1,3}) (day|week|month)s?$/)
  if (m) {
    const n = Number(m[1])
    return { date: m[2] === 'day' ? addDays(today, n) : m[2] === 'week' ? addDays(today, n * 7) : addMonths(today, n) }
  }
  m = p.match(new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)?$`))
  if (m) { const d = monthDay(today, MONTHS.indexOf(m[1]!.slice(0, 3)) + 1, Number(m[2])); return d ? { date: d } : null }
  m = p.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}$`))
  if (m) { const d = monthDay(today, MONTHS.indexOf(m[2]!.slice(0, 3)) + 1, Number(m[1])); return d ? { date: d } : null }
  m = p.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/)
  if (m) { const d = monthDay(today, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined); return d ? { date: d } : null }
  m = p.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return { date: p }
  return null
}

function readTime(phrase: string): string | null {
  const p = phrase.toLowerCase().replace(/^at /, '').trim()
  if (p === 'noon') return '12:00'
  if (p === 'midnight') return '00:00'
  const m = p.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  if (min > 59) return null
  if (m[3]) {
    if (h < 1 || h > 12) return null
    if (m[3] === 'pm' && h !== 12) h += 12
    if (m[3] === 'am' && h === 12) h = 0
  } else if (!m[2] || h > 23) {
    // A bare number ("5") is too likely part of the title; it needs am/pm or minutes
    return null
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

export function parseQuickAdd(text: string, opts: { today: string; projects?: { slug: string; name: string }[] }): QuickAddResult {
  let rest = ` ${text} `
  const out: QuickAddResult = { title: '', tags: [] }
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    rest = rest.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray
      return fn(m) ? ' ' : (args[0] as string)
    })
  }

  // Tags and the project first, so their words never read as dates
  take(/\s#([\p{L}\p{N}_-]{1,40})(?=\s)/gu, m => {
    const tag = cleanTag(m[1]!)
    if (tag && !out.tags.includes(tag)) out.tags.push(tag)
    return !!tag
  })
  take(/\s@([\p{L}\p{N}_-]{1,100})(?=\s)/gu, m => {
    const want = m[1]!.toLowerCase()
    const hit = opts.projects?.find(p => p.slug === want || p.name.toLowerCase().replace(/\s+/g, '-') === want)
    if (hit && !out.project) { out.project = hit.slug; return true }
    return false
  })

  // "!" on its own: it matters more
  take(/\s(!{1,3}|!important)(?=\s)/i, () => { out.important = true; return true })

  // Repeats: "every 2 weeks", "every monday", "weekly"
  take(new RegExp(`\\s(?:every (\\d{1,3}) (day|week|month|year)s?|every (day|week|month|year)|every (other) (day|week|month|year)|every ${WEEKDAY}|(daily|weekly|monthly|yearly))(?=\\s)`, 'i'), m => {
    if (out.repeat) return false
    if (m[1]) out.repeat = { every: Number(m[1]), unit: m[2]!.toLowerCase() as TodoRepeat['unit'] }
    else if (m[3]) out.repeat = { every: 1, unit: m[3].toLowerCase() as TodoRepeat['unit'] }
    else if (m[4]) out.repeat = { every: 2, unit: m[5]!.toLowerCase() as TodoRepeat['unit'] }
    else if (m[6]) {
      out.repeat = { every: 1, unit: 'week' }
      out.due ??= { date: nextWeekday(opts.today, weekdayIndex(m[6].toLowerCase())) }
    } else if (m[7]) {
      const unit = ({ daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' } as const)[m[7].toLowerCase() as 'daily']
      out.repeat = { every: 1, unit }
    }
    return !!out.repeat && out.repeat.every >= 1
  })

  // A deadline: "due fri", "by dec 20", "deadline tomorrow"
  take(new RegExp(`\\s(?:due|by|deadline)\\s(${DATE_PHRASE})(?=\\s)`, 'i'), m => {
    const d = readDate(m[1]!, opts.today)
    if (!d || out.deadline) return false
    out.deadline = d.date
    return true
  })

  take(/\s(someday)(?=\s)/i, () => { out.someday = true; return true })

  // When: the first date phrase
  take(new RegExp(`\\s(${DATE_PHRASE})(?=\\s)`, 'i'), m => {
    if (out.due || out.someday) return false
    const d = readDate(m[1]!, opts.today)
    if (!d) return false
    out.due = { date: d.date }
    if (d.evening) out.evening = true
    return true
  })

  // A time: "at 5pm", "5:30 pm", "17:00", "noon"
  take(/\s((?:at\s)?(?:\d{1,2}(?::\d{2})?\s?(?:am|pm)|\d{1,2}:\d{2}|noon|midnight))(?=\s)/i, m => {
    const time = readTime(m[1]!)
    if (!time) return false
    out.due = { date: out.due?.date ?? opts.today, time }
    delete out.someday
    return true
  })

  out.title = rest.replace(/\s+/g, ' ').trim()
  // Nothing left for a title: keep the words as typed rather than add an empty task
  if (!out.title) return { title: text.replace(/\s+/g, ' ').trim(), tags: [] }
  return out
}
