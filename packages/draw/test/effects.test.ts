import { describe, expect, test } from 'bun:test';
import { exportSvg } from '../src/export/svg.ts';
import { exportHtml } from '../src/export/html.ts';
import { cssEffects, rgba, svgFilter } from '../src/export/effects.ts';
import { defaultGrid, gridBands, gridLines, gridSnapBoxes } from '../src/geometry/grids.ts';
import { snapTargets } from '../src/geometry/snap.ts';
import { parseDrawing } from '../src/model/validate.ts';
import type { LayoutGrid, ShadowEffect } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

const shadow = (over: Partial<ShadowEffect> = {}): ShadowEffect => ({
  type: 'drop-shadow', color: '#000000', opacity: 0.25, x: 0, y: 4, blur: 12, spread: 0, visible: true, ...over,
});

function card() {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 0, y: 0, width: 360, height: 640, name: 'Screen' }, id);
  let d = add(doc, frame);
  const box = make.rect(frame.id, { x: 20, y: 20, width: 100, height: 60, name: 'Card' }, id);
  box.fills = [{ type: 'solid', color: '#ffffff', opacity: 1 }];
  d = add(d, box);
  return { doc: d, frame, box };
}

describe('effects', () => {
  test('rgba turns hex and opacity into CSS', () => {
    expect(rgba('#ff8000', 0.5)).toBe('rgba(255, 128, 0, 0.5)');
    expect(rgba('#fff', 2)).toBe('rgba(255, 255, 255, 1)');
  });

  test('a drop shadow becomes an SVG filter under the layer, sized to reach the shadow', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.box.id, props: { effects: [shadow({ spread: 2 })] } });
    const svg = exportSvg(doc, s.frame.id);
    expect(svg).toContain(`filter="url(#fx-${s.box.id})"`);
    expect(svg).toContain('<feMorphology in="SourceAlpha" operator="dilate" radius="2"');
    expect(svg).toContain('stdDeviation="6"');
    expect(svg).toMatch(/<feMergeNode in="d0"\/><feMergeNode in="SourceGraphic"\/>/);
  });

  test('hidden or transparent effects export nothing', () => {
    const s = card();
    const node = { ...s.box, effects: [shadow({ visible: false }), shadow({ opacity: 0 })] };
    expect(svgFilter('x', node)).toBe('');
    expect(cssEffects(node).decls['box-shadow']).toBeUndefined();
  });

  test('inner shadows sit above the layer, layer blur over everything', () => {
    const s = card();
    const node = { ...s.box, effects: [shadow({ type: 'inner-shadow' }), { type: 'layer-blur' as const, radius: 8, visible: true }] };
    const f = svgFilter('x', node, node);
    expect(f).toMatch(/<feMergeNode in="SourceGraphic"\/><feMergeNode in="i0"\/>/);
    expect(f).toContain('<feGaussianBlur in="stack" stdDeviation="4"/>');
  });

  test('CSS gets box-shadow, filter, backdrop-filter and mix-blend-mode', () => {
    const s = card();
    const node = {
      ...s.box,
      blendMode: 'multiply' as const,
      effects: [shadow(), shadow({ type: 'inner-shadow', x: 1, y: 1, blur: 0 }), { type: 'background-blur' as const, radius: 20, visible: true }],
    };
    const { decls } = cssEffects(node);
    expect(decls['box-shadow']).toBe('0 4px 12px 0 rgba(0, 0, 0, 0.25), inset 1px 1px 0 0 rgba(0, 0, 0, 0.25)');
    expect(decls['backdrop-filter']).toBe('blur(10px)');
    expect(decls['mix-blend-mode']).toBe('multiply');
  });

  test('text drops what text-shadow can’t do, and says so', () => {
    const s = card();
    const text = make.text(s.frame.id, { x: 0, y: 0, width: 100, height: 20, text: 'Hi' }, () => 'tx');
    const { decls, notes } = cssEffects({ ...text, effects: [shadow({ spread: 3 }), shadow({ type: 'inner-shadow' })] });
    expect(decls['text-shadow']).toBe('0 4px 12px rgba(0, 0, 0, 0.25)');
    expect(notes.length).toBe(1);
  });

  test('the HTML export carries effects and blend modes', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.box.id, props: { effects: [shadow()], blendMode: 'screen' } });
    const { css } = exportHtml(doc, s.frame.id);
    expect(css).toContain('box-shadow: 0 4px 12px 0 rgba(0, 0, 0, 0.25);');
    expect(css).toContain('mix-blend-mode: screen;');
  });

  test('blend modes reach the SVG wrapper', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.box.id, props: { blendMode: 'overlay' } });
    expect(exportSvg(doc, s.frame.id)).toContain('style="mix-blend-mode:overlay"');
  });
});

describe('stroke alignment', () => {
  const stroked = (align: 'inside' | 'outside' | 'center') => {
    const s = card();
    return apply(s.doc, {
      type: 'set', id: s.box.id,
      props: { strokes: [{ paint: { type: 'solid', color: '#000000', opacity: 1 }, width: 2, cap: 'butt', join: 'miter', dash: [], align }] },
    });
  };

  test('inside strokes are doubled and clipped to the shape', () => {
    const svg = exportSvg(stroked('inside'), 'n3');
    expect(svg).toContain('<clipPath id="stroke-n4-0">');
    expect(svg).toContain('stroke-width="4"');
  });

  test('outside strokes are doubled and masked off the shape', () => {
    const svg = exportSvg(stroked('outside'), 'n3');
    expect(svg).toContain('<mask id="stroke-n4-0"');
    expect(svg).toContain('stroke-width="4"');
  });

  test('CSS outline offsets follow the alignment', () => {
    expect(exportHtml(stroked('inside'), 'n3').css).toContain('outline-offset: -2px;');
    expect(exportHtml(stroked('outside'), 'n3').css).toContain('outline-offset: 0;');
    expect(exportHtml(stroked('center'), 'n3').css).toContain('outline-offset: -1px;');
  });
});

describe('layout grids', () => {
  const cols = (over: Partial<LayoutGrid> = {}): LayoutGrid => ({ ...defaultGrid(360), ...over });

  test('stretch columns share what the margins and gutters leave', () => {
    const bands = gridBands(cols(), 360, 640);
    expect(bands.length).toBe(4);
    expect(bands[0]).toEqual({ axis: 'x', start: 16, size: 70 });
    expect(bands[3]!.start + bands[3]!.size).toBe(344);
  });

  test('fixed-size columns are centred', () => {
    const bands = gridBands(cols({ count: 2, size: 100, gutter: 20 }), 360, 640);
    expect(bands.map(b => b.start)).toEqual([70, 190]);
  });

  test('square grids are lines, capped so a tiny size can’t flood the canvas', () => {
    expect(gridLines({ ...cols(), kind: 'grid', size: 100 }, 360)).toEqual([100, 200, 300]);
    expect(gridLines({ ...cols(), kind: 'grid', size: 0.01 }, 360).length).toBe(400);
  });

  test('layers snap to the grid of the frame they sit in', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.frame.id, props: { grids: [cols()] } });
    const xs = snapTargets(doc, [s.box.id]).map(b => b.x);
    expect(xs).toContain(16);
    expect(xs).toContain(102);
    expect(gridSnapBoxes([cols({ visible: false })], { x: 0, y: 0, width: 360, height: 640 })).toEqual([]);
  });

  test('effects, blend modes, stroke align and grids survive a save and load', () => {
    const s = card();
    const doc = apply(s.doc,
      { type: 'set', id: s.frame.id, props: { grids: [cols()] } },
      { type: 'set', id: s.box.id, props: { effects: [shadow()], blendMode: 'multiply' } },
    );
    const parsed = parseDrawing(JSON.parse(JSON.stringify(doc)));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    const back = parsed.drawing;
    expect(back.nodes[s.frame.id]).toMatchObject({ grids: [cols()] });
    expect(back.nodes[s.box.id]).toMatchObject({ effects: [shadow()], blendMode: 'multiply' });
  });
});
