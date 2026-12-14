/**
 * Shopping's routes (docs/shopping/plan.md), in one place so the route parser, the route builders
 * and the navigation-state keys all agree.
 *
 *   shopping                   Ask: start a search, and recent finds
 *   shopping/<section>         pickers, watching or quince
 *   shopping/page/<slug>       one picker or watch, full size
 *
 * A slug is the page's folder name (packages/shared/src/pages). Pure and dependency-free (types
 * only), so main, preload and renderer can all use it.
 */

import type { ShoppingNavigationState, ShoppingSection } from './types'

type Details = ShoppingNavigationState['details']

export const SHOPPING_SECTIONS: readonly ShoppingSection[] = ['pickers', 'watching', 'quince']

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/

export function isShoppingPageSlug(slug: string): boolean {
  return SLUG.test(slug)
}

export function isShoppingSection(v: string): v is ShoppingSection {
  return (SHOPPING_SECTIONS as readonly string[]).includes(v)
}

export function buildShoppingRoute(details: Details = null): string {
  if (!details) return 'shopping'
  return details.type === 'page' ? `shopping/page/${details.slug}` : `shopping/${details.section}`
}

/** Parses the segments after `shopping`. Returns null for anything malformed. */
export function parseShoppingSegments(rest: string[]): { details: Details } | null {
  if (rest.length === 0) return { details: null }
  if (rest.length === 1 && isShoppingSection(rest[0]!)) return { details: { type: 'section', section: rest[0] } }
  if (rest.length === 2 && rest[0] === 'page' && isShoppingPageSlug(rest[1]!)) return { details: { type: 'page', slug: rest[1]! } }
  return null
}

export function parseShoppingRoute(route: string): { details: Details } | null {
  const segments = route.split('?')[0]!.split('/').filter(Boolean)
  if (segments[0] !== 'shopping') return null
  return parseShoppingSegments(segments.slice(1))
}
