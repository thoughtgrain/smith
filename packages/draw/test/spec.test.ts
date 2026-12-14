import { describe, expect, test } from 'bun:test';
import { buildFromSpec, outline, propsFromSpec } from '../src/ai/spec.ts';
import { applyOps } from '../src/ops/ops.ts';
import { reflow } from '../src/layout/autolayout.ts';
import { parseDrawing } from '../src/model/validate.ts';
import { counterIds } from '../src/model/create.ts';
import { fixture } from './helpers.ts';

describe('building from a spec', () => {
  test('a card with auto layout, text and a bar comes out as one create op, valid and laid out', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, {
      type: 'frame', name: 'Card', x: 40, y: 40, width: 320, fill: '#fff', radius: 12, tag: 'article', label: 'Trail card',
      layout: { direction: 'column', gap: 12, padding: 16 },
      children: [
        { type: 'text', text: 'Ridge Loop', fontSize: 20, fontWeight: 700, color: '#1d2b24', tag: 'h2' },
        { type: 'rect', height: 4, fill: '#2f6b4f', sizing: { h: 'fill' } },
        { type: 'frame', layout: { direction: 'row', gap: 8, align: 'center' }, children: [{ type: 'circle', width: 24, height: 24 }, { text: '7.4 mi' }] },
      ],
    }, { id: counterIds('s') });
    expect(built.ops).toHaveLength(1);
    expect(built.notes).toEqual([]);
    let d = applyOps(doc, built.ops).doc;
    d = applyOps(d, reflow(d, Object.keys(d.nodes))).doc;
    const parsed = parseDrawing(JSON.parse(JSON.stringify(d)));
    expect(parsed.ok).toBe(true);
    const card = d.nodes[built.ids[0]!]!;
    expect(card).toMatchObject({ type: 'frame', name: 'Card', width: 320, radius: 12, tag: 'article', a11y: { label: 'Trail card' } });
    const bar = Object.values(d.nodes).find(n => n.type === 'rect')!;
    expect(bar.width).toBe(288); // filled the card, inside 16 px padding
    const row = Object.values(d.nodes).find(n => n.type === 'frame' && n.id !== card.id)!;
    expect(row.fills).toEqual([]); // structure-only layout frame
    expect(card.height).toBeGreaterThan(60); // hugs its content
  });

  test('mistakes are corrected and reported, not refused', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, [
      { type: 'hexagon', fill: 'blue' },
      { type: 'rect', children: [{ type: 'text', text: 'x' }] },
    ], { id: counterIds('m') });
    expect(built.ids).toHaveLength(2);
    expect(built.notes.join('\n')).toMatch(/hexagon/);
    expect(built.notes.join('\n')).toMatch(/isn't a colour/);
    expect(built.notes.join('\n')).toMatch(/can't hold layers/);
    expect(parseDrawing(JSON.parse(JSON.stringify(applyOps(doc, built.ops).doc))).ok).toBe(true);
  });

  test('changes to an existing layer touch only what the spec names', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, { type: 'text', text: 'Hello', fontSize: 14 }, { id: counterIds('t') });
    const d = applyOps(doc, built.ops).doc;
    const { props } = propsFromSpec(d, built.ids[0]!, { text: 'Hello there', color: '#c4185a' });
    expect(Object.keys(props).sort()).toEqual(['fills', 'sizing', 'text']);
    expect(props.fills).toEqual([{ type: 'solid', color: '#c4185a', opacity: 1 }]);
  });

  test('the outline names every layer by id', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, { type: 'frame', name: 'Box', layout: { direction: 'row', gap: 4 }, children: [{ text: 'Hi' }] }, { id: counterIds('o') });
    const d = applyOps(doc, built.ops).doc;
    const text = outline(d);
    expect(text).toContain(`${built.ids[0]} frame "Box"`);
    expect(text).toMatch(/text "Hi" .*"Hi"/);
    expect(text).toContain('layout row gap 4');
  });
});

describe('effects, blend modes and grids in specs', () => {
  test('a card with a preset shadow, inside stroke, blend and a grid builds valid', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, {
      type: 'frame', name: 'Screen', width: 390, height: 844, grids: [{ kind: 'columns', count: 4, margin: 16, gutter: 16 }],
      children: [
        { type: 'rect', name: 'Card', width: 200, height: 120, fill: '#ffffff', stroke: '#d9d6cc', strokeAlign: 'inside', shadow: 'md' },
        { type: 'rect', name: 'Tint', width: 200, height: 120, fill: '#2f6b4f', blend: 'multiply', effects: [{ type: 'layer-blur', radius: 6 }] },
      ],
    }, { id: counterIds('e') });
    expect(built.notes).toEqual([]);
    const d = applyOps(doc, built.ops).doc;
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
    const card = Object.values(d.nodes).find(n => n.name === 'Card')!;
    expect(card.effects).toHaveLength(2);
    expect(card.strokes[0]!.align).toBe('inside');
    const tint = Object.values(d.nodes).find(n => n.name === 'Tint')!;
    expect(tint).toMatchObject({ blendMode: 'multiply', effects: [{ type: 'layer-blur', radius: 6, visible: true }] });
    expect(outline(d)).toContain('grids 4 columns');
  });

  test('unknown effects and blend modes are noted, and "none" clears a shadow', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, { type: 'rect', name: 'Box', shadow: 'lg', blend: 'glow', effects: [{ type: 'sparkle' as never }] }, { id: counterIds('u') });
    expect(built.notes).toHaveLength(2);
    const d = applyOps(doc, built.ops).doc;
    const { props } = propsFromSpec(d, built.ids[0]!, { shadow: 'none' });
    expect('effects' in props && props.effects === undefined).toBe(true);
    const cleared = applyOps(d, [{ type: 'set', id: built.ids[0]!, props }]).doc;
    expect(cleared.nodes[built.ids[0]!]!.effects).toBeUndefined();
  });
});
