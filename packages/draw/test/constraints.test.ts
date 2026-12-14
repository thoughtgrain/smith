import { describe, expect, test } from 'bun:test';
import { clampTo, constrainedBox, constraintCss } from '../src/geometry/constraints.ts';
import { resizeNode } from '../src/geometry/resize.ts';
import { exportHtml } from '../src/export/html.ts';
import { reflow } from '../src/layout/autolayout.ts';
import { propsFromSpec } from '../src/ai/spec.ts';
import { parseDrawing } from '../src/model/validate.ts';
import type { Constraints, DrawNode } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

function screen(constraints?: Constraints) {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 0, y: 0, width: 400, height: 300, name: 'Screen' }, id);
  let d = add(doc, frame);
  const button = make.rect(frame.id, { x: 300, y: 250, width: 80, height: 30, name: 'Button' }, id);
  if (constraints) button.constraints = constraints;
  d = add(d, button);
  return { doc: d, frame, button, id };
}

const at = (doc: { nodes: Record<string, DrawNode> }, id: string) => {
  const n = doc.nodes[id]!;
  return { x: n.x, y: n.y, width: n.width, height: n.height };
};

describe('constrainedBox', () => {
  const kid = { x: 100, y: 50, width: 40, height: 20 };
  const grow = (c: Constraints) => constrainedBox({ ...kid, constraints: c }, { width: 200, height: 100 }, { width: 300, height: 200 });

  test('each kind follows the frame the way Figma does', () => {
    expect(grow({ h: 'left', v: 'top' })).toEqual(kid);
    expect(grow({ h: 'right', v: 'bottom' })).toEqual({ x: 200, y: 150, width: 40, height: 20 });
    expect(grow({ h: 'left-right', v: 'top-bottom' })).toEqual({ x: 100, y: 50, width: 140, height: 120 });
    expect(grow({ h: 'center', v: 'center' })).toEqual({ x: 150, y: 100, width: 40, height: 20 });
    expect(grow({ h: 'scale', v: 'scale' })).toEqual({ x: 150, y: 100, width: 60, height: 40 });
  });

  test('a stretched child stops at its limits', () => {
    const box = constrainedBox({ ...kid, constraints: { h: 'left-right', v: 'top' }, limits: { maxWidth: 100 } }, { width: 200, height: 100 }, { width: 300, height: 100 });
    expect(box.width).toBe(100);
    expect(clampTo({ minHeight: 10 }, 'height', 4)).toBe(10);
  });
});

describe('resizing a frame', () => {
  test('children keep their place by default, and follow their constraints when they have them', () => {
    const still = screen();
    const a = apply(still.doc, ...resizeNode(still.doc, still.frame.id, 'se', { x: 500, y: 400 }));
    expect(at(a, still.button.id)).toEqual({ x: 300, y: 250, width: 80, height: 30 });

    const pinned = screen({ h: 'right', v: 'bottom' });
    const b = apply(pinned.doc, ...resizeNode(pinned.doc, pinned.frame.id, 'se', { x: 500, y: 400 }));
    expect(at(b, pinned.button.id)).toEqual({ x: 400, y: 350, width: 80, height: 30 });
  });

  test('a stretching child that is a frame carries its own children along', () => {
    const s = screen();
    const bar = make.frame(s.frame.id, { x: 0, y: 0, width: 400, height: 40, name: 'Bar' }, s.id);
    bar.constraints = { h: 'left-right', v: 'top' };
    let d = add(s.doc, bar);
    const icon = make.rect(bar.id, { x: 370, y: 10, width: 20, height: 20, name: 'Icon' }, s.id);
    icon.constraints = { h: 'right', v: 'top' };
    d = add(d, icon);
    d = apply(d, ...resizeNode(d, s.frame.id, 'e', { x: 600, y: 0 }));
    expect(d.nodes[bar.id]!.width).toBe(600);
    expect(d.nodes[icon.id]!.x).toBe(570);
  });

  test('a handle drag stops at the layer’s limits, with the other side staying put', () => {
    const s = screen();
    const d = apply(s.doc, { type: 'set', id: s.frame.id, props: { limits: { minWidth: 320, maxHeight: 350 } } });
    const r = apply(d, ...resizeNode(d, s.frame.id, 'sw', { x: 200, y: 600 }));
    expect(at(r, s.frame.id)).toEqual({ x: 80, y: 0, width: 320, height: 350 });
  });
});

describe('auto layout with limits', () => {
  test('a fill child stops at its max and the others share what it left', () => {
    const { doc, page, id } = fixture();
    const row = make.frame(page, { x: 0, y: 0, width: 400, height: 50, name: 'Row' }, id);
    row.layout = { direction: 'row', gap: 0, padding: [0, 0, 0, 0], justify: 'start', align: 'start', wrap: false };
    let d = add(doc, row);
    const a = make.rect(row.id, { width: 10, height: 10, name: 'A' }, id);
    const b = make.rect(row.id, { width: 10, height: 10, name: 'B' }, id);
    a.layoutSizing = { h: 'fill', v: 'fixed' };
    b.layoutSizing = { h: 'fill', v: 'fixed' };
    a.limits = { maxWidth: 100 };
    d = add(add(d, a), b);
    d = apply(d, ...reflow(d, [row.id]));
    expect(d.nodes[a.id]!.width).toBe(100);
    expect(d.nodes[b.id]!.width).toBe(300);
  });

  test('a hugging frame stays within its own limits', () => {
    const { doc, page, id } = fixture();
    const col = make.frame(page, { x: 0, y: 0, width: 10, height: 10, name: 'Col' }, id);
    col.layout = { direction: 'column', gap: 0, padding: [0, 0, 0, 0], justify: 'start', align: 'start', wrap: false };
    col.layoutSizing = { h: 'hug', v: 'hug' };
    col.limits = { minWidth: 200, maxHeight: 50 };
    let d = add(doc, col);
    d = add(d, make.rect(col.id, { width: 40, height: 80, name: 'Tall' }, id));
    d = apply(d, ...reflow(d, [col.id]));
    expect([d.nodes[col.id]!.width, d.nodes[col.id]!.height]).toEqual([200, 50]);
  });
});

describe('HTML', () => {
  test('constraints become right, stretch, centre and percentage positions', () => {
    const css = (c: Constraints) => constraintCss({ x: 300, y: 250, width: 80, height: 30, constraints: c }, { width: 400, height: 300 });
    expect(css({ h: 'right', v: 'bottom' })).toMatchObject({ right: '20px', bottom: '20px', width: '80px' });
    expect(css({ h: 'left-right', v: 'top' })).toMatchObject({ left: '300px', right: '20px', top: '250px' });
    expect(css({ h: 'left-right', v: 'top' }).width).toBeUndefined();
    expect(css({ h: 'center', v: 'top' }).left).toBe('calc(50% + 100px)');
    expect(css({ h: 'scale', v: 'scale' })).toMatchObject({ left: '75%', width: '20%', top: '83.33%' });
  });

  test('the export uses them, with limits as min and max sizes', () => {
    const s = screen({ h: 'right', v: 'bottom' });
    const d = apply(s.doc, { type: 'set', id: s.button.id, props: { limits: { minWidth: 60 } } });
    const out = exportHtml(d, s.frame.id);
    expect(out.css).toContain('right: 20px');
    expect(out.css).toContain('bottom: 20px');
    expect(out.css).toContain('min-width: 60px');
  });
});

describe('model and chats', () => {
  test('they survive a save, and a min above its max is refused', () => {
    const s = screen({ h: 'scale', v: 'center' });
    const ok = parseDrawing(JSON.parse(JSON.stringify(apply(s.doc, { type: 'set', id: s.button.id, props: { limits: { maxWidth: 90 } } }))));
    expect(ok.ok).toBe(true);
    const bad = JSON.parse(JSON.stringify(s.doc));
    bad.nodes[s.button.id].limits = { minWidth: 100, maxWidth: 50 };
    expect(parseDrawing(bad).ok).toBe(false);
  });

  test('a chat can change one axis or one limit, clears with left/top and null, and the size is clamped', () => {
    const s = screen({ h: 'right', v: 'bottom' });
    const set = (d: typeof s.doc, spec: Record<string, unknown>) => apply(d, { type: 'set', id: s.button.id, props: propsFromSpec(d, s.button.id, spec).props });
    let d = set(s.doc, { constraints: { h: 'center' } });
    expect(d.nodes[s.button.id]!.constraints).toEqual({ h: 'center', v: 'bottom' });
    d = set(d, { limits: { maxWidth: 50 } });
    expect(d.nodes[s.button.id]!.width).toBe(50);
    d = set(d, { constraints: { h: 'left', v: 'top' }, limits: { maxWidth: null } });
    expect('constraints' in d.nodes[s.button.id]!).toBe(false);
    expect('limits' in d.nodes[s.button.id]!).toBe(false);
  });
});

import { moveLayers } from '../src/ops/structure.ts';
describe('moveLayers', () => {
  function stack() {
    const { doc, page, id } = fixture();
    const f = make.frame(page, { x: 100, y: 100, width: 300, height: 300, name: 'F' }, id);
    let d = add(doc, f);
    const names = ['a', 'b', 'c', 'd'].map(n => make.rect(f.id, { x: 10, y: 10, width: 10, height: 10, name: n }, id));
    for (const n of names) d = add(d, n);
    const loose = make.rect(page, { x: 150, y: 150, width: 10, height: 10, name: 'loose' }, id);
    d = add(d, loose);
    return { d, f, ids: names.map(n => n.id), loose };
  }
  const order = (d: ReturnType<typeof stack>['d'], f: string) => (d.nodes[f] as { children: string[] }).children.map(id => d.nodes[id]!.name).join('');

  test('reorders within a parent, up and down, several at once', () => {
    const s = stack();
    expect(order(apply(s.d, ...moveLayers(s.d, [s.ids[0]!], s.f.id, 4)), s.f.id)).toBe('bcda');
    expect(order(apply(s.d, ...moveLayers(s.d, [s.ids[3]!], s.f.id, 0)), s.f.id)).toBe('dabc');
    expect(order(apply(s.d, ...moveLayers(s.d, [s.ids[0]!, s.ids[2]!], s.f.id, 2)), s.f.id)).toBe('bacd');
    expect(moveLayers(s.d, [s.ids[1]!], s.f.id, 1)).toEqual([]);
  });

  test('brings a layer in from the page, keeping it where it was', () => {
    const s = stack();
    const d = apply(s.d, ...moveLayers(s.d, [s.loose.id], s.f.id, 2));
    expect(order(d, s.f.id)).toBe('abloosecd');
    expect([d.nodes[s.loose.id]!.x, d.nodes[s.loose.id]!.y]).toEqual([50, 50]);
  });

  test('never moves a frame into itself', () => {
    const s = stack();
    expect(moveLayers(s.d, [s.f.id], s.f.id, 0)).toEqual([]);
  });
});
