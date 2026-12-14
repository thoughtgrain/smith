import { describe, expect, test } from 'bun:test';
import { booleanShapes, combine, outlineOf } from '../src/geometry/boolean.ts';
import { pathBounds } from '../src/geometry/path.ts';
import { insidePath } from '../src/geometry/network.ts';
import { worldBounds } from '../src/geometry/transform.ts';
import { counterIds } from '../src/model/create.ts';
import { add, apply, fixture, make } from './helpers.ts';
import type { PathNode } from '../src/model/types.ts';

function two() {
  const { doc, page, id } = fixture();
  const a = make.rect(page, { x: 0, y: 0, width: 100, height: 100, name: 'Back' }, id);
  a.fills = [{ type: 'solid', color: '#112233', opacity: 1 }];
  const b = make.rect(page, { x: 50, y: 50, width: 100, height: 100, name: 'Front' }, id);
  return { doc: add(add(doc, a), b), page, a, b };
}

const area = (mp: ReturnType<typeof combine>) => mp.reduce((sum, poly) => sum + poly.reduce((s, ring, i) => {
  let a = 0;
  for (let k = 0; k < ring.length - 1; k++) a += ring[k]![0] * ring[k + 1]![1] - ring[k + 1]![0] * ring[k]![1];
  return s + (i === 0 ? 1 : -1) * Math.abs(a) / 2;
}, 0), 0);

describe('booleans', () => {
  test('the four operations on two overlapping squares', () => {
    const s = two();
    expect(area(combine(s.doc, [s.a.id, s.b.id], 'union'))).toBeCloseTo(17500, 3);
    expect(area(combine(s.doc, [s.a.id, s.b.id], 'intersect'))).toBeCloseTo(2500, 3);
    expect(area(combine(s.doc, [s.b.id, s.a.id], 'subtract'))).toBeCloseTo(7500, 3);
    expect(area(combine(s.doc, [s.a.id, s.b.id], 'exclude'))).toBeCloseTo(15000, 3);
  });

  test('subtract takes the front shape out of the back one, whatever the selection order', () => {
    const s = two();
    const r = booleanShapes(s.doc, [s.b.id, s.a.id], 'subtract', 'Subtract', counterIds('b'));
    const next = apply(s.doc, ...r.ops);
    const node = next.nodes[r.id!] as PathNode;
    expect(next.nodes[s.a.id]).toBeUndefined();
    expect(next.nodes[s.b.id]).toBeUndefined();
    expect(worldBounds(next, node.id)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(node.fills[0]).toMatchObject({ color: '#112233' });
    expect(insidePath(node, { x: 10, y: 10 })).toBe(true);
    expect(insidePath(node, { x: 75, y: 75 })).toBe(false);
    expect(next.pages[0]!.children).toEqual([node.id]);
  });

  test('exclude leaves a hole where the shapes overlap', () => {
    const s = two();
    const r = booleanShapes(s.doc, [s.a.id, s.b.id], 'exclude', 'Exclude', counterIds('b'));
    const node = apply(s.doc, ...r.ops).nodes[r.id!] as PathNode;
    expect(insidePath(node, { x: 75, y: 75 })).toBe(false);
    expect(insidePath(node, { x: 25, y: 25 })).toBe(true);
    expect(insidePath(node, { x: 125, y: 125 })).toBe(true);
  });

  test('an empty result changes nothing', () => {
    const { doc, page, id } = fixture();
    const a = make.rect(page, { x: 0, y: 0, width: 10, height: 10 }, id);
    const b = make.rect(page, { x: 50, y: 50, width: 10, height: 10 }, id);
    const d = add(add(doc, a), b);
    expect(booleanShapes(d, [a.id, b.id], 'intersect', 'Intersect')).toEqual({ ops: [], id: null });
  });

  test('curves are followed closely', () => {
    const { doc, page, id } = fixture();
    const c = make.ellipse(page, { x: 0, y: 0, width: 100, height: 100 }, id);
    const sq = make.rect(page, { x: 50, y: 0, width: 100, height: 100 }, id);
    const d = add(add(doc, c), sq);
    // The circle's left half, plus the whole square: π·50²/2 + 100·100, to within a square unit
    expect(Math.abs(area(combine(d, [c.id, sq.id], 'union')) - (Math.PI * 2500 / 2 + 10000))).toBeLessThan(1);
  });

  test('outlines: a rounded rectangle and an ellipse stay in their boxes', () => {
    const { page } = fixture();
    const r = make.rect(page, { width: 40, height: 20 });
    r.radius = 6;
    expect(pathBounds(outlineOf(r))).toEqual({ x: 0, y: 0, width: 40, height: 20 });
    const e = make.ellipse(page, { width: 30, height: 10 });
    const b = pathBounds(outlineOf(e))!;
    expect(b.width).toBeCloseTo(30, 6);
    expect(b.height).toBeCloseTo(10, 6);
  });
});
