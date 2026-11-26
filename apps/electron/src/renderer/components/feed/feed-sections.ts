/**
 * Feed's sections and the middle column's grouping, kept pure so they're testable without React.
 *
 * The list is grouped by day, newest first. Within a day the server's order holds (patterns,
 * signal, unrated, then hype; rows.ts sortRows), and hype is pulled out of the day into a
 * folded count, so it's there when I want it and quiet when I don't.
 */

import type { FeedOverview, FeedRow } from '@craft-agent/shared/feed/types'
import type { GlyphName } from '@craft-agent/ui'
import type { FeedSection } from '../../../shared/types'

export interface FeedSectionInfo {
  section: FeedSection
  labelKey: string
  glyph: GlyphName
}

/** The fixed sections, in sidebar order; topics and Following's feeds follow them */
export const FEED_SECTION_LIST: FeedSectionInfo[] = [
  { section: 'topics', labelKey: 'feed.section.topics', glyph: 'topic' },
  { section: 'unread', labelKey: 'feed.section.unread', glyph: 'circle-dot' },
  { section: 'starred', labelKey: 'feed.section.starred', glyph: 'star' },
  { section: 'all', labelKey: 'feed.section.all', glyph: 'streams' },
]

export const FOLLOWING_SECTION: FeedSectionInfo = { section: 'following', labelKey: 'feed.section.following', glyph: 'broadcast' }

/** The section's title: a topic's or feed's own name when it's one of those, else its label key */
export function feedSectionTitle(section: FeedSection, overview: FeedOverview | null): { name: string } | { labelKey: string } {
  if (section.startsWith('topic:')) {
    const slug = section.slice('topic:'.length)
    const topic = overview?.topics.find(t => t.slug === slug)
    return topic ? { name: topic.name } : { labelKey: 'feed.section.topic' }
  }
  if (section.startsWith('feed:')) {
    const url = section.slice('feed:'.length)
    const feed = overview?.following.find(f => f.url === url)
    return feed ? { name: feed.title || hostOf(url) } : { name: hostOf(url) }
  }
  const info = [...FEED_SECTION_LIST, FOLLOWING_SECTION].find(s => s.section === section)
  return { labelKey: info?.labelKey ?? 'feed.title' }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export interface DayGroup {
  day: string
  rows: FeedRow[]
  hype: FeedRow[]
}

/** Rows by day, newest day first, with each day's hype folded out of its rows */
export function groupByDay(rows: FeedRow[]): DayGroup[] {
  const groups: DayGroup[] = []
  const byDay = new Map<string, DayGroup>()
  for (const row of rows) {
    let group = byDay.get(row.day)
    if (!group) {
      group = { day: row.day, rows: [], hype: [] }
      byDay.set(row.day, group)
      groups.push(group)
    }
    if (row.rating?.rating === 'hype') group.hype.push(row)
    else group.rows.push(row)
  }
  return groups.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
}

/** The rows in the order J and K walk them: what's shown, hype only when its fold is open */
export function visibleOrder(groups: DayGroup[], openHype: ReadonlySet<string>): FeedRow[] {
  return groups.flatMap(g => (openHype.has(g.day) ? [...g.rows, ...g.hype] : g.rows))
}

/** The row after (or before) the open one; the first row when none is open */
export function stepRow(order: FeedRow[], currentId: string | null, step: 1 | -1): FeedRow | null {
  if (order.length === 0) return null
  const at = currentId ? order.findIndex(r => r.id === currentId) : -1
  if (at === -1) return step === 1 ? order[0]! : order[order.length - 1]!
  const next = at + step
  return next >= 0 && next < order.length ? order[next]! : null
}

/** A pattern id (`outcome-scoring`) as words (`Outcome scoring`) */
export function patternWords(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : id
}

/** yyyy-mm-dd for a local date */
export function localDay(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** A day heading: Today, Yesterday, or the date in the reader's language */
export function dayHeading(day: string, today: string, t: (key: string) => string, locale?: string): string {
  if (day === today) return t('feed.day.today')
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1)
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  if (day === localDay(yesterday)) return t('feed.day.yesterday')
  return new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(date)
}
