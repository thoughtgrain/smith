import { describe, it, expect } from 'bun:test'
import { buildCompoundRoute, parseCompoundRoute, parseRouteToNavigationState, buildRouteFromNavigationState } from '../route-parser'
import { routes } from '../routes'
import { getNavigationStateKey, parseNavigationStateKey } from '../types'

describe('Home route', () => {
  it('builds and parses', () => {
    const state = { navigator: 'home', details: null } as const
    expect(routes.view.home()).toBe('home')
    expect(parseRouteToNavigationState('home')).toEqual(state)
    expect(buildCompoundRoute(parseCompoundRoute('home')!)).toBe('home')
    expect(buildRouteFromNavigationState(state)).toBe('home')
    expect(parseNavigationStateKey(getNavigationStateKey(state))).toEqual(state)
  })

  it('has no details', () => {
    expect(parseCompoundRoute('home/anything')).toBeNull()
  })
})
