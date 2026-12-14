/**
 * Boolean operations on shapes: union, subtract, intersect and exclude.
 *
 * The clipping itself is polygon-clipping (MIT), which works on polygons, so curves are flattened
 * finely first (a step every 2 units, 8 to 64 per curve) and the result comes back as straight
 * segments. At any normal zoom it looks the same as the curve; the trade is that the result's
 * points are no longer the original handles. Everything else here (turning layers into outlines,
 * placing the result) is Draw's own.
 *
 * Like Figma: the layers combine in paint order, subtract takes the front shapes out of the
 * back-most one, and the result takes the back-most layer's place, name aside, and its fill and
 * stroke.
 */

import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from 'polygon-clipping';
import { childrenOf, getNode, paintOrder, pageOf, topmostOf } from '../model/tree.ts';
import { randomId, type IdGen } from '../model/create.ts';
import type { Drawing, DrawNode, PathNode, PathPoint, SubPath, Vec } from '../model/types.ts';
import type { Op } from '../ops/ops.ts';
import { apply, invert } from './matrix.ts';
import { pointOnSegment, segments } from './path.ts';
import { loopRings, networkFromSubpaths, normalizePath } from './network.ts';
import { parentMatrix, worldMatrix } from './transform.ts';

export type BooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

/** Layer types that have an outline to combine */
export function isShape(node: DrawNode): boolean {
  return node.type === 'rect' || node.type === 'ellipse' || node.type === 'path';
}

const K = 0.5522847498; // a cubic's handle length for a quarter circle, as a share of the radius

/** A rectangle's or ellipse's outline as path points, in its own coordinates */
export function outlineOf(node: DrawNode): SubPath[] {
  const { width: w, height: h } = node;
  if (node.type === 'path') return loopRings(node);
  if (node.type === 'ellipse') {
    const rx = w / 2;
    const ry = h / 2;
    return [{
      closed: true,
      points: [
        { x: rx, y: 0, in: { x: -rx * K, y: 0 }, out: { x: rx * K, y: 0 } },
        { x: w, y: ry, in: { x: 0, y: -ry * K }, out: { x: 0, y: ry * K } },
        { x: rx, y: h, in: { x: rx * K, y: 0 }, out: { x: -rx * K, y: 0 } },
        { x: 0, y: ry, in: { x: 0, y: ry * K }, out: { x: 0, y: -ry * K } },
      ],
    }];
  }
  if (node.type === 'rect' || node.type === 'frame') {
    const max = Math.min(w, h) / 2;
    const radius = typeof node.radius === 'number' ? [node.radius, node.radius, node.radius, node.radius] : node.radius;
    const [tl, tr, br, bl] = radius.map(r => Math.max(0, Math.min(r, max))) as [number, number, number, number];
    const pts: PathPoint[] = [];
    const corner = (x: number, y: number, r: number, from: Vec, to: Vec) => {
      if (r === 0) return pts.push({ x, y });
      // The arc from `from` to `to` around the corner at (x, y)
      pts.push({ x: x + from.x * r, y: y + from.y * r, out: { x: -from.x * r * K, y: -from.y * r * K } });
      pts.push({ x: x + to.x * r, y: y + to.y * r, in: { x: -to.x * r * K, y: -to.y * r * K } });
    };
    corner(0, 0, tl, { x: 0, y: 1 }, { x: 1, y: 0 });
    corner(w, 0, tr, { x: -1, y: 0 }, { x: 0, y: 1 });
    corner(w, h, br, { x: 0, y: -1 }, { x: -1, y: 0 });
    corner(0, h, bl, { x: 1, y: 0 }, { x: 0, y: -1 });
    return [{ closed: true, points: pts }];
  }
  return [];
}

/** A closed ring in page coordinates, curves flattened */
function ringOf(sp: SubPath, toPage: (p: Vec) => Vec): Ring | null {
  if (sp.points.length < 2) return null;
  const closed = { ...sp, closed: true };
  const out: [number, number][] = [];
  const push = (p: Vec) => {
    const q = toPage(p);
    out.push([q.x, q.y]);
  };
  const segs = segments(closed);
  push(segs[0]!.p0);
  for (const s of segs) {
    if (!s.curve) {
      push(s.p1);
      continue;
    }
    const len = Math.hypot(s.c1.x - s.p0.x, s.c1.y - s.p0.y) + Math.hypot(s.c2.x - s.c1.x, s.c2.y - s.c1.y) + Math.hypot(s.p1.x - s.c2.x, s.p1.y - s.c2.y);
    const steps = Math.max(8, Math.min(64, Math.ceil(len / 2)));
    for (let i = 1; i <= steps; i++) push(pointOnSegment(s, i / steps));
  }
  return out.length >= 3 ? out : null;
}

/** A layer's filled area on the page, by its fill rule */
function areaOf(doc: Drawing, node: DrawNode): MultiPolygon {
  const m = worldMatrix(doc, node.id);
  const rings = outlineOf(node).map(sp => ringOf(sp, p => apply(m, p))).filter((r): r is Ring => r !== null);
  if (rings.length === 0) return [];
  const polys: Polygon[] = rings.map(r => [r]);
  if (polys.length === 1) return [polys[0]!];
  const evenodd = node.type === 'path' && node.fillRule === 'evenodd';
  return evenodd ? polygonClipping.xor(polys[0]!, ...polys.slice(1)) : polygonClipping.union(polys[0]!, ...polys.slice(1));
}

/** Drops points that sit on the straight line between their neighbours */
function simplify(points: Vec[]): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[(i - 1 + points.length) % points.length]!;
    const b = points[i]!;
    const c = points[(i + 1) % points.length]!;
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));
    if (area > 1e-6) out.push(b);
  }
  return out;
}

/** The combined area, or empty when the shapes leave nothing */
export function combine(doc: Drawing, ids: readonly string[], op: BooleanOp): MultiPolygon {
  const page = pageOf(doc, ids[0]!);
  const order = page ? paintOrder(doc, page.id).map(n => n.id) : [...ids];
  const sorted = [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const areas = sorted.map(id => areaOf(doc, getNode(doc, id)!)).filter(a => a.length > 0);
  if (areas.length === 0) return [];
  const [first, ...rest] = areas as [MultiPolygon, ...MultiPolygon[]];
  if (rest.length === 0) return first;
  switch (op) {
    case 'union': return polygonClipping.union(first, ...rest);
    case 'intersect': return polygonClipping.intersection(first, ...rest);
    case 'exclude': return polygonClipping.xor(first, ...rest);
    case 'subtract': return polygonClipping.difference(first, ...rest);
  }
}

export interface BooleanResult {
  ops: Op[];
  /** The new path layer, or null when the result was empty (nothing changes then) */
  id: string | null;
}

/**
 * Replaces two or more shapes with one path of their combination, in the back-most shape's parent
 * and place. `name` is what the new layer is called (the caller translates it).
 */
export function booleanShapes(doc: Drawing, ids: readonly string[], op: BooleanOp, name: string, newId: IdGen = randomId): BooleanResult {
  const targets = topmostOf(doc, ids).filter(id => {
    const n = getNode(doc, id);
    return n && isShape(n) && !n.locked;
  });
  if (targets.length < 2) return { ops: [], id: null };
  const page = pageOf(doc, targets[0]!);
  const order = page ? paintOrder(doc, page.id).map(n => n.id) : [...targets];
  targets.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const area = combine(doc, targets, op);
  if (area.length === 0) return { ops: [], id: null };

  const back = getNode(doc, targets[0]!)!;
  const toParent = invert(parentMatrix(doc, back.id));
  const subpaths: SubPath[] = area.flatMap(poly =>
    poly.map(ring => {
      // polygon-clipping repeats the first point at the end
      const pts = ring.slice(0, -1).map(([x, y]) => apply(toParent, { x, y }));
      return { closed: true, points: simplify(pts).map(p => ({ x: p.x, y: p.y })) };
    }),
  ).filter(sp => sp.points.length >= 3);
  const placed = normalizePath(0, 0, networkFromSubpaths(subpaths));

  const id = newId();
  const node: PathNode = {
    id,
    type: 'path',
    name,
    parent: back.parent,
    x: placed.x,
    y: placed.y,
    width: placed.width,
    height: placed.height,
    rotation: 0,
    opacity: back.opacity,
    visible: true,
    locked: false,
    fills: structuredClone(back.fills.length ? back.fills : [{ type: 'solid', color: '#d9d6cc', opacity: 1 }]),
    strokes: structuredClone(back.strokes),
    a11y: {},
    vertices: placed.vertices,
    edges: placed.edges,
    regions: placed.regions,
    fillRule: 'evenodd',
  };
  const index = childrenOf(doc, back.parent)!.indexOf(back.id);
  return {
    ops: [
      ...[...targets].reverse().map(t => ({ type: 'delete', id: t }) as Op),
      { type: 'create', nodes: [node], parent: back.parent, index },
    ],
    id,
  };
}
