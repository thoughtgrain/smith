/**
 * Everything Feed shows, read fresh from disk: Scout's topics and items under the knowledge
 * root, the followed feeds' cached entries, and read/starred/rating state, built into rows.
 * One loader for Feed's own RPC and for pages approved to read the feed, so both see the same
 * items in the same order.
 */

import { join } from 'path'
import { FOLLOWING_SLUG } from './types.ts'
import type { FeedEntry, FeedRow } from './types.ts'
import { readSubscriptions } from './opml.ts'
import { buildRows } from './rows.ts'
import { readCached, readState } from './store.ts'
import { readScoutFiles } from './topics.ts'

export async function loadFeedData(knowledgeRoot: string) {
  const [scout, subscriptions, state] = await Promise.all([
    readScoutFiles(join(knowledgeRoot, 'Topics')),
    readSubscriptions(),
    readState(),
  ])
  const followed = scout.topics.filter(t => t.status === 'active' || t.status === 'paused')
  const entries: Record<string, FeedEntry[]> = {}
  for (const slug of [...followed.map(t => t.slug), FOLLOWING_SLUG]) entries[slug] = await readCached(slug)
  const data = {
    topics: scout.topics, items: scout.items, entries, subscriptions, state,
    ...(scout.lastRun ? { lastScoutRun: scout.lastRun } : {}), hasTopics: scout.present,
  }
  const rows: FeedRow[] = buildRows(data)
  return { data, rows, followed }
}
