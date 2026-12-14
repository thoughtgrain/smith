import { describe, expect, test } from 'bun:test';
import { hitTest, marqueeSelect } from '../src/geometry/hit.ts';
import { snapBox, snapTargets, snapToGrid } from '../src/geometry/snap.ts';
import { align, distribute, moveBy } from '../src/geometry/arrange.ts';
import { worldBounds, worldCorners } from '../src/geometry/transform.ts';
import { add, apply, fixture, make } from './helpers.ts';

const close = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 6);

function scene() {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 100, y: 100, width: 200, height: 200 }, id);
  let d = add(doc, frame);
  const inner = make.rect(frame.id, { x: 20, y: 20, width: 50, height: 50 }, id);
  const spill = make.rect(frame.id, { x: 180, y: 180, width: 60, height: 60 }, id);
  d = add(add(d, inner), spill);
  const dot = make.ellipse(page, { x: 400, y: 100, width: 100, height: 100 }, id);
  d = add(d, dot);
  return { doc: d, page, frame, inner, spill, dot, id };
}

describe('transforms', () => {
  test('a layer inside a frame is placed relative to it', () => {
    const s = scene();
    expect(worldBounds(s.doc, s.inner.id)).toEqual({ x: 120, y: 120, width: 50, height: 50 });
  });

  test('rotation turns about the centre', () => {
    const s = scene();
    const doc = apply(s.doc, { type: 'set', id: s.inner.id, props: { rotation: 90, width: 100, height: 20 } });
    const [tl] = worldCorners(doc, s.inner.id);
    // A 100×20 box at (120,120) turned 90° clockwise about (170,130): its top-left lands at (180,80).
    close(tl.x, 180);
    close(tl.y, 80);
    const b = worldBounds(doc, s.inner.id);
    close(b.width, 20);
    close(b.height, 100);
  });
});

describe('hit testing', () => {
  test('returns the path from the top-level layer down', () => {
    const s = scene();
    expect(hitTest(s.doc, s.page, { x: 130, y: 130 })).toEqual([s.frame.id, s.inner.id]);
    expect(hitTest(s.doc, s.page, { x: 250, y: 250 })).toEqual([s.frame.id]);
    expect(hitTest(s.doc, s.page, { x: 20, y: 20 })).toBeUndefined();
  });

  test('a clipping frame hides what spills outside it', () => {
    const s = scene();
    expect(hitTest(s.doc, s.page, { x: 320, y: 320 })).toBeUndefined();
    const unclipped = apply(s.doc, { type: 'set', id: s.frame.id, props: { clip: false } });
    expect(hitTest(unclipped, s.page, { x: 320, y: 320 })).toEqual([s.frame.id, s.spill.id]);
  });

  test('ellipses hit their shape, not their box', () => {
    const s = scene();
    expect(hitTest(s.doc, s.page, { x: 450, y: 150 })).toEqual([s.dot.id]);
    expect(hitTest(s.doc, s.page, { x: 405, y: 105 })).toBeUndefined();
  });

  test('hidden and locked layers are skipped', () => {
    const s = scene();
    const locked = apply(s.doc, { type: 'set', id: s.inner.id, props: { locked: true } });
    expect(hitTest(locked, s.page, { x: 130, y: 130 })).toEqual([s.frame.id]);
    const hidden = apply(s.doc, { type: 'set', id: s.dot.id, props: { visible: false } });
    expect(hitTest(hidden, s.page, { x: 450, y: 150 })).toBeUndefined();
  });

  test('a line with no height can still be clicked within the tolerance', () => {
    const { doc, page, id } = fixture();
    const line = make.rect(page, { x: 0, y: 50, width: 100, height: 0 }, id);
    const d = add(doc, line);
    expect(hitTest(d, page, { x: 50, y: 52 })).toBeUndefined();
    expect(hitTest(d, page, { x: 50, y: 52 }, { tolerance: 3 })).toEqual([line.id]);
  });

  test('a rotated shape hits in its own frame', () => {
    const s = scene();
    const doc = apply(s.doc, { type: 'set', id: s.inner.id, props: { rotation: 45 } });
    // The corner region of the unrotated box is empty once it turns.
    expect(hitTest(doc, s.page, { x: 121, y: 121 })).toEqual([s.frame.id]);
    expect(hitTest(doc, s.page, { x: 145, y: 145 })).toEqual([s.frame.id, s.inner.id]);
  });

  test('marquee selects the parent’s children it touches', () => {
    const s = scene();
    expect(marqueeSelect(s.doc, s.page, { x: 0, y: 0, width: 420, height: 120 })).toEqual([s.frame.id, s.dot.id]);
    expect(marqueeSelect(s.doc, s.frame.id, { x: 100, y: 100, width: 50, height: 50 })).toEqual([s.inner.id]);
  });
});

describe('snapping', () => {
  test('lines up an edge and draws the guide', () => {
    const result = snapBox({ x: 103, y: 500, width: 50, height: 50 }, [{ x: 100, y: 0, width: 80, height: 80 }], 5);
    expect(result.dx).toBe(-3);
    expect(result.dy).toBe(0);
    expect(result.guides).toEqual([{ axis: 'x', at: 100, from: 0, to: 550 }]);
  });

  test('prefers the closest match and ignores anything past the threshold', () => {
    const targets = [{ x: 0, y: 0, width: 100, height: 100 }];
    expect(snapBox({ x: 48, y: 300, width: 4, height: 4 }, targets, 5).dx).toBe(0); // centre 50 already lines up
    expect(snapBox({ x: 110, y: 300, width: 10, height: 10 }, targets, 5).dx).toBe(0);
    expect(snapBox({ x: 97, y: 98, width: 10, height: 10 }, targets, 5)).toMatchObject({ dx: -2, dy: 2 }) // the centre (102) is closer than the left edge (97);
  });

  test('targets are the siblings and the parent frame', () => {
    const s = scene();
    const boxes = snapTargets(s.doc, [s.inner.id]);
    expect(boxes).toContainEqual({ x: 100, y: 100, width: 200, height: 200 });
    expect(boxes).toContainEqual({ x: 280, y: 280, width: 60, height: 60 });
    expect(boxes).toHaveLength(2);
  });

  test('grid', () => {
    expect(snapToGrid(10.4)).toBe(10);
    expect(snapToGrid(13, 8)).toBe(16);
  });
});

describe('arranging', () => {
  test('moveBy moves the topmost layers once', () => {
    const s = scene();
    const ops = moveBy(s.doc, [s.frame.id, s.inner.id], 10, 5);
    expect(ops).toEqual([{ type: 'set', id: s.frame.id, props: { x: 110, y: 105 } }]);
  });

  test('moveBy inside a rotated frame moves along the page, not the frame', () => {
    const s = scene();
    const turned = apply(s.doc, { type: 'set', id: s.frame.id, props: { rotation: 90 } });
    const before = worldBounds(turned, s.inner.id);
    const after = worldBounds(apply(turned, ...moveBy(turned, [s.inner.id], 10, 0)), s.inner.id);
    close(after.x - before.x, 10);
    close(after.y - before.y, 0);
  });

  test('align to each other, or a single layer to its frame', () => {
    const s = scene();
    const lefts = apply(s.doc, ...align(s.doc, [s.inner.id, s.spill.id], 'left'));
    expect(worldBounds(lefts, s.spill.id).x).toBe(120);
    const centred = apply(s.doc, ...align(s.doc, [s.inner.id], 'center-h'));
    expect(worldBounds(centred, s.inner.id).x).toBe(175);
    expect(align(s.doc, [s.dot.id], 'left')).toEqual([]);
  });

  test('distribute evens the gaps and keeps the ends', () => {
    const { doc, page, id } = fixture();
    const a = make.rect(page, { x: 0, width: 10 }, id);
    const b = make.rect(page, { x: 15, width: 20 }, id);
    const c = make.rect(page, { x: 90, width: 10 }, id);
    const d = add(add(add(doc, a), b), c);
    const next = apply(d, ...distribute(d, [c.id, a.id, b.id], 'h'));
    expect(worldBounds(next, a.id).x).toBe(0);
    expect(worldBounds(next, b.id).x).toBe(40);
    expect(worldBounds(next, c.id).x).toBe(90);
  });
});
