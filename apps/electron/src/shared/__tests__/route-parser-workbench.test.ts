/**
 * Workbench route round-trips: route string ⇄ NavigationState ⇄ panel key, through the same
 * touchpoints as Feed, plus the rules that keep a malformed link from landing anywhere.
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
  isWorkbenchNavigation,
  type NavigationState,
} from '../types'
import { routes } from '../routes'
import { buildWorkbenchRoute, parseWorkbenchRoute } from '../workbench-route'

const ID = '0123456789abcdef'

describe('workbench routes', () => {
  test('route builders', () => {
    expect(routes.view.workbench()).toBe('workbench')
    expect(routes.view.workbench({ type: 'project', projectId: ID })).toBe(`workbench/project/${ID}`)
    expect(routes.view.workbench({ type: 'project', projectId: ID, file: 'src/components/Card.tsx' }))
      .toBe(`workbench/project/${ID}/file/src%2Fcomponents%2FCard.tsx`)
  })

  test('workbench is a compound route prefix', () => {
    expect(isCompoundRoute('workbench')).toBe(true)
    expect(isCompoundRoute(`workbench/project/${ID}`)).toBe(true)
  })

  test('bare workbench opens Home', () => {
    const state = parseRouteToNavigationState('workbench')
    expect(state).toEqual({ navigator: 'workbench', details: null })
    expect(state && isWorkbenchNavigation(state)).toBe(true)
  })

  const states: NavigationState[] = [
    { navigator: 'workbench', details: null },
    { navigator: 'workbench', details: { type: 'project', projectId: ID } },
    { navigator: 'workbench', details: { type: 'project', projectId: ID, file: 'src/components/Card.tsx' } },
    { navigator: 'workbench', details: { type: 'project', projectId: ID, file: 'app/(marketing)/page with space.tsx' } },
  ]

  test.each(states.map(s => [getNavigationStateKey(s), s] as const))('round-trips %s', (_key, state) => {
    const route = buildRouteFromNavigationState(state)
    expect(parseRouteToNavigationState(route)).toEqual(state)
    expect(parseNavigationStateKey(getNavigationStateKey(state))).toEqual(state)
    expect(parseCompoundRoute(route)?.navigator).toBe('workbench')
  })

  test('malformed routes are rejected', () => {
    expect(parseWorkbenchRoute('workbench/project/NOTHEX')).toBeNull()
    expect(parseWorkbenchRoute(`workbench/project/${ID}/file/..%2F..%2Fetc%2Fpasswd.tsx`)).toBeNull()
    expect(parseWorkbenchRoute(`workbench/project/${ID}/file/%2Fabs.tsx`)).toBeNull()
    expect(parseWorkbenchRoute(`workbench/project/${ID}/file/styles.css`)).toBeNull()
    expect(parseWorkbenchRoute(`workbench/project/${ID}/file/%E0%A4%A`)).toBeNull()
    expect(parseWorkbenchRoute(`workbench/project/${ID}/file/a.tsx/extra`)).toBeNull()
    expect(parseWorkbenchRoute(`workbench/elsewhere`)).toBeNull()
  })

  test('a bad stored key falls back to Home', () => {
    expect(parseNavigationStateKey('workbench/project/nope')).toEqual({ navigator: 'workbench', details: null })
  })

  test('build and parse agree', () => {
    for (const s of states) {
      if (s.navigator !== 'workbench') continue
      expect(parseWorkbenchRoute(buildWorkbenchRoute(s.details))).toEqual({ details: s.details })
    }
  })
})
