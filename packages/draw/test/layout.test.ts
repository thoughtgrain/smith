import { networkFromSubpaths } from '../src/geometry/network.ts';
import { describe, expect, test } from 'bun:test';
import { autoLayoutFor, flowIndexAt, reflow, solveFrame } from '../src/layout/autolayout.ts';
import { exportHtml } from '../src/export/html.ts';
import { parseDrawing } from '../src/model/validate.ts';
import { applyOps } from '../src/ops/ops.ts';
import type { AutoLayout, Drawing, FrameNode } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

const row = (over: Partial<AutoLayout> = {}): AutoLayout => ({ direction: 'row', gap: 10, padding: [8, 12, 8, 12], justify: 'start', align: 'start', wrap: false, ...over });

/** A 300×100 row frame with three children of widths 40, 60, 80 */
function strip(layout: AutoLayout = row()) {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 0, y: 0, width: 300, height: 100, name: 'Toolbar' }, id);
  frame.layout = layout;
  let d = add(doc, frame);
  const kids = [40, 60, 80].map((w, i) => make.rect(frame.id, { x: 0, y: 0, width: w, height: 20 + i * 10, name: `Item ${i + 1}` }, id));
  for (const k of kids) d = add(d, k);
  return { doc: d, frame, kids, page, id };
}

const solve = (d: Drawing, id: string) => apply(d, ...solveFrame(d, id));

describe('auto layout', () => {
  test('a row places children after the padding, a gap apart', () => {
    const s = strip();
    const d = solve(s.doc, s.frame.id);
    expect(s.kids.map(k => [d.nodes[k.id]!.x, d.nodes[k.id]!.y])).toEqual([[12, 8], [62, 8], [132, 8]]);
  });

  test('justify and align', () => {
    const s = strip(row({ justify: 'end', align: 'center' }));
    const d = solve(s.doc, s.frame.id);
    // 300 − 12 padding − (180 + 20 gaps) = 88 from the left
    expect(d.nodes[s.kids[0]!.id]!.x).toBe(88);
    // centred in the 84 high inner box: (84 − 20) / 2 + 8
    expect(d.nodes[s.kids[0]!.id]!.y).toBe(40);
    const between = solve(strip(row({ justify: 'space-between' })).doc, s.frame.id);
    expect(between.nodes[s.kids[2]!.id]!.x).toBe(208);
  });

  test('fill shares the free space; fill across stretches', () => {
    const s = strip();
    let d = apply(s.doc, { type: 'set', id: s.kids[1]!.id, props: { layoutSizing: { h: 'fill', v: 'fill' } } });
    d = solve(d, s.frame.id);
    const mid = d.nodes[s.kids[1]!.id]!;
    // 300 − 24 padding − 120 fixed − 20 gaps = 136
    expect(mid.width).toBe(136);
    expect(mid.height).toBe(84);
  });

  test('a hugging frame fits its content', () => {
    const s = strip();
    const d = solve(apply(s.doc, { type: 'set', id: s.frame.id, props: { layoutSizing: { h: 'hug', v: 'hug' } } }), s.frame.id);
    expect([d.nodes[s.frame.id]!.width, d.nodes[s.frame.id]!.height]).toEqual([24 + 180 + 20, 16 + 40]);
  });

  test('a column stacks; hidden and absolute children stay out of the flow', () => {
    const s = strip(row({ direction: 'column', gap: 4, padding: [0, 0, 0, 0] }));
    let d = apply(s.doc, { type: 'set', id: s.kids[0]!.id, props: { visible: false } }, { type: 'set', id: s.kids[2]!.id, props: { layoutAbsolute: true, x: 200, y: 50 } });
    d = solve(d, s.frame.id);
    expect([d.nodes[s.kids[1]!.id]!.x, d.nodes[s.kids[1]!.id]!.y]).toEqual([0, 0]);
    expect([d.nodes[s.kids[2]!.id]!.x, d.nodes[s.kids[2]!.id]!.y]).toEqual([200, 50]);
  });

  test('a wrapping row breaks into lines', () => {
    const s = strip(row({ wrap: true, padding: [0, 0, 0, 0] }));
    const d = solve(apply(s.doc, { type: 'set', id: s.frame.id, props: { width: 120 } }), s.frame.id);
    expect([d.nodes[s.kids[1]!.id]!.x, d.nodes[s.kids[1]!.id]!.y]).toEqual([50, 0]);
    expect([d.nodes[s.kids[2]!.id]!.x, d.nodes[s.kids[2]!.id]!.y]).toEqual([0, 40]);
  });

  test('reflow solves nested frames inside out, then what a parent resized', () => {
    const { doc, page, id } = fixture();
    const outer = make.frame(page, { width: 400, height: 300, name: 'Card' }, id);
    outer.layout = row({ direction: 'column', padding: [16, 16, 16, 16], gap: 8 });
    outer.layoutSizing = { h: 'fixed', v: 'hug' };
    let d = add(doc, outer);
    const inner = make.frame(outer.id, { width: 10, height: 10, name: 'Actions' }, id);
    inner.layout = row({ padding: [0, 0, 0, 0], gap: 8 });
    inner.layoutSizing = { h: 'fill', v: 'hug' };
    d = add(d, inner);
    const a = make.rect(inner.id, { width: 80, height: 40 }, id);
    const b = make.rect(inner.id, { width: 80, height: 40 }, id);
    b.layoutSizing = { h: 'fill', v: 'fixed' };
    d = add(add(d, a), b);
    d = applyOps(d, reflow(d, [b.id])).doc;
    expect(d.nodes[inner.id]!.width).toBe(368);
    expect(d.nodes[inner.id]!.height).toBe(40);
    expect(d.nodes[outer.id]!.height).toBe(72);
    // b fills what the inner row has left once the parent widened it: 368 − 80 − 8
    expect(d.nodes[b.id]!.width).toBe(280);
  });

  test('drop index follows the position along the main axis', () => {
    const s = strip();
    const d = solve(s.doc, s.frame.id);
    expect(flowIndexAt(d, s.frame.id, { x: 5, y: 10 })).toBe(0);
    expect(flowIndexAt(d, s.frame.id, { x: 100, y: 10 })).toBe(2);
    expect(flowIndexAt(d, s.frame.id, { x: 290, y: 10 })).toBe(3);
  });

  test('turning auto layout on orders children as they sit and hugs', () => {
    const { doc, page, id } = fixture();
    const f = make.frame(page, { width: 400, height: 100 }, id);
    let d = add(doc, f);
    const right = make.rect(f.id, { x: 200, y: 10, width: 30, height: 30 }, id);
    const left = make.rect(f.id, { x: 20, y: 10, width: 30, height: 30 }, id);
    d = add(add(d, right), left);
    d = apply(d, ...autoLayoutFor(d, f.id));
    const frame = d.nodes[f.id] as FrameNode;
    expect(frame.layout?.direction).toBe('row');
    expect(frame.children).toEqual([left.id, right.id]);
  });

  test('layout survives a save and load', () => {
    const s = strip(row({ wrap: true }));
    const raw = JSON.parse(JSON.stringify(apply(s.doc, { type: 'set', id: s.kids[0]!.id, props: { layoutSizing: { h: 'fill', v: 'hug' } } })));
    const r = parseDrawing(raw);
    expect(r.ok).toBe(true);
    raw.nodes[s.frame.id].layout.direction = 'diagonal';
    expect(parseDrawing(raw).ok).toBe(false);
  });

  test('links may not be javascript: URLs', () => {
    const s = strip();
    const raw = JSON.parse(JSON.stringify(s.doc));
    raw.nodes[s.frame.id].tag = 'a';
    raw.nodes[s.frame.id].href = 'javascript:alert(1)';
    expect(parseDrawing(raw).ok).toBe(false);
    raw.nodes[s.frame.id].href = 'https://example.com';
    expect(parseDrawing(raw).ok).toBe(true);
  });
});

describe('HTML export', () => {
  function page() {
    const { doc, page, id } = fixture();
    const card = make.frame(page, { width: 360, height: 200, name: 'Order card' }, id);
    card.layout = row({ direction: 'column', gap: 12, padding: [24, 24, 24, 24] });
    card.layoutSizing = { h: 'fixed', v: 'hug' };
    card.tag = 'section';
    card.a11y = { label: 'Your order' };
    card.radius = 12;
    let d = add(doc, card);
    const title = make.text(card.id, { text: 'Total: £24 <incl. VAT>', name: 'Title' }, id);
    title.tag = 'h2';
    title.fontSize = 24;
    title.fontWeight = 700;
    const button = make.frame(card.id, { width: 100, height: 44, name: 'Pay button' }, id);
    button.tag = 'button';
    button.layout = row({ padding: [12, 20, 12, 20], justify: 'center', align: 'center' });
    button.layoutSizing = { h: 'fill', v: 'hug' };
    button.fills = [{ type: 'solid', color: '#1f4fd8', opacity: 1 }];
    const label = make.text(button.id, { text: 'Pay now', name: 'Label' }, id);
    label.tag = 'span';
    const photo = make.image(card.id, 'abc.png', { width: 120, height: 80, name: 'Photo' }, id);
    photo.a11y = { label: 'A linen shirt' };
    const icon = make.path(card.id, { width: 10, height: 10, name: 'Icon' }, id);
    Object.assign(icon, networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }] }]));
    icon.a11y = { decorative: true };
    for (const n of [title, button, label, photo, icon]) d = add(d, n);
    d = applyOps(d, reflow(d, [label.id, title.id])).doc;
    return { doc: d, card, title, button };
  }

  test('auto layout becomes flexbox, sizing becomes flex and stretch', () => {
    const s = page();
    const { css, html } = exportHtml(s.doc, s.card.id);
    expect(css).toContain('.order-card {\n  position: relative;\n  width: 360px;');
    expect(css).toMatch(/\.order-card \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 12px;[^}]*padding: 24px 24px 24px 24px;/);
    expect(css).toMatch(/\.pay-button \{[^}]*align-self: stretch;/);
    expect(css).toMatch(/\.pay-button \{[^}]*justify-content: center;/);
    expect(html).toContain('<section class="order-card" aria-label="Your order">');
  });

  test('elements, escaping and rem font sizes', () => {
    const s = page();
    const { html, css } = exportHtml(s.doc, s.card.id);
    expect(html).toContain('<h2 class="title">Total: £24 &lt;incl. VAT&gt;</h2>');
    expect(html).toContain('<button class="pay-button" type="button">');
    expect(css).toMatch(/\.title \{[^}]*font-size: 1\.5rem;/);
  });

  test('images get alt text; decorative vectors are hidden', () => {
    const s = page();
    const { html } = exportHtml(s.doc, s.card.id, { assetHref: a => `img/${a}` });
    expect(html).toContain('<img class="photo" src="img/abc.png" alt="A linen shirt" width="120" height="80">');
    expect(html).toMatch(/<svg class="icon"[^>]*aria-hidden="true"/);
  });

  test('a full page declares its language and title', () => {
    const s = page();
    const { document } = exportHtml(s.doc, s.card.id, { lang: 'en-GB' });
    expect(document).toStartWith('<!doctype html>\n<html lang="en-GB">');
    expect(document).toContain('<title>Your order</title>');
  });

  test('freely placed layers are absolutely positioned', () => {
    const { doc, page, id } = fixture();
    const f = make.frame(page, { width: 200, height: 100, name: 'Free' }, id);
    let d = add(doc, f);
    d = add(d, make.rect(f.id, { x: 10, y: 20, width: 30, height: 40, name: 'Box' }, id));
    const { css } = exportHtml(d, f.id);
    expect(css).toMatch(/\.box \{\n  position: absolute;\n  left: 10px;\n  top: 20px;\n  width: 30px;\n  height: 40px;/);
  });

  test('class names are unique', () => {
    const { doc, page, id } = fixture();
    const f = make.frame(page, { name: 'List' }, id);
    let d = add(doc, f);
    d = add(add(d, make.rect(f.id, { name: 'Row' }, id)), make.rect(f.id, { name: 'Row' }, id));
    expect(exportHtml(d, f.id).html).toContain('class="row-2"');
  });
});

import { frameAround } from '../src/ops/structure.ts';
import { counterIds } from '../src/model/create.ts';
import { worldBounds } from '../src/geometry/transform.ts';

describe('frame around', () => {
  test('wraps layers in a frame that keeps them in place', () => {
    const s = strip();
    const f = frameAround(s.doc, [s.kids[0]!.id, s.kids[1]!.id], 'Pair', counterIds('w'))!;
    const d = apply(s.doc, ...f.ops);
    expect(d.nodes[f.id]!.type).toBe('frame');
    expect(d.nodes[s.kids[0]!.id]!.parent).toBe(f.id);
    expect(worldBounds(d, s.kids[1]!.id)).toEqual(worldBounds(s.doc, s.kids[1]!.id));
  });
});
