/**
 * Screen-space helpers for editing a path's vector network on the canvas: where its points and
 * handles are drawn, and the size and place of a closed area.
 */

import {
  apply as applyMatrix, endsAt, handleOf,
  type EdgeEndName, type Face, type Matrix, type Vec, type VectorNetwork,
} from '@craft-agent/draw'
import { toScreen } from './gestures'

type Viewport = { x: number; y: number; zoom: number }

export interface ScreenHandle {
  edge: number
  end: EdgeEndName
  vertex: number
  /** The handle's tip, on screen */
  at: Vec
  /** Its vertex, on screen */
  anchor: Vec
}

export interface ScreenPoints {
  vertices: Vec[]
  handles: ScreenHandle[]
}

/** A network's vertices and handles in screen space, through the layer's matrix and the view */
export function screenPoints(net: VectorNetwork, m: Matrix, viewport: Viewport): ScreenPoints {
  const on = (p: Vec) => toScreen(viewport, applyMatrix(m, p))
  const vertices = net.vertices.map(on)
  const handles: ScreenHandle[] = []
  net.edges.forEach((e, edge) => {
    for (const end of ['a', 'b'] as const) {
      const h = handleOf(e, end)
      if (!h) continue
      const vertex = end === 'a' ? e.a : e.b
      const v = net.vertices[vertex]!
      handles.push({ edge, end, vertex, at: on({ x: v.x + h.x, y: v.y + h.y }), anchor: vertices[vertex]! })
    }
  })
  return { vertices, handles }
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** A face's box, in the layer's own coordinates */
export function faceBox(face: Face): { x: number; y: number; width: number; height: number } {
  const xs = face.ring.map(p => p.x)
  const ys = face.ring.map(p => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/** How many edges meet at a vertex */
export function linesAt(net: VectorNetwork, v: number): number {
  return endsAt(net, v).length
}
