/**
 * Feed's routes (docs/feed/plan.md), in one place so the route parser, the route builders and the
 * navigation-state keys all agree.
 *
 *   feed                         Topics (the default section)
 *   feed/<section>               topics | unread | starred | all | following
 *   feed/topic/<slug>            one topic's entries
 *   feed/feed/<url>              one feed's entries
 *   <any of those>/item/<id>     an entry open on the right
 *   <any of those>/about/<slug>  a topic's page open on the right
 *
 * Ids and URLs are URL-encoded as one segment, so their slashes and bars never split the route.
 * Pure and dependency-free (types only), so main, preload and renderer can all use it.
 */

import type { FeedNavigationState, FeedSection } from './types'

export const FEED_ROUTE_SECTIONS = ['topics', 'unread', 'starred', 'all', 'following'] as const

type Details = FeedNavigationState['details']

/** Scout's topic slugs: lower-case letters, digits and dashes */
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export function isTopicSlug(slug: string): boolean {
  return SLUG.test(slug)
}

function isFeedUrl(url: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(url)
}

export function buildFeedRoute(section: FeedSection, details: Details = null): string {
  let base = 'feed'
  if (section.startsWith('topic:')) base = `feed/topic/${section.slice('topic:'.length)}`
  else if (section.startsWith('feed:')) base = `feed/feed/${encodeURIComponent(section.slice('feed:'.length))}`
  else if (section !== 'topics' || details) base = `feed/${section}`
  if (!details) return base
  if (details.type === 'item') return `${base}/item/${encodeURIComponent(details.id)}`
  return `${base}/about/${details.slug}`
}

/**
 * Parses the segments after `feed` (already split on `/`, still encoded). Returns null for
 * anything malformed, so a bad link never lands on a half-valid state.
 */
export function parseFeedSegments(rest: string[]): { section: FeedSection; details: Details } | null {
  let section: FeedSection = 'topics'
  let i = 0
  if (rest[i] === 'topic') {
    const slug = rest[i + 1]
    if (slug === undefined || !isTopicSlug(slug)) return null
    section = `topic:${slug}`
    i += 2
  } else if (rest[i] === 'feed') {
    const url = rest[i + 1] !== undefined ? decode(rest[i + 1]) : null
    if (url === null || !isFeedUrl(url)) return null
    section = `feed:${url}`
    i += 2
  } else if (rest[i] !== undefined && (FEED_ROUTE_SECTIONS as readonly string[]).includes(rest[i])) {
    section = rest[i] as FeedSection
    i += 1
  }
  if (i === rest.length) return { section, details: null }

  const kind = rest[i]
  const value = rest[i + 1]
  if (value === undefined || i + 2 !== rest.length) return null
  if (kind === 'item') {
    const id = decode(value)
    if (!id || !id.includes('|')) return null
    return { section, details: { type: 'item', id } }
  }
  if (kind === 'about') {
    if (!isTopicSlug(value)) return null
    return { section, details: { type: 'topic', slug: value } }
  }
  return null
}

export function parseFeedRoute(route: string): { section: FeedSection; details: Details } | null {
  const segments = route.split('?')[0].split('/').filter(Boolean)
  if (segments[0] !== 'feed') return null
  return parseFeedSegments(segments.slice(1))
}
