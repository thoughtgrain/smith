/**
 * Feed route round-trips: route string ⇄ NavigationState ⇄ panel key, through the same
 * touchpoints as Writing, plus the rules that keep a malformed link from landing anywhere.
 */

import { describe, test, expect } from 'bun:test'
import {
  isCompoundRoute,
  parseCompoundRoute,
  parseRouteToNavigationState,
  buildRouteFromNavigationState,
} from '../route-parser'
import {
  getNavigationStateKey,
  parseNavigationStateKey,
  isFeedNavigation,
  type NavigationState,
} from '../types'
import { routes } from '../routes'
import { buildFeedRoute, parseFeedRoute } from '../feed-route'

const ITEM = 'wcag-3|https://accessiblebydefault.com/outcome-scoring?ref=rss'

describe('feed routes', () => {
  test('route builders', () => {
    expect(routes.view.feed()).toBe('feed')
    expect(routes.view.feed('unread')).toBe('feed/unread')
    expect(routes.view.feed('topic:wcag-3')).toBe('feed/topic/wcag-3')
    expect(routes.view.feed('feed:https://example.com/feed.xml')).toBe('feed/feed/https%3A%2F%2Fexample.com%2Ffeed.xml')
    expect(routes.view.feed('unread', { type: 'item', id: ITEM })).toBe(`feed/unread/item/${encodeURIComponent(ITEM)}`)
    expect(routes.view.feed('topics', { type: 'topic', slug: 'wcag-3' })).toBe('feed/topics/about/wcag-3')
  })

  test('feed is a compound route prefix', () => {
    expect(isCompoundRoute('feed')).toBe(true)
    expect(isCompoundRoute('feed/unread')).toBe(true)
  })

  test('bare feed opens Topics with nothing selected', () => {
    const state = parseRouteToNavigationState('feed')
    expect(state).toEqual({ navigator: 'feed', section: 'topics', details: null })
    expect(state && isFeedNavigation(state)).toBe(true)
  })

  const states: NavigationState[] = [
    { navigator: 'feed', section: 'topics', details: null },
    { navigator: 'feed', section: 'unread', details: null },
    { navigator: 'feed', section: 'following', details: { type: 'item', id: '~following|https://kerning.club/post/1' } },
    { navigator: 'feed', section: 'topic:wcag-3', details: { type: 'item', id: ITEM } },
    { navigator: 'feed', section: 'feed:https://example.com/a/feed?x=1', details: null },
    { navigator: 'feed', section: 'topics', details: { type: 'topic', slug: 'on-device-llms' } },
  ]

  test.each(states.map(s => [getNavigationStateKey(s), s] as const))('round-trips %s', (_key, state) => {
    const route = buildRouteFromNavigationState(state)
    expect(parseRouteToNavigationState(route)).toEqual(state)
    expect(parseNavigationStateKey(getNavigationStateKey(state))).toEqual(state)
    expect(parseCompoundRoute(route)?.navigator).toBe('feed')
  })

  test('malformed routes are rejected', () => {
    expect(parseFeedRoute('feed/topic/Not A Slug')).toBeNull()
    expect(parseFeedRoute('feed/topic/../x')).toBeNull()
    expect(parseFeedRoute('feed/feed/javascript%3Aalert(1)')).toBeNull()
    expect(parseFeedRoute('feed/unread/item/no-bar')).toBeNull()
    expect(parseFeedRoute('feed/unread/item/%E0%A4%A')).toBeNull()
    expect(parseFeedRoute('feed/unread/about/x/extra')).toBeNull()
    expect(parseFeedRoute('feed/unread/elsewhere/x')).toBeNull()
  })

  test('an unknown section falls back to Topics in a stored key', () => {
    expect(parseNavigationStateKey('feed/topic/Bad Slug')).toEqual({ navigator: 'feed', section: 'topics', details: null })
  })

  test('build and parse agree', () => {
    for (const s of states) {
      if (s.navigator !== 'feed') continue
      expect(parseFeedRoute(buildFeedRoute(s.section, s.details))).toEqual({ section: s.section, details: s.details })
    }
  })
})
