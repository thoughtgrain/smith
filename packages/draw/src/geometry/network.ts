/**
 * Vector networks: a path layer's vertices, the edges between them, and the
 * regions that fill closed areas (types.ts has the model).
 *
 * Reading: an edge as a cubic, the network as chains of points for drawing
 * strokes (joins stay joined through every two-edge vertex), and regions as
 * closed rings for fills, hit testing and booleans.
 *
 * Faces: the closed areas a network encloses, found by walking it as a
 * planar graph. At each vertex the edges leaving it are sorted by angle;
 * arriving along an edge, the walk leaves by the edge just before the way
 * back, which traces each area once. Areas trace with positive area (y runs
 * down), each connected piece's outside with negative area; an outside that
 * sits within another piece's area becomes a hole of it. Edges that cross
 * without a shared vertex aren't split: like Figma, a crossing is only a
 * junction when there's a vertex on it.
 *
 * Edits are pure: each returns a new network and leaves its input alone.
 * Regions survive edits that keep their loops whole (moving points, splitting
 * an edge, deleting a point between two edges, which heals the gap) and drop
 * when an edit opens one of their loops.
 */

import type { Edge, PathPoint, Region, SubPath, Vec, Vertex, VectorNetwork } from '../model/types.ts';
import { distanceToPath, flatten, insideRings, pathBounds, pointOnSegment, type Bounds, type Segment } from './path.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const len = (v: Vec) => Math.hypot(v.x, v.y);
const EPS = 1e-9;

export type EdgeEndName = 'a' | 'b';

/** One end of an edge, as seen from the vertex it touches */
export interface EdgeEnd {
  edge: number;
  end: EdgeEndName;
}

/** An edge walked in one direction */
export interface Step {
  edge: number;
  forward: boolean;
}

// ---- Reading ----

/** An edge as a cubic in the node's own coordinates */
export function edgeSegment(net: VectorNetwork, i: number): Segment {
  const e = net.edges[i]!;
  const A = net.vertices[e.a]!;
  const B = net.vertices[e.b]!;
  return {
    p0: { x: A.x, y: A.y },
    c1: e.ta ? add(A, e.ta) : { x: A.x, y: A.y },
    c2: e.tb ? add(B, e.tb) : { x: B.x, y: B.y },
    p1: { x: B.x, y: B.y },
    curve: !!(e.ta || e.tb),
  };
}

/** The handle at one end of an edge, as an offset from that end's vertex */
export function handleOf(e: Edge, end: EdgeEndName): Vec | undefined {
  return end === 'a' ? e.ta : e.tb;
}

/** Every edge end at a vertex; an edge that loops back to the vertex counts twice */
export function endsAt(net: VectorNetwork, v: number): EdgeEnd[] {
  const out: EdgeEnd[] = [];
  net.edges.forEach((e, i) => {
    if (e.a === v) out.push({ edge: i, end: 'a' });
    if (e.b === v) out.push({ edge: i, end: 'b' });
  });
  return out;
}

export function degree(net: VectorNetwork, v: number): number {
  return endsAt(net, v).length;
}

/** The vertex at the far end of an edge, from one end */
const farVertex = (e: Edge, end: EdgeEndName) => (end === 'a' ? e.b : e.a);

/** Steps as a chain of points, carrying each edge's handles onto the points they leave and reach */
function chainOf(net: VectorNetwork, start: number, steps: Step[]): SubPath {
  const v0 = net.vertices[start]!;
  const points: PathPoint[] = [{ x: v0.x, y: v0.y }];
  let cur = start;
  for (const s of steps) {
    const e = net.edges[s.edge]!;
    const out = s.forward ? e.ta : e.tb;
    const into = s.forward ? e.tb : e.ta;
    const next = s.forward ? e.b : e.a;
    if (out) points[points.length - 1]!.out = { ...out };
    const v = net.vertices[next]!;
    points.push({ x: v.x, y: v.y, ...(into ? { in: { ...into } } : {}) });
    cur = next;
  }
  if (cur === start && steps.length > 0) {
    // A closed chain: the last point is the first one again
    const last = points.pop()!;
    if (last.in) points[0]!.in = last.in;
    return { closed: true, points };
  }
  return { closed: false, points };
}

/**
 * The network as chains of points, for drawing strokes: each chain runs
 * through vertices where exactly two edges meet, so their joins stay joined,
 * and stops where an end is free or three or more edges meet. Vertices with no
 * edge come back as one-point chains (they have a place, so they count in the
 * box, but draw nothing).
 */
export function strokeChains(net: VectorNetwork): SubPath[] {
  const used = new Set<number>();
  const chains: SubPath[] = [];
  const walk = (start: number, first: EdgeEnd) => {
    const steps: Step[] = [];
    let at: EdgeEnd | undefined = first;
    while (at && !used.has(at.edge)) {
      used.add(at.edge);
      const e = net.edges[at.edge]!;
      steps.push({ edge: at.edge, forward: at.end === 'a' });
      const next = farVertex(e, at.end);
      if (next === start || degree(net, next) !== 2) break;
      at = endsAt(net, next).find(x => !used.has(x.edge));
    }
    chains.push(chainOf(net, start, steps));
  };
  net.vertices.forEach((_, v) => {
    if (degree(net, v) === 2) return;
    for (const end of endsAt(net, v)) if (!used.has(end.edge)) walk(v, end);
  });
  // What's left is closed rings where every vertex joins two edges
  net.edges.forEach((e, i) => {
    if (!used.has(i)) walk(e.a, { edge: i, end: 'a' });
  });
  net.vertices.forEach((v, i) => {
    if (degree(net, i) === 0) chains.push({ closed: false, points: [{ x: v.x, y: v.y }] });
  });
  return chains;
}

/** A loop's edges as steps, in order, or null when they don't join into a closed loop */
export function loopSteps(net: VectorNetwork, loop: readonly number[]): { start: number; steps: Step[] } | null {
  if (loop.length === 0 || loop.some(i => !net.edges[i])) return null;
  const e0 = net.edges[loop[0]!]!;
  let start = e0.a;
  if (loop.length > 1) {
    const e1 = net.edges[loop[1]!]!;
    // Start at the end of the first edge that the second doesn't touch
    if (e1.a !== e0.b && e1.b !== e0.b) start = e0.b;
  }
  let cur = start;
  const steps: Step[] = [];
  for (const i of loop) {
    const e = net.edges[i]!;
    if (e.a === cur) {
      steps.push({ edge: i, forward: true });
      cur = e.b;
    } else if (e.b === cur) {
      steps.push({ edge: i, forward: false });
      cur = e.a;
    } else {
      return null;
    }
  }
  return cur === start ? { start, steps } : null;
}

/** Every region's loops as closed rings, for fills */
export function loopRings(net: VectorNetwork): SubPath[] {
  const rings: SubPath[] = [];
  for (const r of net.regions) {
    for (const loop of r.loops) {
      const s = loopSteps(net, loop);
      if (s) rings.push(chainOf(net, s.start, s.steps));
    }
  }
  return rings;
}

/** The exact box around the drawn network (curves included, handles not) */
export function networkBounds(net: VectorNetwork): Bounds | undefined {
  return pathBounds(strokeChains(net));
}

/** Whether a point is in a filled region, by the layer's fill rule */
export function insidePath(node: VectorNetwork & { fillRule: 'nonzero' | 'evenodd' }, p: Vec): boolean {
  return insideRings(loopRings(node), node.fillRule, p);
}

/** The distance from a point to the nearest edge */
export function distanceToNetwork(net: VectorNetwork, p: Vec): number {
  return distanceToPath(strokeChains(net), p);
}

/**
 * Moves the vertices so the network's box starts at 0,0, and returns the
 * layer position and size that keep it in the same place. `x`/`y` are where
 * the vertices' origin sits in the parent now. (Unrotated paths; the pen only
 * draws unrotated ones.) Handles are offsets, so they don't move.
 */
export function normalizePath(x: number, y: number, net: VectorNetwork): { x: number; y: number; width: number; height: number } & VectorNetwork {
  const b = networkBounds(net) ?? { x: 0, y: 0, width: 0, height: 0 };
  return {
    x: r3(x + b.x),
    y: r3(y + b.y),
    width: r3(b.width),
    height: r3(b.height),
    vertices: net.vertices.map(v => ({ x: r3(v.x - b.x), y: r3(v.y - b.y) })),
    edges: net.edges,
    regions: net.regions,
  };
}

// ---- From chains ----

/**
 * Chains of points as a network: each point a vertex, each pair an edge, and
 * every closed chain a loop of one region (so a closed shape stays filled, and
 * holes stay holes by the fill rule). This is how older files, rectangles and
 * ellipses, and boolean results become networks.
 */
export function networkFromSubpaths(subpaths: readonly SubPath[]): VectorNetwork {
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];
  const loops: number[][] = [];
  const edge = (a: number, b: number, ta: Vec | undefined, tb: Vec | undefined) => {
    edges.push({ a, b, ...(ta ? { ta: { ...ta } } : {}), ...(tb ? { tb: { ...tb } } : {}) });
    return edges.length - 1;
  };
  for (const sp of subpaths) {
    const pts = sp.points;
    if (pts.length === 0) continue;
    const base = vertices.length;
    for (const p of pts) vertices.push({ x: p.x, y: p.y });
    const loop: number[] = [];
    for (let i = 1; i < pts.length; i++) loop.push(edge(base + i - 1, base + i, pts[i - 1]!.out, pts[i]!.in));
    if (sp.closed) {
      const last = pts[pts.length - 1]!;
      if (pts.length > 1) loop.push(edge(base + pts.length - 1, base, last.out, pts[0]!.in));
      else if (last.out || last.in) loop.push(edge(base, base, last.out, last.in));
      if (loop.length) loops.push(loop);
    }
  }
  return { vertices, edges, regions: loops.length ? [{ loops }] : [] };
}

// ---- Faces ----

/** A closed area of the network that could be filled */
export interface Face {
  /** The edges around it, in order */
  loop: number[];
  /** Loops of other pieces of the network inside it */
  holes: number[][];
  /** Its outline, flattened, in the node's own coordinates */
  ring: Vec[];
  /** Its area, holes not taken out */
  area: number;
}

interface Half {
  edge: number;
  forward: boolean;
  from: number;
  to: number;
  angle: number;
  /** Breaks ties between edges that leave at the same angle: where each is a little way along */
  bend: number;
}

/** The direction an edge leaves its start, from its first handle (or the line, for a straight edge) */
function leaving(s: Segment, forward: boolean): { angle: number; bend: number } {
  const [p0, c1, c2, p1] = forward ? [s.p0, s.c1, s.c2, s.p1] : [s.p1, s.c2, s.c1, s.p0];
  let d = sub(c1, p0);
  if (len(d) < EPS) d = sub(c2, p0);
  if (len(d) < EPS) d = sub(p1, p0);
  const q = pointOnSegment(forward ? s : { p0: s.p1, c1: s.c2, c2: s.c1, p1: s.p0, curve: s.curve }, 0.25);
  const e = sub(q, p0);
  return { angle: Math.atan2(d.y, d.x), bend: Math.atan2(e.y, e.x) };
}

function signedArea(ring: readonly Vec[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function inPolygon(ring: readonly Vec[], p: Vec): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Steps flattened to a polyline (without repeating the start at the end) */
function ringOf(net: VectorNetwork, steps: readonly Step[], start: number): Vec[] {
  return flatten(chainOf(net, start, [...steps]), 12).slice(0, -1);
}

/** Drops edges a walk went down and straight back along (a spur into the area), keeping the order */
function withoutSpurs(steps: readonly Step[]): number[] {
  const count = new Map<number, number>();
  for (const s of steps) count.set(s.edge, (count.get(s.edge) ?? 0) + 1);
  return steps.filter(s => count.get(s.edge) === 1).map(s => s.edge);
}

/** The pieces of the network that are joined by edges, as a component number per vertex */
function components(net: VectorNetwork): number[] {
  const parent = net.vertices.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (const e of net.edges) parent[find(e.a)] = find(e.b);
  return net.vertices.map((_, i) => find(i));
}

/** Every closed area the network encloses, with the pieces inside each as holes */
export function faces(net: VectorNetwork): Face[] {
  const halves: Half[] = [];
  net.edges.forEach((e, i) => {
    const s = edgeSegment(net, i);
    // A straight edge from a point to itself encloses nothing
    if (e.a === e.b && !s.curve) return;
    if (e.a !== e.b && !s.curve && len(sub(s.p1, s.p0)) < EPS) return;
    halves.push({ edge: i, forward: true, from: e.a, to: e.b, ...leaving(s, true) });
    halves.push({ edge: i, forward: false, from: e.b, to: e.a, ...leaving(s, false) });
  });
  const around = new Map<number, Half[]>();
  for (const h of halves) {
    const list = around.get(h.from) ?? [];
    list.push(h);
    around.set(h.from, list);
  }
  for (const list of around.values()) list.sort((p, q) => p.angle - q.angle || p.bend - q.bend);

  const seen = new Set<Half>();
  const cycles: { steps: Step[]; start: number; area: number; ring: Vec[] }[] = [];
  for (const h0 of halves) {
    if (seen.has(h0)) continue;
    const steps: Step[] = [];
    let h = h0;
    for (let guard = 0; guard <= halves.length && !seen.has(h); guard++) {
      seen.add(h);
      steps.push({ edge: h.edge, forward: h.forward });
      const list = around.get(h.to)!;
      const back = list.findIndex(x => x.edge === h.edge && x.forward !== h.forward && x.from === h.to);
      h = list[(back - 1 + list.length) % list.length]!;
    }
    const ring = ringOf(net, steps, h0.from);
    cycles.push({ steps, start: h0.from, area: signedArea(ring), ring });
  }

  const tiny = 1e-6;
  const comp = components(net);
  const bounded = cycles.filter(c => c.area > tiny);
  const found: (Face & { comp: number })[] = bounded
    .map(c => ({ loop: withoutSpurs(c.steps), holes: [], ring: c.ring, area: c.area, comp: comp[c.start]! }))
    .filter(f => f.loop.length > 0);

  // A piece's outside, inside an area of another piece, is a hole in that area
  for (const c of cycles) {
    if (c.area >= -tiny) continue;
    const mine = comp[c.start]!;
    const probe = net.vertices[c.start]!;
    let best: (typeof found)[number] | undefined;
    for (const f of found) {
      if (f.comp === mine || !inPolygon(f.ring, probe)) continue;
      if (!best || f.area < best.area) best = f;
    }
    const loop = withoutSpurs(c.steps);
    if (best && loop.length) best.holes.push(loop);
  }
  return found.map(({ comp: _comp, ...f }) => f);
}

/** The smallest closed area under a point, if any */
export function faceAt(net: VectorNetwork, p: Vec): Face | undefined {
  let best: Face | undefined;
  for (const f of faces(net)) {
    if (!inPolygon(f.ring, p)) continue;
    if (f.holes.some(h => {
      const s = loopSteps(net, h);
      return s ? inPolygon(ringOf(net, s.steps, s.start), p) : false;
    })) continue;
    if (!best || f.area < best.area) best = f;
  }
  return best;
}

/** Whether two loops are the same edges (in any order or direction) */
export function sameLoop(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every(i => set.has(i));
}

/** The region that fills a face, if one does */
export function regionOfFace(net: VectorNetwork, face: Pick<Face, 'loop'>): number {
  return net.regions.findIndex(r => r.loops.some(l => sameLoop(l, face.loop)));
}

/** Fills a face, or empties it when it's filled */
export function toggleFace(net: VectorNetwork, face: Pick<Face, 'loop' | 'holes'>): VectorNetwork {
  const i = regionOfFace(net, face);
  if (i >= 0) return { ...net, regions: net.regions.filter((_, j) => j !== i) };
  return { ...net, regions: [...net.regions, { loops: [[...face.loop], ...face.holes.map(h => [...h])] }] };
}

// ---- Finding things ----

/** The nearest place on an edge to a point: how far along (0–1), where, and how far away */
export function closestOnEdge(net: VectorNetwork, i: number, p: Vec): { t: number; at: Vec; distance: number } {
  const s = edgeSegment(net, i);
  const N = s.curve ? 48 : 2;
  let bestT = 0;
  let best = Infinity;
  if (!s.curve) {
    const d = sub(s.p1, s.p0);
    const l2 = d.x * d.x + d.y * d.y;
    bestT = l2 < EPS ? 0 : Math.max(0, Math.min(1, ((p.x - s.p0.x) * d.x + (p.y - s.p0.y) * d.y) / l2));
  } else {
    for (let k = 0; k <= N; k++) {
      const q = pointOnSegment(s, k / N);
      const d = len(sub(q, p));
      if (d < best) {
        best = d;
        bestT = k / N;
      }
    }
    // Narrow in around the best sample
    let lo = Math.max(0, bestT - 1 / N);
    let hi = Math.min(1, bestT + 1 / N);
    for (let k = 0; k < 24; k++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (len(sub(pointOnSegment(s, m1), p)) < len(sub(pointOnSegment(s, m2), p))) hi = m2;
      else lo = m1;
    }
    bestT = (lo + hi) / 2;
  }
  const at = pointOnSegment(s, bestT);
  return { t: bestT, at, distance: len(sub(at, p)) };
}

/** The edge nearest a point, within `reach` */
export function edgeNear(net: VectorNetwork, p: Vec, reach: number): { edge: number; t: number; at: Vec } | undefined {
  let found: { edge: number; t: number; at: Vec; distance: number } | undefined;
  net.edges.forEach((_, i) => {
    const c = closestOnEdge(net, i, p);
    if (c.distance <= reach && (!found || c.distance < found.distance)) found = { edge: i, ...c };
  });
  return found && { edge: found.edge, t: found.t, at: found.at };
}

/**
 * Whether a vertex is smooth: two edges meet there and their handles point
 * in opposite directions (so the curve passes through without a corner).
 */
export function isSmoothVertex(net: VectorNetwork, v: number): boolean {
  const ends = endsAt(net, v);
  if (ends.length !== 2) return false;
  const [h1, h2] = ends.map(x => handleOf(net.edges[x.edge]!, x.end));
  if (!h1 || !h2) return false;
  const l1 = len(h1);
  const l2 = len(h2);
  if (l1 < EPS || l2 < EPS) return false;
  const cross = (h1.x * h2.y - h1.y * h2.x) / (l1 * l2);
  const dot = (h1.x * h2.x + h1.y * h2.y) / (l1 * l2);
  return Math.abs(cross) < 0.01 && dot < 0;
}

// ---- Edits ----

/** Drops regions whose loops an edit opened, and loops it emptied */
function keepClosedRegions(net: VectorNetwork): Region[] {
  return net.regions
    .map(r => ({ loops: r.loops.filter(l => l.length > 0) }))
    .filter(r => r.loops.length > 0 && r.loops.every(l => loopSteps(net, l) !== null));
}

/** Removes vertices and edges, renumbering what's left (and the regions' loops) */
function compact(net: VectorNetwork, dropVertices: ReadonlySet<number>, dropEdges: ReadonlySet<number>): VectorNetwork {
  const vMap = new Map<number, number>();
  const vertices: Vertex[] = [];
  net.vertices.forEach((v, i) => {
    if (dropVertices.has(i)) return;
    vMap.set(i, vertices.length);
    vertices.push(v);
  });
  const eMap = new Map<number, number>();
  const edges: Edge[] = [];
  net.edges.forEach((e, i) => {
    if (dropEdges.has(i) || !vMap.has(e.a) || !vMap.has(e.b)) return;
    eMap.set(i, edges.length);
    edges.push({ ...e, a: vMap.get(e.a)!, b: vMap.get(e.b)! });
  });
  const regions = net.regions
    .filter(r => r.loops.every(l => l.every(i => eMap.has(i))))
    .map(r => ({ loops: r.loops.map(l => l.map(i => eMap.get(i)!)) }));
  const out = { vertices, edges, regions };
  return { ...out, regions: keepClosedRegions(out) };
}

export function addVertex(net: VectorNetwork, at: Vec): { net: VectorNetwork; vertex: number } {
  return { net: { ...net, vertices: [...net.vertices, { x: at.x, y: at.y }] }, vertex: net.vertices.length };
}

/** Joins two vertices with an edge (straight unless handles are given) */
export function addEdge(net: VectorNetwork, a: number, b: number, ta?: Vec, tb?: Vec): { net: VectorNetwork; edge: number } {
  const e: Edge = { a, b, ...(ta ? { ta } : {}), ...(tb ? { tb } : {}) };
  return { net: { ...net, edges: [...net.edges, e] }, edge: net.edges.length };
}

/** The edges between two vertices, either way round */
export function edgesBetween(net: VectorNetwork, a: number, b: number): number[] {
  return net.edges.flatMap((e, i) => ((e.a === a && e.b === b) || (e.a === b && e.b === a) ? [i] : []));
}

/**
 * Puts a vertex on an edge, `t` of the way along it, splitting the edge in
 * two without changing its shape. Loops through the edge go through both
 * halves, so fills stay put.
 */
export function splitEdge(net: VectorNetwork, i: number, t: number): { net: VectorNetwork; vertex: number } {
  const e = net.edges[i]!;
  const s = edgeSegment(net, i);
  const v = net.vertices.length;
  const n = net.edges.length;
  let first: Edge;
  let second: Edge;
  let at: Vec;
  if (s.curve) {
    // de Casteljau: the two halves of the cubic, exactly
    const q0 = lerp(s.p0, s.c1, t);
    const q1 = lerp(s.c1, s.c2, t);
    const q2 = lerp(s.c2, s.p1, t);
    const r0 = lerp(q0, q1, t);
    const r1 = lerp(q1, q2, t);
    at = lerp(r0, r1, t);
    first = { a: e.a, b: v, ta: sub(q0, s.p0), tb: sub(r0, at) };
    second = { a: v, b: e.b, ta: sub(r1, at), tb: sub(q2, s.p1) };
  } else {
    at = lerp(s.p0, s.p1, t);
    first = { a: e.a, b: v };
    second = { a: v, b: e.b };
  }
  const regions = net.regions.map(r => ({
    loops: r.loops.map(loop => {
      if (!loop.includes(i)) return loop;
      const steps = loopSteps(net, loop);
      return loop.flatMap((x, k) => (x !== i ? [x] : steps?.steps[k]?.forward === false ? [n, i] : [i, n]));
    }),
  }));
  return {
    net: {
      vertices: [...net.vertices, { x: at.x, y: at.y }],
      edges: [...net.edges.map((x, j) => (j === i ? first : x)), second],
      regions,
    },
    vertex: v,
  };
}

/** Moves vertices (their handles go with them, being offsets) */
export function moveVertices(net: VectorNetwork, ids: readonly number[], d: Vec): VectorNetwork {
  const set = new Set(ids);
  return { ...net, vertices: net.vertices.map((v, i) => (set.has(i) ? { x: v.x + d.x, y: v.y + d.y } : v)) };
}

/**
 * Sets the handle at one end of an edge (undefined removes it). With
 * `mirror`, the other handle at that vertex turns to point the opposite way,
 * keeping its own length, so a smooth point stays smooth.
 */
export function setHandle(net: VectorNetwork, edge: number, end: EdgeEndName, h: Vec | undefined, mirror = false): VectorNetwork {
  const e = net.edges[edge]!;
  const v = end === 'a' ? e.a : e.b;
  const edges = net.edges.map(x => ({ ...x }));
  const key = end === 'a' ? 'ta' : 'tb';
  if (h) edges[edge]![key] = h;
  else delete edges[edge]![key];
  if (mirror && h) {
    const other = endsAt(net, v).find(x => !(x.edge === edge && x.end === end));
    const oh = other && handleOf(net.edges[other.edge]!, other.end);
    if (other && oh && endsAt(net, v).length === 2) {
      const l = len(oh);
      const m = len(h) || 1;
      edges[other.edge]![other.end === 'a' ? 'ta' : 'tb'] = { x: (-h.x / m) * l, y: (-h.y / m) * l };
    }
  }
  return { ...net, edges };
}

/**
 * Turns a point between two edges smooth (handles along the line between its
 * neighbours, a third of the way to each) or, when it's smooth already, a
 * corner (no handles). Points with other numbers of edges stay as they are.
 */
export function toggleSmooth(net: VectorNetwork, v: number): VectorNetwork {
  const ends = endsAt(net, v);
  if (ends.length !== 2) return net;
  const edges = net.edges.map(x => ({ ...x }));
  const put = (x: EdgeEnd, h: Vec | undefined) => {
    const k = x.end === 'a' ? 'ta' : 'tb';
    if (h) edges[x.edge]![k] = h;
    else delete edges[x.edge]![k];
  };
  if (isSmoothVertex(net, v)) {
    for (const x of ends) put(x, undefined);
    return { ...net, edges };
  }
  const here = net.vertices[v]!;
  const [n1, n2] = ends.map(x => net.vertices[farVertex(net.edges[x.edge]!, x.end)]!) as [Vertex, Vertex];
  const dir = sub(n2, n1);
  const l = len(dir);
  if (l < EPS) return net;
  const u = { x: dir.x / l, y: dir.y / l };
  const l1 = Math.max(len(sub(n1, here)) / 3, 1);
  const l2 = Math.max(len(sub(n2, here)) / 3, 1);
  put(ends[0]!, { x: r3(-u.x * l1), y: r3(-u.y * l1) });
  put(ends[1]!, { x: r3(u.x * l2), y: r3(u.y * l2) });
  return { ...net, edges };
}

/**
 * Deletes vertices. A vertex between exactly two edges heals: its
 * neighbours join directly, keeping their outer handles, and loops through
 * it stay closed (so fills stay). Any other vertex goes with its edges.
 */
export function removeVertices(net: VectorNetwork, ids: Iterable<number>): VectorNetwork {
  let cur: VectorNetwork = { vertices: net.vertices, edges: net.edges.map(e => ({ ...e })), regions: net.regions.map(r => ({ loops: r.loops.map(l => [...l]) })) };
  const dropV = new Set<number>();
  const dropE = new Set<number>();
  const live = (v: number) => endsAt(cur, v).filter(x => !dropE.has(x.edge));
  for (const v of ids) {
    if (dropV.has(v) || !cur.vertices[v]) continue;
    dropV.add(v);
    const ends = live(v);
    const [x1, x2] = ends;
    if (ends.length === 2 && x1!.edge !== x2!.edge) {
      const e1 = cur.edges[x1!.edge]!;
      const e2 = cur.edges[x2!.edge]!;
      const u = farVertex(e1, x1!.end);
      const w = farVertex(e2, x2!.end);
      const tu = handleOf(e1, x1!.end === 'a' ? 'b' : 'a');
      const tw = handleOf(e2, x2!.end === 'a' ? 'b' : 'a');
      if (u === w && !tu && !tw) {
        dropE.add(x1!.edge);
        dropE.add(x2!.edge);
        continue;
      }
      cur.edges[x1!.edge] = { a: u, b: w, ...(tu ? { ta: tu } : {}), ...(tw ? { tb: tw } : {}) };
      dropE.add(x2!.edge);
      cur = { ...cur, regions: cur.regions.map(r => ({ loops: r.loops.map(l => (l.includes(x1!.edge) ? l.filter(i => i !== x2!.edge) : l)) })) };
    } else {
      for (const x of ends) dropE.add(x.edge);
    }
  }
  return compact(cur, dropV, dropE);
}

/** Deletes edges; their vertices stay. Regions that relied on them go. */
export function removeEdges(net: VectorNetwork, ids: Iterable<number>): VectorNetwork {
  return compact(net, new Set(), new Set(ids));
}

/**
 * Merges one vertex into another: edges at `from` move to `into`. A straight
 * edge that ends up from a point to itself goes.
 */
export function mergeVertices(net: VectorNetwork, from: number, into: number): VectorNetwork {
  if (from === into) return net;
  const edges = net.edges.map(e => ({ ...e, a: e.a === from ? into : e.a, b: e.b === from ? into : e.b }));
  const drop = new Set(edges.flatMap((e, i) => (e.a === e.b && !e.ta && !e.tb ? [i] : [])));
  return compact({ ...net, edges }, new Set([from]), drop);
}

/** The closed areas that an edge borders */
export function facesWithEdge(net: VectorNetwork, edge: number): Face[] {
  return faces(net).filter(f => f.loop.includes(edge));
}

// ---- Keeping fills when the areas change ----

type Filled = VectorNetwork & { fillRule: 'nonzero' | 'evenodd' };

/** A point inside a face (and outside its holes), for asking whether it's filled */
export function interiorPoint(net: VectorNetwork, face: Pick<Face, 'ring' | 'holes'>): Vec | undefined {
  const holes = face.holes.flatMap(h => {
    const s = loopSteps(net, h);
    return s ? [ringOf(net, s.steps, s.start)] : [];
  });
  const rings = [face.ring, ...holes];
  const ys = face.ring.map(p => p.y);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  // Scan across at a few heights; the middle of the widest gap between crossings is well inside
  for (const k of [0.5, 0.37, 0.63, 0.23, 0.77, 0.11, 0.89]) {
    const y = y0 + (y1 - y0) * k + 1e-7;
    const xs: number[] = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if ((a.y > y) !== (b.y > y)) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    xs.sort((p, q) => p - q);
    let best: Vec | undefined;
    let width = 0;
    for (let i = 0; i + 1 < xs.length; i++) {
      const m = { x: (xs[i]! + xs[i + 1]!) / 2, y };
      const w = xs[i + 1]! - xs[i]!;
      if (w > width && inPolygon(face.ring, m) && !holes.some(h => inPolygon(h, m))) {
        best = m;
        width = w;
      }
    }
    if (best) return best;
  }
  return undefined;
}

/** Whether a face shows filled, by the layer's regions and fill rule */
export function isFaceFilled(node: Filled, face: Face): boolean {
  const p = interiorPoint(node, face);
  return !!p && insidePath(node, p);
}

/**
 * Regions rebuilt as one per face of `after`, filled where `before` was
 * filled. This is how fills follow a change in the areas: a line drawn
 * across a filled area leaves both halves filled, each its own region, so
 * either can be emptied on its own.
 */
export function refill(before: Filled, after: VectorNetwork): VectorNetwork {
  const regions: Region[] = [];
  for (const f of faces(after)) {
    const p = interiorPoint(after, f);
    if (p && insidePath(before, p)) regions.push({ loops: [[...f.loop], ...f.holes.map(h => [...h])] });
  }
  return { ...after, regions };
}

/**
 * After an edit added an edge: a path with no filled areas fills the areas
 * the edge just closed (so a shape drawn closed with the pen fills, as it
 * always did); a path with fills keeps them where they were, split along
 * the new edge.
 */
export function afterNewEdge(before: Filled, after: VectorNetwork, edge: number): VectorNetwork {
  if (before.regions.length === 0) return facesWithEdge(after, edge).reduce<VectorNetwork>((net, f) => toggleFace(net, f), after);
  return refill(before, after);
}

/** Fills or empties one face, leaving the others as they show */
export function setFaceFilled(node: Filled, face: Face, on: boolean): VectorNetwork {
  if (isFaceFilled(node, face) === on) return node;
  // Regions that don't match faces one to one (a fill across a line added later, say) split first
  const net = regionOfFace(node, face) >= 0 || !on ? refill(node, node) : node;
  const i = regionOfFace(net, face);
  if (on) return i >= 0 ? net : toggleFace(net, face);
  return i >= 0 ? { ...net, regions: net.regions.filter((_, j) => j !== i) } : net;
}
