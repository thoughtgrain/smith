/**
 * Newt's Writing view routes, in one place so the route parser, the route builders and the
 * navigation-state keys all agree.
 *
 *   writing                               Today (the default section)
 *   writing/<section>                     today | drafts | daily | starred | pinned | recent
 *   writing/folder/<path>                 a folder in the writing library
 *   <any of those>/draft/<path>           a draft open on the right
 *   <any of those>/day/<yyyy-mm-dd>       a day's note open on the right
 *
 * Paths are library-relative and URL-encoded as one segment, so a folder's slashes never split
 * the route. Pure and dependency-free (types only), so main, preload and renderer can all use it.
 */

import type { WritingNavigationState, WritingSection } from './types'

export const WRITING_ROUTE_SECTIONS = ['today', 'drafts', 'daily', 'starred', 'pinned', 'recent'] as const

type Details = WritingNavigationState['details']

const DAY = /^\d{4}-\d{2}-\d{2}$/

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/** A library-relative path is safe when it has no empty, `.` or `..` parts and isn't absolute. */
export function isSafeLibraryPath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false
  return path.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

export function buildWritingRoute(section: WritingSection, details: Details = null): string {
  let base = 'writing'
  if (section.startsWith('folder:')) {
    base = `writing/folder/${encodeURIComponent(section.slice('folder:'.length))}`
  } else if (section !== 'today' || details) {
    base = `writing/${section}`
  }
  if (!details) return base
  if (details.type === 'draft') return `${base}/draft/${encodeURIComponent(details.path)}`
  return `${base}/day/${details.date}`
}

/**
 * Parses the segments after `writing` (already split on `/`, still encoded). Returns null for
 * anything malformed, so a bad link never lands on a half-valid state.
 */
export function parseWritingSegments(rest: string[]): { section: WritingSection; details: Details } | null {
  let section: WritingSection = 'today'
  let i = 0
  if (rest[i] === 'folder') {
    const folder = rest[i + 1] !== undefined ? decode(rest[i + 1]) : null
    if (folder === null || !isSafeLibraryPath(folder)) return null
    section = `folder:${folder}`
    i += 2
  } else if (rest[i] !== undefined && (WRITING_ROUTE_SECTIONS as readonly string[]).includes(rest[i])) {
    section = rest[i] as WritingSection
    i += 1
  }
  if (i === rest.length) return { section, details: null }

  const kind = rest[i]
  const value = rest[i + 1]
  if (value === undefined || i + 2 !== rest.length) return null
  if (kind === 'draft') {
    const path = decode(value)
    if (path === null || !isSafeLibraryPath(path)) return null
    return { section, details: { type: 'draft', path } }
  }
  if (kind === 'day') {
    if (!DAY.test(value)) return null
    return { section, details: { type: 'day', date: value } }
  }
  return null
}

export function parseWritingRoute(route: string): { section: WritingSection; details: Details } | null {
  const segments = route.split('?')[0].split('/').filter(Boolean)
  if (segments[0] !== 'writing') return null
  return parseWritingSegments(segments.slice(1))
}
