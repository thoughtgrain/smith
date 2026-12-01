/**
 * Canvas geometry: hit testing against the boxes frames report, and the pan and zoom transform.
 * Pure, so the overlay never waits on a frame and the math is testable.
 */

import type { NodeBox } from './protocol'

export interface Point {
  x: number
  y: number
}

export interface Viewport {
  /** Screen pixels per canvas pixel */
  zoom: number
  /** Where canvas (0, 0) sits on screen */
  panX: number
  panY: number
}

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export function toCanvas(p: Point, v: Viewport): Point {
  return { x: (p.x - v.panX) / v.zoom, y: (p.y - v.panY) / v.zoom }
}

export function toScreen(p: Point, v: Viewport): Point {
  return { x: p.x * v.zoom + v.panX, y: p.y * v.zoom + v.panY }
}

/** Zooms about a screen point, so what's under the pointer stays under it */
export function zoomAt(v: Viewport, screen: Point, nextZoom: number): Viewport {
  const zoom = clampZoom(nextZoom)
  const anchor = toCanvas(screen, v)
  return { zoom, panX: screen.x - anchor.x * zoom, panY: screen.y - anchor.y * zoom }
}

export function contains(box: NodeBox, p: Point): boolean {
  return p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
}

/**
 * The node under a point in frame coordinates: the smallest box that contains it, so the deepest
 * layer wins. On a tie the later box wins, since frames report in document order (a child after
 * its parent). Zero-size boxes never match.
 */
export function hitTest(boxes: readonly NodeBox[], p: Point): NodeBox | null {
  let best: NodeBox | null = null
  let bestArea = Infinity
  for (const box of boxes) {
    if (box.w <= 0 || box.h <= 0 || !contains(box, p)) continue
    const area = box.w * box.h
    if (area <= bestArea) {
      best = box
      bestArea = area
    }
  }
  return best
}

/** Boxes by id, for drawing the selection without searching */
export function indexBoxes(boxes: readonly NodeBox[]): Map<string, NodeBox> {
  return new Map(boxes.map(b => [b.id, b]))
}
