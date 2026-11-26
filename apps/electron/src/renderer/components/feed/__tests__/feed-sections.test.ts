import { describe, test, expect } from 'bun:test'
import type { FeedRow } from '@craft-agent/shared/feed/types'
import { groupByDay, patternWords, stepRow, visibleOrder } from '../feed-sections'
import { keepVanished } from '../useFeed'

function row(id: string, day: string, rating?: 'pattern' | 'signal' | 'hype', read = false): FeedRow {
  return {
    id: `t|https://x.test/${id}`, slug: 't', topicName: 'T', source: 'S', title: id, link: `https://x.test/${id}`,
    day, summary: '', read, starred: false,
    ...(rating ? { rating: { rating, by: 'scout' as const, projects: [] } } : {}),
  }
}

describe('feed sections', () => {
  const rows = [row('a', '2026-11-26', 'pattern'), row('b', '2026-11-26', 'hype'), row('c', '2026-11-25'), row('d', '2026-11-26')]

  test('groups by day, newest first, with hype folded out', () => {
    const groups = groupByDay(rows)
    expect(groups.map(g => g.day)).toEqual(['2026-11-26', '2026-11-25'])
    expect(groups[0]!.rows.map(r => r.title)).toEqual(['a', 'd'])
    expect(groups[0]!.hype.map(r => r.title)).toEqual(['b'])
  })

  test('J and K walk what is shown, hype only when its day is open', () => {
    const groups = groupByDay(rows)
    expect(visibleOrder(groups, new Set()).map(r => r.title)).toEqual(['a', 'd', 'c'])
    expect(visibleOrder(groups, new Set(['2026-11-26'])).map(r => r.title)).toEqual(['a', 'd', 'b', 'c'])
    const order = visibleOrder(groups, new Set())
    expect(stepRow(order, null, 1)?.title).toBe('a')
    expect(stepRow(order, null, -1)?.title).toBe('c')
    expect(stepRow(order, order[0]!.id, 1)?.title).toBe('d')
    expect(stepRow(order, order[2]!.id, 1)).toBeNull()
    expect(stepRow([], null, 1)).toBeNull()
  })

  test('pattern ids read as words', () => {
    expect(patternWords('outcome-scoring')).toBe('Outcome scoring')
    expect(patternWords('foundation_models-limits')).toBe('Foundation models limits')
  })

  test('an entry read in Unread stays in place until I leave', () => {
    const before = [row('a', '2026-11-26'), row('b', '2026-11-26'), row('c', '2026-11-25')]
    const after = [before[0]!, before[2]!, row('e', '2026-11-26')]
    const kept = keepVanished(before, after, 'unread')
    expect(kept.map(r => r.title)).toEqual(['a', 'b', 'c', 'e'])
    expect(kept[1]!.read).toBe(true)
    expect(keepVanished(before, after, 'all').map(r => r.title)).toEqual(['a', 'c', 'e'])
    expect(keepVanished(null, after, 'unread')).toBe(after)
  })
})
