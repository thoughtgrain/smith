/**
 * Writing (Newt) route round-trips: route string ⇄ NavigationState ⇄ panel key, through the
 * same touchpoints as Pages, plus the path rules that keep a link from escaping the library.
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
  isWritingNavigation,
  type NavigationState,
} from '../types'
import { routes } from '../routes'
import { buildWritingRoute, isSafeLibraryPath, parseWritingRoute } from '../writing-route'

describe('writing routes', () => {
  test('route builders', () => {
    expect(routes.view.writing()).toBe('writing')
    expect(routes.view.writing('drafts')).toBe('writing/drafts')
    expect(routes.view.writing('today', { type: 'day', date: '2026-11-25' })).toBe('writing/today/day/2026-11-25')
    expect(routes.view.writing('drafts', { type: 'draft', path: 'essays/a lighter today.md' }))
      .toBe('writing/drafts/draft/essays%2Fa%20lighter%20today.md')
    expect(routes.view.writing('folder:Essays/2026')).toBe('writing/folder/Essays%2F2026')
  })

  test('writing is a compound route prefix', () => {
    expect(isCompoundRoute('writing')).toBe(true)
    expect(isCompoundRoute('writing/drafts')).toBe(true)
  })

  test('bare writing opens Today with nothing selected', () => {
    const state = parseRouteToNavigationState('writing')
    expect(state).toEqual({ navigator: 'writing', section: 'today', details: null })
    expect(state && isWritingNavigation(state)).toBe(true)
  })

  test('parses sections, folders, drafts and days', () => {
    expect(parseRouteToNavigationState('writing/starred')).toEqual({ navigator: 'writing', section: 'starred', details: null })
    expect(parseRouteToNavigationState('writing/folder/Essays%2F2026')).toEqual({ navigator: 'writing', section: 'folder:Essays/2026', details: null })
    expect(parseRouteToNavigationState('writing/drafts/draft/essays%2Fnewt.md')).toEqual({
      navigator: 'writing', section: 'drafts', details: { type: 'draft', path: 'essays/newt.md' },
    })
    expect(parseRouteToNavigationState('writing/today/day/2026-11-25')).toEqual({
      navigator: 'writing', section: 'today', details: { type: 'day', date: '2026-11-25' },
    })
  })

  test('rejects malformed routes and paths outside the library', () => {
    for (const bad of [
      'writing/nowhere',
      'writing/drafts/draft',
      'writing/drafts/draft/a.md/extra',
      'writing/today/day/25-11-2026',
      'writing/drafts/draft/..%2Fsecrets.md',
      'writing/drafts/draft/%2Fetc%2Fpasswd',
      'writing/folder/a%2F..%2F..',
      'writing/drafts/draft/%E0%A4%A',
    ]) {
      expect(parseCompoundRoute(bad)).toBeNull()
    }
    expect(isSafeLibraryPath('essays/newt.md')).toBe(true)
    expect(isSafeLibraryPath('essays//newt.md')).toBe(false)
    expect(isSafeLibraryPath('C:\\notes.md')).toBe(false)
  })

  test('round-trips route ⇄ navigation state ⇄ panel key', () => {
    const states: NavigationState[] = [
      { navigator: 'writing', section: 'today', details: null },
      { navigator: 'writing', section: 'daily', details: { type: 'day', date: '2026-11-24' } },
      { navigator: 'writing', section: 'folder:Accessibility notes', details: { type: 'draft', path: 'Accessibility notes/focus rings.md' } },
      { navigator: 'writing', section: 'today', details: { type: 'draft', path: 'a lighter today.md' } },
    ]
    for (const state of states) {
      const route = buildRouteFromNavigationState(state)
      expect(parseRouteToNavigationState(route)).toEqual(state)
      expect(parseNavigationStateKey(getNavigationStateKey(state))).toEqual(state)
      expect(parseWritingRoute(buildWritingRoute(
        (state as Extract<NavigationState, { navigator: 'writing' }>).section,
        (state as Extract<NavigationState, { navigator: 'writing' }>).details,
      ))).toEqual({ section: (state as any).section, details: (state as any).details })
    }
  })
})
