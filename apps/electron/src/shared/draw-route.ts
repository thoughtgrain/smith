/**
 * Draw's routes (docs/draw/plan.md), in one place so the route parser, the route builders and the
 * navigation-state keys all agree.
 *
 *   draw                       the drawings in this workspace
 *   draw/drawing/<slug>        one drawing open on the canvas
 *
 * A slug is the drawing's folder name (packages/shared/src/drawings/storage.ts): lower-case
 * letters, digits and hyphens. Pure and dependency-free (types only), so main, preload and
 * renderer can all use it.
 */

import type { DrawNavigationState } from './types'

type Details = DrawNavigationState['details']

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/

export function isDrawingSlug(slug: string): boolean {
  return SLUG.test(slug)
}

export function buildDrawRoute(details: Details = null): string {
  return details ? `draw/drawing/${details.slug}` : 'draw'
}

/** Parses the segments after `draw`. Returns null for anything malformed. */
export function parseDrawSegments(rest: string[]): { details: Details } | null {
  if (rest.length === 0) return { details: null }
  if (rest.length !== 2 || rest[0] !== 'drawing' || !isDrawingSlug(rest[1]!)) return null
  return { details: { type: 'drawing', slug: rest[1]! } }
}

export function parseDrawRoute(route: string): { details: Details } | null {
  const segments = route.split('?')[0]!.split('/').filter(Boolean)
  if (segments[0] !== 'draw') return null
  return parseDrawSegments(segments.slice(1))
}
