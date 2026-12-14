import { describe, it, expect } from 'bun:test'
import { buildCompoundRoute, parseCompoundRoute, parseRouteToNavigationState, buildRouteFromNavigationState } from '../route-parser'
import { routes } from '../routes'
import { getNavigationStateKey, parseNavigationStateKey } from '../types'

describe('Shopping routes', () => {
  it('builds and parses Ask, a section and a page', () => {
    for (const [details, route] of [
      [null, 'shopping'],
      [{ type: 'section', section: 'watching' }, 'shopping/watching'],
      [{ type: 'page', slug: 'rain-boots' }, 'shopping/page/rain-boots'],
    ] as const) {
      expect(routes.view.shopping(details)).toBe(route)
      expect(parseRouteToNavigationState(route)).toEqual({ navigator: 'shopping', details })
      const compound = parseCompoundRoute(route)!
      expect(buildCompoundRoute(compound)).toBe(route)
      expect(buildRouteFromNavigationState({ navigator: 'shopping', details })).toBe(route)
      expect(parseNavigationStateKey(getNavigationStateKey({ navigator: 'shopping', details }))).toEqual({ navigator: 'shopping', details })
    }
  })

  it('refuses malformed routes', () => {
    expect(parseCompoundRoute('shopping/cart')).toBeNull()
    expect(parseCompoundRoute('shopping/page/../x')).toBeNull()
    expect(parseCompoundRoute('shopping/page/Bad Slug')).toBeNull()
  })
})
