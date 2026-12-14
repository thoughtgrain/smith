import { networkFromSubpaths } from '../src/geometry/network.ts';
import { describe, expect, test } from 'bun:test';
import { resizeBox, resizeNode, resizeSelection, rotateBy, normalizeAngle, frameAt, placementUnder } from '../src/geometry/resize.ts';
import { worldBounds, worldCorners } from '../src/geometry/transform.ts';
import { copyLayers, deleteLayers, duplicate, group, pasteClip, reorder, reparent, ungroup } from '../src/ops/structure.ts';
import { counterIds } from '../src/model/create.ts';
import { applyOps } from '../src/ops/ops.ts';
import { add, apply, fixture, make } from './helpers.ts';

// Positions are stored to 3 decimals, so anything derived from them is exact to about 0.001.
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 2);

function scene() {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 100, y: 100, width: 300, height: 300 }, id);
  let d = add(doc, frame);
  const a = make.rect(frame.id, { x: 10, y: 10, width: 40, height: 20 }, id);
  const b = make.rect(frame.id, { x: 100, y: 50, width: 20, height: 20 }, id);
  const c = make.ellipse(frame.id, { x: 200, y: 200, width: 30, height: 30 }, id);
  d = add(add(add(d, a), b), c);
  return { doc: d, page, frame, a, b, c, id };
}

describe('resizeBox', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 };
  test('a corner follows the pointer and the opposite corner stays', () => {
    expect(resizeBox(box, 'se', { x: 120, y: 80 })).toEqual({ x: 0, y: 0, width: 120, height: 80 });
    expect(resizeBox(box, 'nw', { x: 20, y: 10 })).toEqual({ x: 20, y: 10, width: 80, height: 40 });
  });
  test('an edge moves one side', () => {
    expect(resizeBox(box, 'e', { x: 150, y: 999 })).toEqual({ x: 0, y: 0, width: 150, height: 50 });
    expect(resizeBox(box, 'n', { x: 999, y: -10 })).toEqual({ x: 0, y: -10, width: 100, height: 60 });
  });
  test('never flips or collapses', () => {
    expect(resizeBox(box, 'e', { x: -50, y: 0 }).width).toBe(1);
    expect(resizeBox(box, 'nw', { x: 500, y: 500 })).toEqual({ x: 99, y: 49, width: 1, height: 1 });
  });
  test('keeps the ratio', () => {
    expect(resizeBox(box, 'se', { x: 200, y: 60 }, { keepRatio: true })).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(resizeBox(box, 'e', { x: 200, y: 0 }, { keepRatio: true })).toEqual({ x: 0, y: -25, width: 200, height: 100 });
  });
  test('from the centre', () => {
    expect(resizeBox(box, 'e', { x: 110, y: 0 }, { fromCenter: true })).toEqual({ x: -10, y: 0, width: 120, height: 50 });
  });
});

describe('resizing layers', () => {
  test('a layer in a frame resizes in page coordinates', () => {
    const s = scene();
    const next = apply(s.doc, ...resizeNode(s.doc, s.a.id, 'se', { x: 160, y: 140 }));
    expect(worldBounds(next, s.a.id)).toEqual({ x: 110, y: 110, width: 50, height: 30 });
  });

  test('a rotated layer resizes along its own sides, keeping the far corner', () => {
    const s = scene();
    const turned = apply(s.doc, { type: 'set', id: s.a.id, props: { rotation: 30 } });
    const [tl] = worldCorners(turned, s.a.id);
    const [, , br] = worldCorners(turned, s.a.id);
    const target = { x: br.x + 10, y: br.y + 10 };
    const next = apply(turned, ...resizeNode(turned, s.a.id, 'se', target));
    const corners = worldCorners(next, s.a.id);
    close(corners[0].x, tl.x);
    close(corners[0].y, tl.y);
    expect(next.nodes[s.a.id]!.rotation).toBe(30);
  });

  test('a path scales its points; a group scales its children', () => {
    const { doc, page, id } = fixture();
    const p = make.path(page, { width: 10, height: 10 }, id);
    Object.assign(p, networkFromSubpaths([{ closed: false, points: [{ x: 0, y: 0, out: { x: 5, y: 0 } }, { x: 10, y: 10 }] }]));
    const d = add(doc, p);
    const next = apply(d, ...resizeNode(d, p.id, 'se', { x: 20, y: 30 }));
    const scaled = next.nodes[p.id] as typeof p;
    expect(scaled.vertices).toEqual([{ x: 0, y: 0 }, { x: 20, y: 30 }]);
    expect(scaled.edges).toEqual([{ a: 0, b: 1, ta: { x: 10, y: 0 } }]);
  });

  test('several layers scale as one box', () => {
    const s = scene();
    const ops = resizeSelection(s.doc, [s.a.id, s.b.id], 'e', { x: 330, y: 0 });
    const next = apply(s.doc, ...ops);
    expect(worldBounds(next, s.a.id)).toEqual({ x: 110, y: 110, width: 80, height: 20 });
    expect(worldBounds(next, s.b.id)).toEqual({ x: 290, y: 150, width: 40, height: 20 });
  });
});

describe('rotating', () => {
  test('one layer turns about its centre', () => {
    const s = scene();
    const before = worldBounds(s.doc, s.a.id);
    const next = apply(s.doc, ...rotateBy(s.doc, [s.a.id], 90));
    const after = worldBounds(next, s.a.id);
    close(after.x + after.width / 2, before.x + before.width / 2);
    close(after.y + after.height / 2, before.y + before.height / 2);
    close(after.width, 20);
    expect(next.nodes[s.a.id]!.rotation).toBe(90);
  });

  test('angles stay in (-180, 180]', () => {
    expect(normalizeAngle(270)).toBe(-90);
    expect(normalizeAngle(-180)).toBe(180);
    expect(normalizeAngle(540)).toBe(180);
  });
});

describe('structure', () => {
  test('frameAt finds the deepest frame under the point', () => {
    const s = scene();
    expect(frameAt(s.doc, s.page, { x: 150, y: 150 })).toBe(s.frame.id);
    expect(frameAt(s.doc, s.page, { x: 50, y: 50 })).toBe(s.page);
  });

  test('reparent keeps layers in place on the page', () => {
    const s = scene();
    const before = worldBounds(s.doc, s.a.id);
    const next = apply(s.doc, ...reparent(s.doc, [s.a.id], s.page));
    expect(next.nodes[s.a.id]!.parent).toBe(s.page);
    expect(worldBounds(next, s.a.id)).toEqual(before);
  });

  test('reparent into a rotated frame keeps the layer where it is', () => {
    const s = scene();
    const { doc, page, id } = { doc: s.doc, page: s.page, id: s.id };
    const outside = make.rect(page, { x: 500, y: 500, width: 10, height: 10 }, id);
    let d = add(doc, outside);
    d = apply(d, { type: 'set', id: s.frame.id, props: { rotation: 45 } });
    const before = worldCorners(d, outside.id);
    const next = apply(d, ...reparent(d, [outside.id], s.frame.id));
    const after = worldCorners(next, outside.id);
    before.forEach((p, i) => { close(after[i]!.x, p.x); close(after[i]!.y, p.y); });
    expect(placementUnder(next, outside.id, page).rotation).toBe(0);
  });

  test('a frame cannot be moved inside itself', () => {
    const s = scene();
    expect(reparent(s.doc, [s.frame.id], s.a.id)).toEqual([]);
  });

  test('layer order', () => {
    const s = scene();
    const order = (d: typeof s.doc) => (d.nodes[s.frame.id] as typeof s.frame).children;
    expect(order(apply(s.doc, ...reorder(s.doc, [s.a.id], 'forward')))).toEqual([s.b.id, s.a.id, s.c.id]);
    expect(order(apply(s.doc, ...reorder(s.doc, [s.a.id], 'front')))).toEqual([s.b.id, s.c.id, s.a.id]);
    expect(order(apply(s.doc, ...reorder(s.doc, [s.c.id], 'back')))).toEqual([s.c.id, s.a.id, s.b.id]);
    expect(order(apply(s.doc, ...reorder(s.doc, [s.b.id, s.c.id], 'backward')))).toEqual([s.b.id, s.c.id, s.a.id]);
    expect(reorder(s.doc, [s.c.id], 'forward')).toEqual([]);
  });

  test('duplicate puts a copy just above, offset, with new ids throughout', () => {
    const s = scene();
    const { ops, ids } = duplicate(s.doc, [s.frame.id], 10, counterIds('d'));
    const next = apply(s.doc, ...ops);
    expect(next.pages[0]!.children).toEqual([s.frame.id, ids[0]]);
    const copy = next.nodes[ids[0]!] as typeof s.frame;
    expect(copy.x).toBe(110);
    expect(copy.children).toHaveLength(3);
    expect(copy.children.every(c => !s.doc.nodes[c] && next.nodes[c]!.parent === copy.id)).toBe(true);
  });

  test('group and ungroup keep everything in place', () => {
    const s = scene();
    const g = group(s.doc, [s.b.id, s.a.id], counterIds('g'))!;
    const grouped = apply(s.doc, ...g.ops);
    const gNode = grouped.nodes[g.id] as typeof s.frame;
    expect(gNode.parent).toBe(s.frame.id);
    expect(worldBounds(grouped, g.id)).toEqual({ x: 110, y: 110, width: 110, height: 60 });
    expect(worldBounds(grouped, s.a.id)).toEqual(worldBounds(s.doc, s.a.id));
    expect(worldBounds(grouped, s.b.id)).toEqual(worldBounds(s.doc, s.b.id));
    const un = ungroup(grouped, [g.id]);
    const back = apply(grouped, ...un.ops);
    expect(back.nodes[g.id]).toBeUndefined();
    expect(worldBounds(back, s.a.id)).toEqual(worldBounds(s.doc, s.a.id));
    expect((back.nodes[s.frame.id] as typeof s.frame).children).toEqual([s.b.id, s.a.id, s.c.id]);
  });

  test('copy and paste across parents lands at the same place on the page', () => {
    const s = scene();
    const clip = copyLayers(s.doc, [s.a.id]);
    const { ops, ids } = pasteClip(s.doc, JSON.parse(JSON.stringify(clip)), s.page, 0, counterIds('p'));
    const next = apply(s.doc, ...ops);
    expect(worldBounds(next, ids[0]!)).toEqual(worldBounds(s.doc, s.a.id));
  });

  test('delete removes each layer once', () => {
    const s = scene();
    expect(deleteLayers(s.doc, [s.a.id, s.frame.id])).toEqual([{ type: 'delete', id: s.frame.id }]);
    expect(Object.keys(applyOps(s.doc, deleteLayers(s.doc, [s.frame.id])).doc.nodes)).toEqual([]);
  });
});
