/**
 * Path geometry: exact bounds of curves, flattening to polylines, hit testing
 * on the outline and the fill, and keeping a path layer's box snug around its
 * points as the pen adds them.
 */

import type { PathNode, PathPoint, SubPath, Vec } from '../model/types.ts';

export interface Segment {
  p0: Vec;
  c1: Vec;
  c2: Vec;
  p1: Vec;
  /** false for a straight segment (no handles on either end) */
  curve: boolean;
}

const abs = (p: PathPoint, h: Vec | undefined): Vec => (h ? { x: p.x + h.x, y: p.y + h.y } : { x: p.x, y: p.y });

/** Each subpath's segments, the closing one included when the subpath is closed */
export function segments(sp: SubPath): Segment[] {
  const out: Segment[] = [];
  const pts = sp.points;
  const seg = (a: PathPoint, b: PathPoint) => out.push({ p0: { x: a.x, y: a.y }, c1: abs(a, a.out), c2: abs(b, b.in), p1: { x: b.x, y: b.y }, curve: !!(a.out || b.in) });
  for (let i = 1; i < pts.length; i++) seg(pts[i - 1]!, pts[i]!);
  if (sp.closed && pts.length > 1) seg(pts[pts.length - 1]!, pts[0]!);
  return out;
}

export function pointOnSegment(s: Segment, t: number): Vec {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * s.p0.x + b * s.c1.x + c * s.c2.x + d * s.p1.x, y: a * s.p0.y + b * s.c1.y + c * s.c2.y + d * s.p1.y };
}

/** Where a cubic's derivative is zero on one axis, within (0, 1) */
function extrema(p0: number, c1: number, c2: number, p1: number): number[] {
  const a = -p0 + 3 * c1 - 3 * c2 + p1;
  const b = 2 * (p0 - 2 * c1 + c2);
  const c = c1 - p0;
  const ts: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) ts.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const r = Math.sqrt(disc);
      ts.push((-b + r) / (2 * a), (-b - r) / (2 * a));
    }
  }
  return ts.filter(t => t > 0 && t < 1);
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The exact box around the drawn path (curves included, handles not) */
export function pathBounds(subpaths: readonly SubPath[]): Bounds | undefined {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const sp of subpaths) {
    for (const p of sp.points) {
      xs.push(p.x);
      ys.push(p.y);
    }
    for (const s of segments(sp)) {
      if (!s.curve) continue;
      for (const t of [...extrema(s.p0.x, s.c1.x, s.c2.x, s.p1.x), ...extrema(s.p0.y, s.c1.y, s.c2.y, s.p1.y)]) {
        const p = pointOnSegment(s, t);
        xs.push(p.x);
        ys.push(p.y);
      }
    }
  }
  if (xs.length === 0) return undefined;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Moves a path's points so its box starts at 0,0, and returns the layer
 * position and size that keep it in the same place. `x`/`y` are where the
 * points' origin sits in the parent now. (Unrotated paths; the pen only
 * draws unrotated ones.)
 */
export function normalizePath(x: number, y: number, subpaths: SubPath[]): { x: number; y: number; width: number; height: number; subpaths: SubPath[] } {
  const b = pathBounds(subpaths) ?? { x: 0, y: 0, width: 0, height: 0 };
  const shifted = subpaths.map(sp => ({
    ...sp,
    points: sp.points.map(p => ({ ...p, x: r3(p.x - b.x), y: r3(p.y - b.y) })),
  }));
  return { x: r3(x + b.x), y: r3(y + b.y), width: r3(b.width), height: r3(b.height), subpaths: shifted };
}

/** A subpath as a polyline; curves split into `steps` pieces */
export function flatten(sp: SubPath, steps = 16): Vec[] {
  const pts: Vec[] = [];
  const segs = segments(sp);
  if (segs.length === 0) return sp.points.map(p => ({ x: p.x, y: p.y }));
  pts.push(segs[0]!.p0);
  for (const s of segs) {
    if (!s.curve) pts.push(s.p1);
    else for (let i = 1; i <= steps; i++) pts.push(pointOnSegment(s, i / steps));
  }
  return pts;
}

function distanceToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The distance from a point to the drawn outline */
export function distanceToPath(subpaths: readonly SubPath[], p: Vec): number {
  let best = Infinity;
  for (const sp of subpaths) {
    const pts = flatten(sp);
    if (pts.length === 1) best = Math.min(best, Math.hypot(p.x - pts[0]!.x, p.y - pts[0]!.y));
    for (let i = 1; i < pts.length; i++) best = Math.min(best, distanceToSegment(p, pts[i - 1]!, pts[i]!));
  }
  return best;
}

/** Whether a point is inside the filled area, by the path's fill rule. Open subpaths fill as if closed, like SVG. */
export function insidePath(node: Pick<PathNode, 'subpaths' | 'fillRule'>, p: Vec): boolean {
  let winding = 0;
  let crossings = 0;
  for (const sp of node.subpaths) {
    const pts = flatten(sp);
    if (pts.length < 3) continue;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if ((a.y <= p.y) !== (b.y <= p.y)) {
        const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
        if (x > p.x) {
          crossings++;
          winding += b.y > a.y ? 1 : -1;
        }
      }
    }
  }
  return node.fillRule === 'evenodd' ? crossings % 2 === 1 : winding !== 0;
}
