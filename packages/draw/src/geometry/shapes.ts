/**
 * The vector tools' geometry: polygons, stars, arrows and freehand pencil strokes, as chains of
 * points that become a vector network (networkFromSubpaths). Everything here is in the box the
 * shape was drawn in, starting at 0,0, so the canvas only has to place the result.
 *
 * Polygons and stars point up and are inscribed in the box's ellipse, like Figma's. An arrow is
 * its shaft plus an open chevron at the far end, so the head scales with the stroke and edits
 * like any other line. The pencil keeps the shape of a fast stroke without its jitter: it drops
 * points with Ramer–Douglas–Peucker, then turns what's left into a smooth curve.
 */

import type { PathPoint, SubPath, Vec } from '../model/types.ts';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** A regular polygon with `sides` corners (3 to 60) in a width × height box */
export function polygonPoints(width: number, height: number, sides: number): PathPoint[] {
  const n = Math.max(3, Math.min(60, Math.round(sides)));
  const cx = width / 2;
  const cy = height / 2;
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return { x: r3(cx + (Math.cos(a) * width) / 2), y: r3(cy + (Math.sin(a) * height) / 2) };
  });
}

/**
 * A star with `points` tips (3 to 60); `ratio` is the inner radius over the outer one (0.05 to 1),
 * 0.382 by default, which makes the classic five-point star.
 */
export function starPoints(width: number, height: number, points: number, ratio = 0.382): PathPoint[] {
  const n = Math.max(3, Math.min(60, Math.round(points)));
  const k = Math.max(0.05, Math.min(1, ratio));
  const cx = width / 2;
  const cy = height / 2;
  return Array.from({ length: n * 2 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 === 0 ? 1 : k;
    return { x: r3(cx + (Math.cos(a) * width * r) / 2), y: r3(cy + (Math.sin(a) * height * r) / 2) };
  });
}

/**
 * An arrow from `a` to `b`: the shaft, then a chevron at `b` whose arms are `head` long and open
 * 30° either side of the shaft. A very short arrow gets a head no longer than half the shaft.
 */
export function arrowSubpaths(a: Vec, b: Vec, head = 12): SubPath[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const shaft: SubPath = { closed: false, points: [{ x: r3(a.x), y: r3(a.y) }, { x: r3(b.x), y: r3(b.y) }] };
  if (len < 1e-6) return [shaft];
  const h = Math.min(head, len / 2);
  const back = Math.atan2(-dy, -dx);
  const arm = (turn: number) => ({ x: r3(b.x + Math.cos(back + turn) * h), y: r3(b.y + Math.sin(back + turn) * h) });
  return [shaft, { closed: false, points: [arm(Math.PI / 6), { x: r3(b.x), y: r3(b.y) }, arm(-Math.PI / 6)] }];
}

/** Ramer–Douglas–Peucker: the fewest points that stay within `tolerance` of the stroke */
export function simplifyPoints(points: readonly Vec[], tolerance: number): Vec[] {
  if (points.length <= 2) return points.map(p => ({ ...p }));
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const a = points[s]!;
    const b = points[e]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = s + 1; i < e; i++) {
      const p = points[i]!;
      const d = len < 1e-9 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolerance && at > 0) {
      keep[at] = 1;
      stack.push([s, at], [at, e]);
    }
  }
  return points.filter((_, i) => keep[i]).map(p => ({ ...p }));
}

/**
 * A freehand stroke as a smooth path: simplified, then given Catmull–Rom handles (a third of the
 * way to each neighbour) so it curves through every kept point. A stroke that ends where it began
 * closes. `tolerance` is in the same units as the points (page units ÷ zoom keeps it steady on screen).
 */
export function freehandSubpath(points: readonly Vec[], tolerance = 1.5): SubPath {
  const pts = simplifyPoints(points, tolerance);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const closed = pts.length > 3 && !!first && !!last && Math.hypot(first.x - last.x, first.y - last.y) <= tolerance * 4;
  if (closed) pts.pop();
  const n = pts.length;
  const out: PathPoint[] = pts.map((p, i) => {
    const prev = pts[i - 1] ?? (closed ? pts[n - 1] : undefined);
    const next = pts[i + 1] ?? (closed ? pts[0] : undefined);
    if (!prev || !next || n < 3) return { x: r3(p.x), y: r3(p.y) };
    const tx = (next.x - prev.x) / 6;
    const ty = (next.y - prev.y) / 6;
    return { x: r3(p.x), y: r3(p.y), in: { x: r3(-tx), y: r3(-ty) }, out: { x: r3(tx), y: r3(ty) } };
  });
  return { closed, points: out };
}
