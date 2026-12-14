import { describe, expect, test } from 'bun:test';
import { brushedStroke, strokePolylines } from '../src/geometry/brush.ts';
import { patternMarkup, patternTileMarkup } from '../src/geometry/pattern.ts';
import { networkFromSubpaths } from '../src/geometry/network.ts';
import { exportSvg } from '../src/export/svg.ts';
import { exportHtml } from '../src/export/html.ts';
import { cssEffects, noiseBackground, svgFilter } from '../src/export/effects.ts';
import { parseDrawing } from '../src/model/validate.ts';
import { PATTERNS, type PatternPaint, type Stroke } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

const line = networkFromSubpaths([{ closed: false, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }] }]);
const stroke = (over: Partial<Stroke> = {}): Stroke => ({ paint: { type: 'solid', color: '#1f1e1b', opacity: 1 }, width: 10, cap: 'round', join: 'round', dash: [], ...over });

describe('brushes', () => {
  test('a plain stroke is left to the renderer', () => {
    expect(brushedStroke(line, stroke(), 'a')).toBeNull();
  });

  test('a straight line is sampled densely enough to vary along', () => {
    const [pl] = strokePolylines(line, 2);
    expect(pl!.pts.length).toBeGreaterThan(90);
    expect(pl!.len.at(-1)).toBeCloseTo(200, 5);
  });

  test('a taper ribbon is thin at the ends and full width in the middle', () => {
    const out = brushedStroke(line, stroke({ brush: { type: 'stretch', preset: 'taper' } }), 'a')!;
    expect(out.kind).toBe('fill');
    const ys = [...out.d.matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map(m => Number(m[2]));
    expect(Math.max(...ys)).toBeCloseTo(5, 0);
    const first = out.d.match(/^M[\d.-]+ ([\d.-]+)/)!;
    expect(Math.abs(Number(first[1]))).toBeLessThan(1.5);
  });

  test('every stretch preset makes one closed outline for an open line', () => {
    for (const preset of ['taper', 'ink', 'marker', 'calligraphy', 'charcoal'] as const) {
      const out = brushedStroke(line, stroke({ brush: { type: 'stretch', preset } }), 'a')!;
      expect(out.d.match(/M/g)).toHaveLength(1);
      expect(out.d.endsWith('Z')).toBe(true);
    }
  });

  test('a closed loop makes two rings, so the ribbon has a hole', () => {
    const loop = networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }]);
    const out = brushedStroke(loop, stroke({ brush: { type: 'stretch', preset: 'marker' } }), 'a')!;
    expect(out.d.match(/M/g)).toHaveLength(2);
  });

  test('scatter stamps one shape per spacing along the line', () => {
    const out = brushedStroke(line, stroke({ brush: { type: 'scatter', preset: 'dots', spacing: 2, sizeJitter: 0, rotationJitter: 0 } }), 'a')!;
    expect(out.d.match(/M/g)).toHaveLength(11);
  });

  test('the same layer draws the same every time, a different one differently', () => {
    const s = stroke({ brush: { type: 'scatter', preset: 'stars', spacing: 1.5, sizeJitter: 0.5, rotationJitter: 1 } });
    expect(brushedStroke(line, s, 'a')!.d).toBe(brushedStroke(line, s, 'a')!.d);
    expect(brushedStroke(line, s, 'a')!.d).not.toBe(brushedStroke(line, s, 'b')!.d);
  });

  test('a dynamic stroke wobbles but keeps its ends', () => {
    const out = brushedStroke(line, stroke({ dynamic: { wiggle: 8, frequency: 4 } }), 'a')!;
    expect(out.kind).toBe('line');
    const pts = [...out.d.matchAll(/([\d.-]+) ([\d.-]+)/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) }));
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts.at(-1)).toEqual({ x: 200, y: 0 });
    expect(Math.max(...pts.map(p => Math.abs(p.y)))).toBeGreaterThan(1);
  });

  test('a brushed path exports its ribbon in SVG and HTML, and survives a save', () => {
    const { doc, page, id } = fixture();
    const frame = make.frame(page, { width: 300, height: 100, name: 'Art' }, id);
    let d = add(doc, frame);
    const p = make.path(frame.id, { name: 'Swoosh' }, id);
    Object.assign(p, line, { width: 200, height: 0 });
    p.strokes = [stroke({ brush: { type: 'stretch', preset: 'ink' }, dynamic: { wiggle: 3, frequency: 2 } })];
    d = add(d, p);
    const svg = exportSvg(d, frame.id);
    expect(svg).toMatch(/<path d="M[^"]+Z" fill="#1f1e1b"\/>/);
    expect(exportHtml(d, frame.id).html).toContain('fill="#1f1e1b"/>');
    const parsed = parseDrawing(JSON.parse(JSON.stringify(d)));
    expect(parsed.ok).toBe(true);
  });
});

describe('pattern fills', () => {
  const paint = (over: Partial<PatternPaint> = {}): PatternPaint => ({ type: 'pattern', pattern: 'dots', color: '#2f6b4f', background: '#f5f4f0', scale: 16, angle: 0, opacity: 1, ...over });

  test('every pattern has a tile', () => {
    for (const p of PATTERNS) expect(patternTileMarkup({ pattern: p, color: '#000000' })).toContain('#000000');
  });

  test('the pattern repeats at its scale and turns by its angle', () => {
    const m = patternMarkup('p1', paint({ scale: 24, angle: 45 }));
    expect(m).toContain('width="24" height="24"');
    expect(m).toContain('patternTransform="rotate(45)"');
    expect(m).toContain('<rect width="24" height="24" fill="#f5f4f0"/>');
  });

  test('a pattern fill exports to SVG, to CSS as an image, and survives a save', () => {
    const { doc, page, id } = fixture();
    const frame = make.frame(page, { width: 200, height: 120, name: 'Card' }, id);
    frame.fills = [paint({ pattern: 'checks' })];
    const d = add(doc, frame);
    expect(exportSvg(d, frame.id)).toContain(`<pattern id="paint-${frame.id}-0"`);
    expect(exportHtml(d, frame.id).css).toMatch(/background: url\("data:image\/svg\+xml,[^"]+"\) 0 0 \/ 100% 100% no-repeat;/);
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
});

describe('noise and texture', () => {
  test('noise lays grain over the layer, texture displaces it', () => {
    const { doc, page, id } = fixture();
    const box = make.rect(page, { width: 100, height: 100 }, id);
    const d = apply(add(doc, box), { type: 'set', id: box.id, props: {
      effects: [
        { type: 'texture', size: 6, radius: 3, visible: true },
        { type: 'noise', mode: 'duo', color: '#000000', secondColor: '#ffffff', size: 2, density: 0.5, opacity: 0.3, visible: true },
      ],
    } });
    const node = d.nodes[box.id]!;
    const f = svgFilter('fx', node, node);
    expect(f).toContain('<feDisplacementMap');
    expect(f.match(/<feTurbulence/g)).toHaveLength(3);
    expect(f).toContain('operator="atop"');
    expect(noiseBackground(node)).toMatch(/^url\("data:image\/svg\+xml,/);
    expect(cssEffects(node).notes.join(' ')).toContain('texture');
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
});

describe('SVG path data', () => {
  test('lines, curves and closes come through; quadratics become cubics', async () => {
    const { parseSvgPath } = await import('../src/geometry/svg-path.ts');
    const { subpaths, notes } = parseSvgPath('M10 10 L50 10 Q70 30 50 50 Z m5 5 h10 v10 h-10 z');
    expect(notes).toEqual([]);
    expect(subpaths).toHaveLength(2);
    expect(subpaths[0]!.closed).toBe(true);
    expect(subpaths[0]!.points[1]!.out!.x).toBeCloseTo((2 / 3) * 20, 5);
    expect(subpaths[1]!.points.map(p => [p.x, p.y])).toEqual([[15, 15], [25, 15], [25, 25], [15, 25]]);
  });

  test('arcs are approximated and said so', async () => {
    const { parseSvgPath } = await import('../src/geometry/svg-path.ts');
    expect(parseSvgPath('M0 0 A5 5 0 0 1 10 0').notes).toHaveLength(1);
    expect(() => parseSvgPath('10 10')).toThrow();
  });

  test('a chat can draw an inked vector with a pattern-filled blob', async () => {
    const { buildFromSpec } = await import('../src/ai/spec.ts');
    const { applyOps } = await import('../src/ops/ops.ts');
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, [
      { type: 'path', name: 'Hill', x: 20, y: 40, d: 'M0 60 C20 0 60 0 80 60 Z', fill: [{ type: 'pattern', pattern: 'dots', color: '#2f6b4f', background: null, scale: 8, angle: 0, opacity: 1 }] },
      { type: 'path', name: 'Swash', d: 'M0 0 C40 -20 80 20 120 0', stroke: '#1d2b24', strokeWidth: 6, brush: 'ink', wobble: 2 },
    ]);
    expect(built.notes).toEqual([]);
    const d = applyOps(doc, built.ops).doc;
    const hill = d.nodes[built.ids[0]!]!;
    expect(hill).toMatchObject({ type: 'path', x: 20, strokes: [] });
    const swash = d.nodes[built.ids[1]!]!;
    expect(swash.strokes[0]).toMatchObject({ brush: { type: 'stretch', preset: 'ink' }, dynamic: { wiggle: 2 } });
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
});

describe('a layer as the pattern tile', () => {
  function scene() {
    const { doc, page, id } = fixture();
    const motif = make.frame(page, { x: 600, y: 0, width: 20, height: 10, name: 'Motif' }, id);
    motif.fills = [{ type: 'solid', color: '#ffffff', opacity: 1 }];
    let d = add(doc, motif);
    const dot = make.ellipse(motif.id, { x: 5, y: 2, width: 6, height: 6, name: 'Dot' }, id);
    dot.fills = [{ type: 'solid', color: '#c4185a', opacity: 1 }];
    d = add(d, dot);
    const card = make.frame(page, { width: 200, height: 100, name: 'Card' }, id);
    card.fills = [{ type: 'pattern', pattern: 'dots', source: motif.id, color: '#000000', background: null, scale: 40, angle: 0, opacity: 1 }];
    d = add(d, card);
    return { d, motif, dot, card };
  }

  test('the tile is the layer, scaled to the pattern size and keeping its proportions', () => {
    const { d, card } = scene();
    const svg = exportSvg(d, card.id);
    expect(svg).toContain('patternUnits="userSpaceOnUse" width="40" height="20"');
    expect(svg).toContain('<g transform="scale(2)">');
    expect(svg).toContain('#c4185a');
  });

  test('editing the layer changes the fill', () => {
    const { d, card, dot } = scene();
    const after = apply(d, { type: 'set', id: dot.id, props: { fills: [{ type: 'solid', color: '#2f6b4f', opacity: 1 }] } });
    expect(exportSvg(after, card.id)).toContain('#2f6b4f');
  });

  test('a deleted layer falls back to the built-in tile', () => {
    const { d, card } = scene();
    const gone = { ...d, nodes: { ...d.nodes, [card.id]: { ...d.nodes[card.id]!, fills: [{ type: 'pattern' as const, pattern: 'checks' as const, source: 'nope', color: '#111111', background: null, scale: 10, angle: 0, opacity: 1 }] } } };
    expect(exportSvg(gone, card.id)).toContain('<rect x="0" y="0" width="0.5" height="0.5" fill="#111111"/>');
  });

  test('a pattern inside its own tile stops after one level instead of looping', () => {
    const { d, motif } = scene();
    const looped = apply(d, { type: 'set', id: motif.id, props: { fills: [{ type: 'pattern', pattern: 'lines', source: motif.id, color: '#222222', background: null, scale: 10, angle: 0, opacity: 1 }] } });
    const svg = exportSvg(looped, motif.id);
    expect(svg).toContain('fill="#222222"');
    expect(svg.length).toBeLessThan(20_000);
  });

  test('CSS gets the layer tile in its image, and the source survives a save', () => {
    const { d, card } = scene();
    const css = exportHtml(d, card.id).css;
    expect(css).toContain('%23c4185a');
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
});
