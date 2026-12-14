import { describe, expect, test } from 'bun:test';
import { distanceToPath, insidePath, normalizePath, pathBounds } from '../src/geometry/path.ts';
import { hitTest } from '../src/geometry/hit.ts';
import { add, fixture, make } from './helpers.ts';
import type { SubPath } from '../src/model/types.ts';

const arc: SubPath = { closed: false, points: [{ x: 0, y: 0, out: { x: 0, y: -40 } }, { x: 100, y: 0, in: { x: 0, y: -40 } }] };
const square: SubPath = { closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] };

describe('path geometry', () => {
  test('bounds include where a curve bulges past its points', () => {
    const b = pathBounds([arc])!;
    expect(b.x).toBe(0);
    expect(b.width).toBe(100);
    expect(b.y).toBeCloseTo(-30, 6); // a cubic with both handles at -40 peaks at 3/4 of that
    expect(b.height).toBeCloseTo(30, 6);
  });

  test('normalize moves the points to start at 0,0 and the layer to match', () => {
    const n = normalizePath(50, 50, [arc]);
    expect(n).toMatchObject({ x: 50, y: 20, width: 100, height: 30 });
    expect(n.subpaths[0]!.points[0]).toEqual({ x: 0, y: 30, out: { x: 0, y: -40 } });
  });

  test('inside, by fill rule', () => {
    const inner: SubPath = { closed: true, points: [{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }] };
    expect(insidePath({ subpaths: [square], fillRule: 'nonzero' }, { x: 5, y: 5 })).toBe(true);
    expect(insidePath({ subpaths: [square], fillRule: 'nonzero' }, { x: 15, y: 5 })).toBe(false);
    expect(insidePath({ subpaths: [square, inner], fillRule: 'evenodd' }, { x: 5, y: 5 })).toBe(false);
    expect(insidePath({ subpaths: [square, inner], fillRule: 'nonzero' }, { x: 5, y: 5 })).toBe(true);
  });

  test('distance to the outline follows the curve', () => {
    expect(distanceToPath([arc], { x: 50, y: -30 })).toBeLessThan(0.5);
    expect(distanceToPath([arc], { x: 50, y: 0 })).toBeGreaterThan(29);
  });

  test('a stroked path is hit on its line, not its whole box', () => {
    const { doc, page, id } = fixture();
    const p = make.path(page, { x: 0, y: 0, width: 100, height: 100 }, id);
    p.subpaths = [{ closed: false, points: [{ x: 0, y: 0 }, { x: 100, y: 100 }] }];
    const d = add(doc, p);
    expect(hitTest(d, page, { x: 50, y: 51 }, { tolerance: 2 })).toEqual([p.id]);
    expect(hitTest(d, page, { x: 80, y: 20 }, { tolerance: 2 })).toBeUndefined();
  });
});
