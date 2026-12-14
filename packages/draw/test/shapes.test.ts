import { describe, expect, test } from 'bun:test';
import { arrowSubpaths, freehandSubpath, polygonPoints, simplifyPoints, starPoints } from '../src/geometry/shapes.ts';
import { measureBetween } from '../src/geometry/measure.ts';
import { layerCss } from '../src/export/html.ts';
import { add, fixture, make } from './helpers.ts';

describe('vector tool shapes', () => {
  test('a triangle points up and fills its box across', () => {
    const pts = polygonPoints(100, 100, 3);
    expect(pts).toHaveLength(3);
    expect(pts[0]).toEqual({ x: 50, y: 0 });
    expect(pts[1]!.y).toBeCloseTo(75, 3);
  });

  test('sides are clamped to 3..60', () => {
    expect(polygonPoints(10, 10, 1)).toHaveLength(3);
    expect(polygonPoints(10, 10, 500)).toHaveLength(60);
  });

  test('a five-point star alternates outer and inner points', () => {
    const pts = starPoints(100, 100, 5);
    expect(pts).toHaveLength(10);
    expect(pts[0]).toEqual({ x: 50, y: 0 });
    const inner = Math.hypot(pts[1]!.x - 50, pts[1]!.y - 50);
    expect(inner).toBeCloseTo(50 * 0.382, 2);
  });

  test('an arrow is a shaft and a chevron meeting at the tip', () => {
    const [shaft, head] = arrowSubpaths({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    expect(shaft!.points.at(-1)).toEqual({ x: 100, y: 0 });
    expect(head!.points[1]).toEqual({ x: 100, y: 0 });
    expect(head!.points[0]!.x).toBeCloseTo(100 - 10 * Math.cos(Math.PI / 6), 2);
    expect(head!.points[0]!.y).toBeCloseTo(-5, 2);
    expect(arrowSubpaths({ x: 1, y: 1 }, { x: 1, y: 1 })).toHaveLength(1);
  });

  test('simplifying a straight wobble keeps only its ends', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i % 2 ? 0.3 : -0.3 }));
    expect(simplifyPoints(pts, 1)).toHaveLength(2);
  });

  test('a pencil loop that comes back to its start closes and curves', () => {
    const circle = Array.from({ length: 64 }, (_, i) => ({ x: 50 + Math.cos((i / 63) * Math.PI * 2) * 40, y: 50 + Math.sin((i / 63) * Math.PI * 2) * 40 }));
    const sub = freehandSubpath(circle, 1);
    expect(sub.closed).toBe(true);
    expect(sub.points.length).toBeLessThan(30);
    expect(sub.points.every(p => p.in && p.out)).toBe(true);
  });
});

describe('measuring', () => {
  test('a box inside another measures its four insets', () => {
    const lines = measureBetween({ x: 20, y: 30, width: 60, height: 40 }, { x: 0, y: 0, width: 100, height: 100 });
    expect(lines.map(l => l.length).sort((a, b) => a - b)).toEqual([20, 20, 30, 30]);
  });

  test('two boxes side by side measure the gap between them', () => {
    const lines = measureBetween({ x: 0, y: 0, width: 50, height: 50 }, { x: 74, y: 10, width: 50, height: 50 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ x1: 50, x2: 74, length: 24 });
    expect(lines[0]!.y1).toBe(30);
  });

  test('diagonal boxes measure both gaps', () => {
    expect(measureBetween({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 30, width: 10, height: 10 }).map(l => l.length)).toEqual([10, 20]);
  });
});

describe('a layer’s own CSS', () => {
  test('is just that layer’s rule, with its selector', () => {
    const { doc, page, id } = fixture();
    const frame = make.frame(page, { width: 300, height: 200, name: 'Card' }, id);
    let d = add(doc, frame);
    const box = make.rect(frame.id, { x: 10, y: 12, width: 40, height: 20, name: 'Chip' }, id);
    box.effects = [{ type: 'drop-shadow', color: '#000000', opacity: 0.2, x: 0, y: 2, blur: 4, spread: 0, visible: true }];
    d = add(d, box);
    const out = layerCss(d, box.id);
    expect(out.selector).toBe('.chip');
    expect(out.css).toContain('left: 10px;');
    expect(out.css).toContain('box-shadow: 0 2px 4px 0 rgba(0, 0, 0, 0.2);');
    expect(out.css).not.toContain('.card');
  });
});
