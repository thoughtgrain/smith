import { describe, expect, test } from 'bun:test';
import { distanceToPath, insideRings, pathBounds } from '../src/geometry/path.ts';
import {
  addEdge, addVertex, closestOnEdge, distanceToNetwork, edgeSegment, faceAt, faces, insidePath, isSmoothVertex, loopRings,
  mergeVertices, moveVertices, networkFromSubpaths, normalizePath, removeEdges, removeVertices, setHandle, splitEdge,
  strokeChains, toggleFace, toggleSmooth, afterNewEdge, isFaceFilled, setFaceFilled, interiorPoint,
} from '../src/geometry/network.ts';
import { pointOnSegment } from '../src/geometry/path.ts';
import { hitTest } from '../src/geometry/hit.ts';
import { parseDrawing } from '../src/model/validate.ts';
import { add, fixture, make } from './helpers.ts';
import type { SubPath, VectorNetwork } from '../src/model/types.ts';

const arc: SubPath = { closed: false, points: [{ x: 0, y: 0, out: { x: 0, y: -40 } }, { x: 100, y: 0, in: { x: 0, y: -40 } }] };
const square: SubPath = { closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] };

/** A square split down the middle by a vertical edge: two areas, side by side */
function splitSquare(): VectorNetwork {
  let net: VectorNetwork = { vertices: [], edges: [], regions: [] };
  for (const p of [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 }, { x: 0, y: 10 }]) net = addVertex(net, p).net;
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 4]] as const) net = addEdge(net, a, b).net;
  return net;
}

describe('chain geometry', () => {
  test('bounds include where a curve bulges past its points', () => {
    const b = pathBounds([arc])!;
    expect(b.x).toBe(0);
    expect(b.width).toBe(100);
    expect(b.y).toBeCloseTo(-30, 6); // a cubic with both handles at -40 peaks at 3/4 of that
    expect(b.height).toBeCloseTo(30, 6);
  });

  test('inside, by fill rule', () => {
    const inner: SubPath = { closed: true, points: [{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }] };
    expect(insideRings([square], 'nonzero', { x: 5, y: 5 })).toBe(true);
    expect(insideRings([square], 'nonzero', { x: 15, y: 5 })).toBe(false);
    expect(insideRings([square, inner], 'evenodd', { x: 5, y: 5 })).toBe(false);
    expect(insideRings([square, inner], 'nonzero', { x: 5, y: 5 })).toBe(true);
  });

  test('distance to the outline follows the curve', () => {
    expect(distanceToPath([arc], { x: 50, y: -30 })).toBeLessThan(0.5);
    expect(distanceToPath([arc], { x: 50, y: 0 })).toBeGreaterThan(29);
  });
});

describe('vector networks', () => {
  test('chains become vertices and edges, handles moving onto the edges; closed chains fill', () => {
    const net = networkFromSubpaths([arc, square]);
    expect(net.vertices).toHaveLength(6);
    expect(net.edges[0]).toEqual({ a: 0, b: 1, ta: { x: 0, y: -40 }, tb: { x: 0, y: -40 } });
    expect(net.edges).toHaveLength(5); // the arc's one, the square's four
    expect(net.regions).toEqual([{ loops: [[1, 2, 3, 4]] }]);
    expect(insidePath({ ...net, fillRule: 'nonzero' }, { x: 5, y: 5 })).toBe(true);
    expect(insidePath({ ...net, fillRule: 'nonzero' }, { x: 50, y: -10 })).toBe(false); // an open arc doesn't fill
  });

  test('normalize moves the vertices to start at 0,0 and the layer to match', () => {
    const n = normalizePath(50, 50, networkFromSubpaths([arc]));
    expect(n).toMatchObject({ x: 50, y: 20, width: 100, height: 30 });
    expect(n.vertices[0]).toEqual({ x: 0, y: 30 });
    expect(n.edges[0]!.ta).toEqual({ x: 0, y: -40 }); // handles are offsets: they don't move
  });

  test('strokes chain through two-edge points and stop where three meet', () => {
    const chains = strokeChains(splitSquare());
    // Two T-junctions (1 and 4): three chains between them, each two or three points
    expect(chains).toHaveLength(3);
    expect(chains.map(c => c.points.length).sort()).toEqual([2, 4, 4]);
    // A plain ring is one closed chain
    const ring = strokeChains(networkFromSubpaths([square]));
    expect(ring).toHaveLength(1);
    expect(ring[0]!.closed).toBe(true);
    expect(ring[0]!.points).toHaveLength(4);
  });

  test('faces: a split square has two areas, each found by a point inside it', () => {
    const net = splitSquare();
    const fs = faces(net);
    expect(fs).toHaveLength(2);
    expect(fs.map(f => Math.round(f.area)).sort()).toEqual([100, 100]);
    const left = faceAt(net, { x: 5, y: 5 })!;
    const right = faceAt(net, { x: 15, y: 5 })!;
    expect(new Set(left.loop)).toEqual(new Set([0, 4, 5, 6]));
    expect(new Set(right.loop)).toEqual(new Set([1, 2, 3, 6]));
    expect(faceAt(net, { x: 25, y: 5 })).toBeUndefined();
  });

  test('filling one area of a split square fills only that side; toggling again empties it', () => {
    const net = splitSquare();
    const filled = toggleFace(net, faceAt(net, { x: 15, y: 5 })!);
    const node = { ...filled, fillRule: 'nonzero' as const };
    expect(insidePath(node, { x: 15, y: 5 })).toBe(true);
    expect(insidePath(node, { x: 5, y: 5 })).toBe(false);
    // Both sides filled: the shared edge doesn't leave a gap under either rule
    const both = toggleFace(filled, faceAt(filled, { x: 5, y: 5 })!);
    for (const fillRule of ['nonzero', 'evenodd'] as const) {
      expect(insidePath({ ...both, fillRule }, { x: 5, y: 5 })).toBe(true);
      expect(insidePath({ ...both, fillRule }, { x: 15, y: 5 })).toBe(true);
    }
    expect(toggleFace(filled, faceAt(filled, { x: 15, y: 5 })!).regions).toEqual([]);
  });

  test('a line across a filled area leaves both halves filled, each on its own', () => {
    // A filled square, then a line down the middle
    let net = networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }] }]);
    const node = { ...net, fillRule: 'nonzero' as const };
    let top = splitEdge(net, 0, 0.5);
    let bottom = splitEdge(top.net, 2, 0.5);
    net = bottom.net;
    const joined = addEdge(net, top.vertex, bottom.vertex);
    const after = { ...afterNewEdge({ ...net, fillRule: 'nonzero' }, joined.net, joined.edge), fillRule: 'nonzero' as const };
    expect(after.regions).toHaveLength(2);
    const [left, right] = [faceAt(after, { x: 5, y: 5 })!, faceAt(after, { x: 15, y: 5 })!];
    expect(isFaceFilled(after, left)).toBe(true);
    expect(isFaceFilled(after, right)).toBe(true);
    const emptied = { ...setFaceFilled(after, left, false), fillRule: 'nonzero' as const };
    expect(insidePath(emptied, { x: 5, y: 5 })).toBe(false);
    expect(insidePath(emptied, { x: 15, y: 5 })).toBe(true);
    expect(node.regions).toHaveLength(1);
  });

  test('emptying half of an area filled before the split', () => {
    // The fill is still one region round the outside; emptying a half splits it first
    const net = splitSquare();
    const whole = { ...net, regions: [{ loops: [[0, 1, 2, 3, 4, 5]] }], fillRule: 'nonzero' as const };
    const left = faceAt(whole, { x: 5, y: 5 })!;
    expect(isFaceFilled(whole, left)).toBe(true);
    const half = { ...setFaceFilled(whole, left, false), fillRule: 'nonzero' as const };
    expect(insidePath(half, { x: 5, y: 5 })).toBe(false);
    expect(insidePath(half, { x: 15, y: 5 })).toBe(true);
  });

  test('a point inside a concave area', () => {
    // A U shape: its middle is outside it
    const u = networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }] }]);
    const f = faces(u)[0]!;
    const p = interiorPoint(u, f)!;
    expect(insidePath({ ...u, fillRule: 'nonzero' }, p)).toBe(true);
  });

  test('a separate piece inside an area is a hole in it', () => {
    const net = networkFromSubpaths([
      { closed: true, points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }] },
      { closed: true, points: [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 20 }] },
    ]);
    const empty = { ...net, regions: [] };
    const outer = faceAt(empty, { x: 5, y: 5 })!;
    expect(outer.holes).toHaveLength(1);
    expect(faceAt(empty, { x: 15, y: 15 })!.holes).toHaveLength(0);
    for (const fillRule of ['nonzero', 'evenodd'] as const) {
      const ring = { ...toggleFace(empty, outer), fillRule };
      expect(insidePath(ring, { x: 5, y: 5 })).toBe(true);
      expect(insidePath(ring, { x: 15, y: 15 })).toBe(false);
    }
  });

  test('a spur into an area doesn’t change it', () => {
    let net = networkFromSubpaths([square]);
    net = { ...net, regions: [] };
    net = addVertex(net, { x: 5, y: 5 }).net;
    net = addEdge(net, 0, 4).net;
    const f = faceAt(net, { x: 8, y: 2 })!;
    expect(new Set(f.loop)).toEqual(new Set([0, 1, 2, 3]));
  });

  test('splitting an edge keeps its curve and its fill', () => {
    const net = networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0, out: { x: 0, y: -40 } }, { x: 100, y: 0, in: { x: 0, y: -40 } }] }]);
    const before = edgeSegment(net, 0);
    const { net: split, vertex } = splitEdge(net, 0, 0.5);
    expect(split.vertices[vertex]!.x).toBeCloseTo(50, 6);
    expect(split.vertices[vertex]!.y).toBeCloseTo(-30, 6);
    // Points along each half lie on the original curve
    const half = edgeSegment(split, 0);
    const p = pointOnSegment(half, 0.5);
    const q = pointOnSegment(before, 0.25);
    expect(p.x).toBeCloseTo(q.x, 6);
    expect(p.y).toBeCloseTo(q.y, 6);
    expect(split.regions[0]!.loops[0]).toHaveLength(3);
    expect(loopRings(split)).toHaveLength(1);
    expect(insidePath({ ...split, fillRule: 'nonzero' }, { x: 50, y: -10 })).toBe(true);
  });

  test('deleting a point between two edges heals the gap and keeps the fill', () => {
    const net = networkFromSubpaths([square]);
    const healed = removeVertices(net, [1]);
    expect(healed.vertices).toHaveLength(3);
    expect(healed.edges).toHaveLength(3);
    expect(healed.regions).toHaveLength(1);
    expect(insidePath({ ...healed, fillRule: 'nonzero' }, { x: 3, y: 6 })).toBe(true);
  });

  test('deleting a junction takes its edges; regions that lose a loop edge go', () => {
    const net = toggleFace(splitSquare(), faceAt(splitSquare(), { x: 5, y: 5 })!);
    const cut = removeVertices(net, [1]);
    expect(cut.vertices).toHaveLength(5);
    expect(cut.edges).toHaveLength(4);
    expect(cut.regions).toEqual([]);
    const lessEdge = removeEdges(net, [6]);
    expect(lessEdge.regions).toEqual([]);
    expect(lessEdge.vertices).toHaveLength(6);
  });

  test('merging a vertex into another joins their edges', () => {
    let net: VectorNetwork = { vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0.5 }], edges: [], regions: [] };
    net = addEdge(net, 0, 1).net;
    net = addEdge(net, 2, 0).net;
    const merged = mergeVertices(net, 2, 1);
    expect(merged.vertices).toHaveLength(2);
    expect(merged.edges).toEqual([{ a: 0, b: 1 }, { a: 1, b: 0 }]);
  });

  test('smooth and corner points', () => {
    let net = networkFromSubpaths([{ closed: false, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }] }]);
    expect(isSmoothVertex(net, 1)).toBe(false);
    net = toggleSmooth(net, 1);
    expect(isSmoothVertex(net, 1)).toBe(true);
    // Moving one handle with mirroring keeps it smooth
    const moved = setHandle(net, 0, 'b', { x: -5, y: 3 }, true);
    expect(isSmoothVertex(moved, 1)).toBe(true);
    expect(isSmoothVertex(setHandle(net, 0, 'b', { x: -5, y: 3 }, false), 1)).toBe(false);
    expect(isSmoothVertex(toggleSmooth(net, 1), 1)).toBe(false);
  });

  test('closest point on an edge, and moving vertices', () => {
    const net = networkFromSubpaths([arc]);
    const c = closestOnEdge(net, 0, { x: 50, y: -40 });
    expect(c.t).toBeCloseTo(0.5, 3);
    expect(c.distance).toBeCloseTo(10, 3);
    expect(moveVertices(net, [1], { x: 5, y: 0 }).vertices[1]).toEqual({ x: 105, y: 0 });
    expect(distanceToNetwork(net, { x: 50, y: -30 })).toBeLessThan(0.5);
  });

  test('a stroked path is hit on its line, not its whole box', () => {
    const { doc, page, id } = fixture();
    const p = make.path(page, { x: 0, y: 0, width: 100, height: 100 }, id);
    Object.assign(p, networkFromSubpaths([{ closed: false, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }] }]));
    const d = add(doc, p);
    expect(hitTest(d, page, { x: 50, y: 51 }, { tolerance: 2 })).toEqual([p.id]);
    expect(hitTest(d, page, { x: 80, y: 20 }, { tolerance: 2 })).toBeUndefined();
  });

  test('files from before vector networks load as networks; bad indices are refused', () => {
    const { doc, page, id } = fixture();
    const p = make.path(page, { width: 10, height: 10 }, id);
    const old = JSON.parse(JSON.stringify(add(doc, p)));
    const raw = old.nodes[p.id];
    delete raw.vertices;
    delete raw.edges;
    delete raw.regions;
    raw.subpaths = [square];
    const result = parseDrawing(old);
    if (!result.ok) throw new Error(result.errors.join('\n'));
    const parsed = result.drawing.nodes[p.id] as typeof p;
    expect(parsed.vertices).toHaveLength(4);
    expect(parsed.regions).toHaveLength(1);
    expect('subpaths' in parsed).toBe(false);

    const bad = JSON.parse(JSON.stringify(add(doc, { ...p, ...networkFromSubpaths([square]) })));
    bad.nodes[p.id].edges[0].b = 9;
    expect(parseDrawing(bad).ok).toBe(false);
    const open = JSON.parse(JSON.stringify(add(doc, { ...p, ...networkFromSubpaths([square]) })));
    open.nodes[p.id].regions = [{ loops: [[0, 1]] }];
    const refused = parseDrawing(open);
    expect(refused.ok ? '' : refused.errors.join(' ')).toContain('closed loop');
  });
});
