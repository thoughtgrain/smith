/**
 * Feed's list, the pure part: entries, Scout's items and Feed's state become rows, the
 * sidebar's counts and a topic's overview. Everything here is a function of its inputs, so the
 * tests can check the order and the counts without a network or a disk.
 *
 * Order inside a day, as the Reader does it: patterns, then signal, then the unrated, newest
 * first within each; hype last (the list folds it under a count).
 */

import type { FeedState } from './store.ts'
import {
  FOLLOWING_SLUG, entryId,
  type FeedEntry, type FeedOverview, type FeedRating, type FeedRow, type FeedSection, type FeedTopic, type FeedTopicDetail,
  type ScoutItem, type Subscription,
} from './types.ts'

export interface FeedData {
  topics: FeedTopic[]
  items: ScoutItem[]
  /** Per slug (topics and FOLLOWING_SLUG) */
  entries: Record<string, FeedEntry[]>
  subscriptions: Subscription[]
  state: FeedState
  lastScoutRun?: string
  hasTopics: boolean
}

/** Local day of an ISO date, yyyy-mm-dd */
export function localDay(iso: string | undefined, fallback: string): string {
  if (!iso) return fallback
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fallback
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const RANK: Record<FeedRating | 'none', number> = { pattern: 0, signal: 1, none: 2, hype: 3 }

function rank(row: FeedRow): number {
  return RANK[row.rating?.rating ?? 'none']
}

/** Rows sorted for the list: newest day first, then by rating, then newest first */
export function sortRows(rows: FeedRow[]): FeedRow[] {
  return [...rows].sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? 1 : -1
    if (rank(a) !== rank(b)) return rank(a) - rank(b)
    return (b.published ?? '').localeCompare(a.published ?? '')
  })
}

function hostOf(url: string): string {
  try { return new URL(url).host } catch { return url }
}

/** Every row Feed knows: each entry once, plus Scout's items that no feed gave (found by search) */
export function buildRows(data: FeedData, today = localDay(new Date().toISOString(), '')): FeedRow[] {
  const read = new Set(data.state.read)
  const topicName = new Map(data.topics.map(t => [t.slug, t.name]))
  const scoutByKey = new Map<string, ScoutItem>()
  for (const item of data.items) {
    const key = entryId(item.topicSlug, item.link)
    if (!scoutByKey.has(key)) scoutByKey.set(key, item)
  }
  // How often each pattern has been seen in its topic (Scout's and on-device, by id)
  const seen = new Map<string, Set<string>>()
  const note = (slug: string, pattern: string | undefined, id: string) => {
    if (!pattern) return
    const key = `${slug}|${pattern}`
    if (!seen.has(key)) seen.set(key, new Set())
    seen.get(key)!.add(id)
  }
  for (const item of data.items) note(item.topicSlug, item.pattern, entryId(item.topicSlug, item.link))
  for (const [id, r] of Object.entries(data.state.ratings)) note(id.slice(0, id.indexOf('|')), r.pattern, id)

  const rows: FeedRow[] = []
  const done = new Set<string>()
  const add = (row: Omit<FeedRow, 'read' | 'starred' | 'rating'>, scout?: ScoutItem) => {
    if (done.has(row.id)) return
    done.add(row.id)
    const device = data.state.ratings[row.id]
    // Scout's rating wins; the on-device one fills in what Scout hasn't rated
    const rating = scout
      ? { rating: scout.rating, by: 'scout' as const, ...(scout.why ? { why: scout.why } : {}), ...(scout.pattern ? { pattern: scout.pattern } : {}), projects: scout.projects }
      : device
        ? { rating: device.rating, by: 'device' as const, why: device.why, ...(device.pattern ? { pattern: device.pattern } : {}), projects: [] }
        : undefined
    const patternSeen = rating?.pattern ? seen.get(`${row.slug}|${rating.pattern}`)?.size : undefined
    rows.push({
      ...row,
      ...(rating ? { rating: { ...rating, ...(patternSeen ? { patternSeen } : {}) } } : {}),
      read: read.has(row.id),
      starred: row.id in data.state.starred,
    })
  }

  for (const [slug, entries] of Object.entries(data.entries)) {
    const name = slug === FOLLOWING_SLUG ? 'Following' : topicName.get(slug) ?? slug
    for (const e of entries) {
      const id = entryId(slug, e.link)
      add({
        id, slug, topicName: name, feedUrl: e.feedUrl, source: e.feedTitle || hostOf(e.feedUrl),
        title: e.title, link: e.link, ...(e.published ? { published: e.published } : {}),
        day: localDay(e.published, scoutByKey.get(id)?.date ?? today), summary: e.summary,
      }, scoutByKey.get(id))
    }
  }
  for (const item of data.items) {
    const id = entryId(item.topicSlug, item.link)
    if (done.has(id)) continue
    add({
      id, slug: item.topicSlug, topicName: topicName.get(item.topicSlug) ?? item.topicSlug,
      source: item.outlet || hostOf(item.link), title: item.title, link: item.link,
      ...(item.published ? { published: item.published } : {}),
      day: item.date, summary: item.summary ?? item.why ?? '',
    }, item)
  }
  return sortRows(rows)
}

/** Topics Feed lists: followed ones (active or paused), not proposals or dropped */
function followed(topics: FeedTopic[]): FeedTopic[] {
  return topics.filter(t => t.status === 'active' || t.status === 'paused')
}

export function rowsForSection(rows: FeedRow[], section: FeedSection): FeedRow[] {
  if (section === 'unread') return rows.filter(r => !r.read)
  if (section === 'starred') return rows.filter(r => r.starred)
  if (section === 'all') return rows
  if (section === 'following') return rows.filter(r => r.slug === FOLLOWING_SLUG)
  if (section.startsWith('topic:')) return rows.filter(r => r.slug === section.slice(6))
  if (section.startsWith('feed:')) return rows.filter(r => r.slug === FOLLOWING_SLUG && r.feedUrl === section.slice(5))
  return []
}

export function buildOverview(data: FeedData, rows: FeedRow[]): FeedOverview {
  const topics = followed(data.topics).map(t => {
    const mine = rows.filter(r => r.slug === t.slug)
    return {
      slug: t.slug, name: t.name, status: t.status,
      unread: mine.filter(r => !r.read).length,
      patterns: new Set(mine.flatMap(r => (r.rating?.pattern ? [r.rating.pattern] : []))).size,
      feeds: t.feeds.length,
    }
  })
  const following = data.subscriptions.map(s => ({
    url: s.url, title: s.title,
    unread: rows.filter(r => r.slug === FOLLOWING_SLUG && r.feedUrl === s.url && !r.read).length,
  }))
  return {
    topics,
    following,
    counts: {
      unread: rows.filter(r => !r.read).length,
      starred: rows.filter(r => r.starred).length,
      all: rows.length,
      proposals: data.topics.filter(t => t.status === 'proposed').length,
    },
    ...(data.lastScoutRun ? { lastScoutRun: data.lastScoutRun } : {}),
    hasTopics: data.hasTopics,
    failures: data.state.failures,
    ...(data.state.refreshedAt ? { refreshedAt: data.state.refreshedAt } : {}),
  }
}

/** One topic for the Topics page: what stood out in the last 14 days, and its feeds */
export function topicDetail(data: FeedData, rows: FeedRow[], slug: string, now = new Date()): FeedTopicDetail | null {
  const topic = data.topics.find(t => t.slug === slug)
  if (!topic) return null
  const since = localDay(new Date(now.getTime() - 14 * 86_400_000).toISOString(), '')
  const recent = rows.filter(r => r.slug === slug && r.day >= since && r.rating && r.rating.rating !== 'hype')
  const byPattern = new Map<string, FeedRow>()
  const signal: FeedRow[] = []
  for (const r of recent) {
    if (r.rating?.pattern) {
      const have = byPattern.get(r.rating.pattern)
      if (!have || r.day > have.day) byPattern.set(r.rating.pattern, r)
    } else if (r.rating?.rating === 'signal') {
      signal.push(r)
    }
  }
  const stoodOut = [
    ...[...byPattern.values()].map(r => ({ rating: 'pattern' as const, title: r.title, ...(r.rating?.why ? { why: r.rating.why } : {}), pattern: r.rating!.pattern!, seen: r.rating?.patternSeen ?? 1, link: r.link, date: r.day })),
    ...signal.slice(0, 5).map(r => ({ rating: 'signal' as const, title: r.title, ...(r.rating?.why ? { why: r.rating.why } : {}), seen: 1, link: r.link, date: r.day })),
  ].sort((a, b) => (a.rating === b.rating ? (a.date < b.date ? 1 : -1) : a.rating === 'pattern' ? -1 : 1))
  return {
    topic,
    stoodOut,
    feeds: topic.feeds.map(f => ({
      url: f.url,
      name: f.note && !f.note.startsWith('(Scout,') ? f.note : hostOf(f.url),
      unread: rows.filter(r => r.slug === slug && r.feedUrl === f.url && !r.read).length,
    })),
  }
}

/** A pattern id in words: "outcome-scoring" → "Outcome scoring" */
export function patternName(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : id
}
