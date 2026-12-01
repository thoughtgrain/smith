/**
 * Workbench's routes (docs/workbench/plan.md), in one place so the route parser, the route builders
 * and the navigation-state keys all agree.
 *
 *   workbench                                   Home: recent projects, New, Open a folder
 *   workbench/project/<id>                      a project, opening its last file
 *   workbench/project/<id>/file/<path>          a project with one file on the canvas
 *
 * A project id is the 16-hex-digit hash of its folder (packages/workbench/src/project/registry.ts).
 * The file path is URL-encoded as one segment, so its slashes never split the route.
 * Pure and dependency-free (types only), so main, preload and renderer can all use it.
 */

import type { WorkbenchNavigationState } from './types'

type Details = WorkbenchNavigationState['details']

const PROJECT_ID = /^[0-9a-f]{16}$/
/** A project-relative JSX or TSX path: no leading slash, no `..` segment, no backslashes */
const FILE = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[^\\\0]{1,512}\.(jsx|tsx)$/

export function isWorkbenchProjectId(id: string): boolean {
  return PROJECT_ID.test(id)
}

export function isWorkbenchFile(file: string): boolean {
  return FILE.test(file)
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export function buildWorkbenchRoute(details: Details = null): string {
  if (!details) return 'workbench'
  const base = `workbench/project/${details.projectId}`
  return details.file ? `${base}/file/${encodeURIComponent(details.file)}` : base
}

/**
 * Parses the segments after `workbench` (already split on `/`, still encoded). Returns null for
 * anything malformed, so a bad link never lands on a half-valid state.
 */
export function parseWorkbenchSegments(rest: string[]): { details: Details } | null {
  if (rest.length === 0) return { details: null }
  if (rest[0] !== 'project' || rest[1] === undefined || !isWorkbenchProjectId(rest[1])) return null
  const projectId = rest[1]
  if (rest.length === 2) return { details: { type: 'project', projectId } }
  if (rest[2] !== 'file' || rest[3] === undefined || rest.length !== 4) return null
  const file = decode(rest[3])
  if (file === null || !isWorkbenchFile(file)) return null
  return { details: { type: 'project', projectId, file } }
}

export function parseWorkbenchRoute(route: string): { details: Details } | null {
  const segments = route.split('?')[0].split('/').filter(Boolean)
  if (segments[0] !== 'workbench') return null
  return parseWorkbenchSegments(segments.slice(1))
}
