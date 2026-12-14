/**
 * Where layers are on the page: local and world matrices, corners, bounds.
 */

import { getNode, getPage } from '../model/tree.ts';
import type { Drawing, DrawNode, Vec } from '../model/types.ts';
import { apply, IDENTITY, multiply, rotate, translate, type Matrix } from './matrix.ts';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** From the node's own coordinates (0,0 to width,height) to its parent's */
export function localMatrix(node: Pick<DrawNode, 'x' | 'y' | 'width' | 'height' | 'rotation'>): Matrix {
  const base = translate(node.x, node.y);
  if (!node.rotation) return base;
  const cx = node.width / 2;
  const cy = node.height / 2;
  return multiply(base, multiply(translate(cx, cy), multiply(rotate(node.rotation), translate(-cx, -cy))));
}

/** From the node's own coordinates to the page's */
export function worldMatrix(doc: Drawing, id: string): Matrix {
  let m: Matrix = IDENTITY;
  let current = getNode(doc, id);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    m = multiply(localMatrix(current), m);
    if (getPage(doc, current.parent)) break;
    current = getNode(doc, current.parent);
  }
  return m;
}

/** The parent's world matrix: identity for a top-level layer */
export function parentMatrix(doc: Drawing, id: string): Matrix {
  const node = getNode(doc, id);
  if (!node || getPage(doc, node.parent)) return IDENTITY;
  return worldMatrix(doc, node.parent);
}

/** The four corners of the node's box on the page, clockwise from top-left */
export function worldCorners(doc: Drawing, id: string): [Vec, Vec, Vec, Vec] {
  const node = getNode(doc, id);
  if (!node) throw new Error(`No layer ${id}`);
  const m = worldMatrix(doc, id);
  return [
    apply(m, { x: 0, y: 0 }),
    apply(m, { x: node.width, y: 0 }),
    apply(m, { x: node.width, y: node.height }),
    apply(m, { x: 0, y: node.height }),
  ];
}

export function boxOfPoints(points: readonly Vec[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** The axis-aligned box around the node on the page */
export function worldBounds(doc: Drawing, id: string): Box {
  return boxOfPoints(worldCorners(doc, id));
}

/** The box around several layers, or undefined for none */
export function unionBounds(doc: Drawing, ids: readonly string[]): Box | undefined {
  const known = ids.filter(id => getNode(doc, id));
  if (known.length === 0) return undefined;
  return boxOfPoints(known.flatMap(id => worldCorners(doc, id)));
}

export function intersects(a: Box, b: Box): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

export function contains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}
