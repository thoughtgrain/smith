/**
 * Draw route round-trips: route string ⇄ NavigationState ⇄ panel key, through the same
 * touchpoints as Workbench, plus the rules that keep a malformed link from landing anywhere.
 */

import { describe, test, expect } from 'bun:test'
import { isCompoundRoute, parseCompoundRoute, parseRouteToNavigationState, buildRouteFromNavigationState } from '../route-parser'
import { getNavigationStateKey, parseNavigationStateKey, isDrawNavigation, type NavigationState } from '../types'
import { routes } from '../routes'
import { buildDrawRoute, parseDrawRoute } from '../draw-route'

describe('draw routes', () => {
  test('route builders', () => {
    expect(routes.view.draw()).toBe('draw')
    expect(routes.view.draw({ type: 'drawing', slug: 'checkout-flow' })).toBe('draw/drawing/checkout-flow')
  })

  test('draw is a compound route prefix', () => {
    expect(isCompoundRoute('draw')).toBe(true)
    expect(isCompoundRoute('draw/drawing/a')).toBe(true)
  })

  test('bare draw opens the drawings', () => {
    const state = parseRouteToNavigationState('draw')
    expect(state).toEqual({ navigator: 'draw', details: null })
    expect(state && isDrawNavigation(state)).toBe(true)
  })

  const states: NavigationState[] = [
    { navigator: 'draw', details: null },
    { navigator: 'draw', details: { type: 'drawing', slug: 'checkout-flow-2' } },
  ]

  test.each(states.map(s => [getNavigationStateKey(s), s] as const))('round-trips %s', (_key, state) => {
    const route = buildRouteFromNavigationState(state)
    expect(parseRouteToNavigationState(route)).toEqual(state)
    expect(parseNavigationStateKey(getNavigationStateKey(state))).toEqual(state)
    expect(parseCompoundRoute(route)?.navigator).toBe('draw')
  })

  test('malformed routes are rejected', () => {
    expect(parseDrawRoute('draw/drawing/Upper')).toBeNull()
    expect(parseDrawRoute('draw/drawing/..')).toBeNull()
    expect(parseDrawRoute('draw/drawing/a/extra')).toBeNull()
    expect(parseDrawRoute('draw/elsewhere')).toBeNull()
    expect(parseDrawRoute('draw/drawing/%2E%2E')).toBeNull()
  })

  test('a bad stored key falls back to the drawings', () => {
    expect(parseNavigationStateKey('draw/drawing/NOPE')).toEqual({ navigator: 'draw', details: null })
  })

  test('build and parse agree', () => {
    for (const s of states) {
      if (s.navigator !== 'draw') continue
      expect(parseDrawRoute(buildDrawRoute(s.details))).toEqual({ details: s.details })
    }
  })
})
