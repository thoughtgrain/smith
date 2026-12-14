/**
 * Moving, aligning and distributing layers. Each function returns ops; the
 * caller commits them, so every arrangement is one undo step.
 */

import { getNode, getPage, topmostOf } from '../model/tree.ts';
import type { Drawing, Vec } from '../model/types.ts';
import type { Op } from '../ops/ops.ts';
import { applyVector, invert } from './matrix.ts';
import { parentMatrix, unionBounds, worldBounds, type Box } from './transform.ts';

const round = (n: number) => Math.round(n * 1000) / 1000;

/** A move on the page, as the change to the node's own x and y in its parent */
function localDelta(doc: Drawing, id: string, world: Vec): Vec {
  try {
    return applyVector(invert(parentMatrix(doc, id)), world);
  } catch {
    return world;
  }
}

/** Moves layers by an offset on the page (nudges and drags). Layers inside a moving one move with it. */
export function moveBy(doc: Drawing, ids: readonly string[], dx: number, dy: number): Op[] {
  if (dx === 0 && dy === 0) return [];
  return topmostOf(doc, ids).flatMap(id => {
    const node = getNode(doc, id);
    if (!node || node.locked) return [];
    const d = localDelta(doc, id, { x: dx, y: dy });
    return [{ type: 'set', id, props: { x: round(node.x + d.x), y: round(node.y + d.y) } } as Op];
  });
}

export type Alignment = 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom';

/**
 * Aligns layers to the box around them, or a single layer to its parent
 * frame (as Figma does). A top-level single layer has nothing to align to.
 */
export function align(doc: Drawing, ids: readonly string[], to: Alignment): Op[] {
  const targets = topmostOf(doc, ids).filter(id => getNode(doc, id) && !getNode(doc, id)!.locked);
  let reference: Box | undefined;
  if (targets.length === 1) {
    const parent = getNode(doc, getNode(doc, targets[0]!)!.parent);
    if (!parent || getPage(doc, parent.id)) return [];
    reference = worldBounds(doc, parent.id);
  } else {
    reference = unionBounds(doc, targets);
  }
  if (!reference) return [];
  const ref = reference;
  return targets.flatMap(id => {
    const b = worldBounds(doc, id);
    let dx = 0;
    let dy = 0;
    if (to === 'left') dx = ref.x - b.x;
    if (to === 'center-h') dx = ref.x + ref.width / 2 - (b.x + b.width / 2);
    if (to === 'right') dx = ref.x + ref.width - (b.x + b.width);
    if (to === 'top') dy = ref.y - b.y;
    if (to === 'center-v') dy = ref.y + ref.height / 2 - (b.y + b.height / 2);
    if (to === 'bottom') dy = ref.y + ref.height - (b.y + b.height);
    return moveBy(doc, [id], dx, dy);
  });
}

/**
 * Spaces three or more layers so the gaps between them are equal, keeping
 * the first and last where they are (ordered by position, not paint order).
 */
export function distribute(doc: Drawing, ids: readonly string[], axis: 'h' | 'v'): Op[] {
  const targets = topmostOf(doc, ids).filter(id => getNode(doc, id) && !getNode(doc, id)!.locked);
  if (targets.length < 3) return [];
  const pos = (b: Box) => (axis === 'h' ? b.x : b.y);
  const size = (b: Box) => (axis === 'h' ? b.width : b.height);
  const items = targets.map(id => ({ id, b: worldBounds(doc, id) })).sort((a, b) => pos(a.b) - pos(b.b));
  const first = items[0]!.b;
  const last = items[items.length - 1]!.b;
  const total = items.reduce((sum, it) => sum + size(it.b), 0);
  const gap = (pos(last) + size(last) - pos(first) - total) / (items.length - 1);
  let cursor = pos(first) + size(first) + gap;
  const ops: Op[] = [];
  for (const it of items.slice(1, -1)) {
    const d = cursor - pos(it.b);
    ops.push(...(axis === 'h' ? moveBy(doc, [it.id], d, 0) : moveBy(doc, [it.id], 0, d)));
    cursor += size(it.b) + gap;
  }
  return ops;
}
