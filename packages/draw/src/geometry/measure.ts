/**
 * Redlines: the distances between two layers' boxes, the way Figma shows them when you hold
 * Option and point at another layer, and always in Dev Mode.
 *
 * Inside: when one box holds the other, four lines run from the inner box's edges out to the
 * outer box's (padding, in effect). Apart: one line per axis across the gap between them, drawn
 * through the middle of where they overlap on the other axis, or from the nearer edge when they
 * don't. Overlapping boxes measure the distances between matching edges that differ.
 */

import type { Box } from './transform.ts';

export interface Measure {
  /** Line ends, in page units */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Its length, rounded to two decimals for the label */
  length: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const contains = (o: Box, i: Box) => i.x >= o.x && i.y >= o.y && i.x + i.width <= o.x + o.width && i.y + i.height <= o.y + o.height;

function line(x1: number, y1: number, x2: number, y2: number): Measure {
  return { x1, y1, x2, y2, length: r2(Math.hypot(x2 - x1, y2 - y1)) };
}

/** The lines from `a` (usually the selection) to `b` (what the pointer is over); none for the same box */
export function measureBetween(a: Box, b: Box): Measure[] {
  const out: Measure[] = [];
  const keep = (m: Measure) => { if (m.length > 0) out.push(m); };
  const [inner, outer] = contains(b, a) ? [a, b] : contains(a, b) ? [b, a] : [null, null];
  if (inner && outer) {
    const cx = inner.x + inner.width / 2;
    const cy = inner.y + inner.height / 2;
    keep(line(cx, outer.y, cx, inner.y));
    keep(line(cx, inner.y + inner.height, cx, outer.y + outer.height));
    keep(line(outer.x, cy, inner.x, cy));
    keep(line(inner.x + inner.width, cy, outer.x + outer.width, cy));
    return out;
  }

  // Along x: the gap between them, or (when they overlap on x) nothing on this axis
  const overlapY = [Math.max(a.y, b.y), Math.min(a.y + a.height, b.y + b.height)] as const;
  const midY = overlapY[0] < overlapY[1] ? (overlapY[0] + overlapY[1]) / 2 : a.y + a.height / 2;
  if (a.x + a.width <= b.x) keep(line(a.x + a.width, midY, b.x, midY));
  else if (b.x + b.width <= a.x) keep(line(b.x + b.width, midY, a.x, midY));

  const overlapX = [Math.max(a.x, b.x), Math.min(a.x + a.width, b.x + b.width)] as const;
  const midX = overlapX[0] < overlapX[1] ? (overlapX[0] + overlapX[1]) / 2 : a.x + a.width / 2;
  if (a.y + a.height <= b.y) keep(line(midX, a.y + a.height, midX, b.y));
  else if (b.y + b.height <= a.y) keep(line(midX, b.y + b.height, midX, a.y));

  // Overlapping without either holding the other: the edge offsets that differ
  if (out.length === 0) {
    if (a.x !== b.x) keep(line(Math.min(a.x, b.x), midY, Math.max(a.x, b.x), midY));
    if (a.y !== b.y) keep(line(midX, Math.min(a.y, b.y), midX, Math.max(a.y, b.y)));
  }
  return out;
}
