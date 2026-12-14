/**
 * What a click picks, and the small pieces of pointer maths the canvas shares with the keyboard.
 * Kept out of the component so the rules read in one place.
 */

import { getNode, getPage, hitTest, isContainer, type Drawing, type Vec } from '@craft-agent/draw'
import type { Viewport } from './useDrawingEditor'

export function toPage(v: Viewport, screen: Vec): Vec {
  return { x: (screen.x - v.x) / v.zoom, y: (screen.y - v.y) / v.zoom }
}

export function toScreen(v: Viewport, page: Vec): Vec {
  return { x: page.x * v.zoom + v.x, y: page.y * v.zoom + v.y }
}

/**
 * Which layer a click selects, from the path of layers under the pointer (top-level first):
 *
 * - Cmd-click goes straight to the deepest layer.
 * - A top-level frame is a board, so a click inside it picks what's on it, as in Figma; the frame
 *   itself is picked where nothing else is.
 * - Once a container's child is selected, clicks pick among that container's children (you've
 *   "entered" it), so a group's parts can be picked one after another.
 * - Otherwise a group is picked whole.
 */
export function pickFromHit(doc: Drawing, path: string[], selection: readonly string[], deep: boolean): string {
  if (deep) return path[path.length - 1]!
  // Entered containers: the parents of what's selected now
  const entered = new Set(selection.map(id => getNode(doc, id)?.parent).filter((p): p is string => !!p))
  for (let i = path.length - 1; i > 0; i--) {
    if (entered.has(path[i - 1]!)) return path[i]!
  }
  const top = getNode(doc, path[0]!)
  if (top?.type === 'frame' && getPage(doc, top.parent) && path.length > 1) return path[1]!
  return path[0]!
}

/** The layer one level deeper along a hit path than the current pick (double-click) */
export function deeperPick(path: string[], current: string): string | undefined {
  const i = path.indexOf(current)
  return i >= 0 ? path[i + 1] : undefined
}

export function hitAt(doc: Drawing, pageId: string, page: Vec, zoom: number): string[] | undefined {
  return hitTest(doc, pageId, page, { tolerance: 4 / zoom })
}

/** The container a keyboard "enter" goes into, and its first child */
export function firstChild(doc: Drawing, id: string): string | undefined {
  const node = getNode(doc, id)
  return node && isContainer(node) ? node.children[node.children.length - 1] : undefined
}

export type HandleHit =
  | { kind: 'resize'; handle: import('@craft-agent/draw').Handle }
  | { kind: 'rotate'; corner: Vec }

/** Handle positions on a box's corners (screen space), in the order nw, ne, se, sw */
export const CORNERS = ['nw', 'ne', 'se', 'sw'] as const
export const EDGES = ['n', 'e', 's', 'w'] as const

/** Handles are drawn 8px but take pointer hits over 16px, and the rotate zone just outside a corner */
export const HANDLE_DRAWN = 8
export const HANDLE_REACH = 8
export const ROTATE_REACH = 22
