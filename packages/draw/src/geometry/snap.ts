/**
 * Snapping a moving box or a dragged handle to the edges and centres of the
 * layers around it, and the guides to draw while it does.
 */

import { getNode, getPage } from '../model/tree.ts';
import type { Drawing, Vec } from '../model/types.ts';
import { worldBounds, type Box } from './transform.ts';
import { gridSnapBoxes } from './grids.ts';

export interface Guide {
  axis: 'x' | 'y';
  /** The page coordinate the guide sits on */
  at: number;
  /** Its extent along the other axis */
  from: number;
  to: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
}

const xs = (b: Box) => [b.x, b.x + b.width / 2, b.x + b.width];
const ys = (b: Box) => [b.y, b.y + b.height / 2, b.y + b.height];

/** The smallest offset from any of `from` to any of `to`, within the threshold */
function nearest(from: number[], to: number[], threshold: number): number | undefined {
  let best: number | undefined;
  for (const f of from) {
    for (const t of to) {
      const d = t - f;
      if (Math.abs(d) <= threshold && (best === undefined || Math.abs(d) < Math.abs(best))) best = d;
    }
  }
  return best;
}

const EPS = 1e-6;

function guidesFor(moved: Box, targets: Box[]): Guide[] {
  const guides: Guide[] = [];
  for (const t of targets) {
    for (const m of xs(moved)) {
      if (xs(t).some(v => Math.abs(v - m) < EPS)) {
        guides.push({ axis: 'x', at: m, from: Math.min(moved.y, t.y), to: Math.max(moved.y + moved.height, t.y + t.height) });
      }
    }
    for (const m of ys(moved)) {
      if (ys(t).some(v => Math.abs(v - m) < EPS)) {
        guides.push({ axis: 'y', at: m, from: Math.min(moved.x, t.x), to: Math.max(moved.x + moved.width, t.x + t.width) });
      }
    }
  }
  // One guide per line, spanning everything that lines up on it.
  const merged = new Map<string, Guide>();
  for (const g of guides) {
    const key = `${g.axis}:${Math.round(g.at * 1000)}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, from: Math.min(prev.from, g.from), to: Math.max(prev.to, g.to) } : g);
  }
  return [...merged.values()];
}

/**
 * Snaps a moving box: each axis independently moves by the smallest offset
 * that lines one of its edges or its centre up with a target's. `threshold`
 * is in page units (screen pixels ÷ zoom).
 */
export function snapBox(moving: Box, targets: readonly Box[], threshold: number): SnapResult {
  const dx = nearest(xs(moving), targets.flatMap(xs), threshold) ?? 0;
  const dy = nearest(ys(moving), targets.flatMap(ys), threshold) ?? 0;
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return { dx, dy, guides: guidesFor(moved, [...targets]) };
}

/** Snaps one point (a resize handle, a pen point) to the targets' edges and centres */
export function snapPoint(p: Vec, targets: readonly Box[], threshold: number): SnapResult {
  return snapBox({ x: p.x, y: p.y, width: 0, height: 0 }, targets, threshold);
}

/** Rounds to the pixel grid (or any step) */
export function snapToGrid(value: number, step = 1): number {
  return Math.round(value / step) * step;
}

/**
 * What a selection snaps to: the visible layers that share a parent with it,
 * that parent frame's own box, and its visible layout grids. Layers inside the moving ones are left out.
 */
export function snapTargets(doc: Drawing, movingIds: readonly string[]): Box[] {
  const moving = new Set(movingIds);
  const parents = new Set(movingIds.map(id => getNode(doc, id)?.parent).filter((p): p is string => !!p));
  const boxes: Box[] = [];
  for (const parentId of parents) {
    const page = getPage(doc, parentId);
    const parent = page ? undefined : getNode(doc, parentId);
    if (parent?.type === 'frame') {
      const frame = worldBounds(doc, parentId);
      boxes.push(frame);
      // Rotated frames' grids don't line up with page axes, so only square-on frames snap to them
      if (!parent.rotation) boxes.push(...gridSnapBoxes(parent.grids, frame));
    }
    const siblings = page?.children ?? (parent && 'children' in parent ? parent.children : []);
    for (const id of siblings) {
      const node = getNode(doc, id);
      if (node && node.visible && !moving.has(id)) boxes.push(worldBounds(doc, id));
    }
  }
  return boxes;
}
