import { describe, expect, test } from 'bun:test';
import { linearAngle, linearAtAngle, makeMesh, meshQuads } from '../src/geometry/mesh.ts';
import { paintCss, paintImage } from '../src/export/paint-css.ts';
import { exportSvg } from '../src/export/svg.ts';
import { checkDrawing } from '../src/a11y/checks.ts';
import { parseDrawing } from '../src/model/validate.ts';
import type { LinearPaint, RadialPaint } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

const stops = [{ offset: 0, color: '#ff0000', opacity: 1 }, { offset: 1, color: '#0000ff', opacity: 1 }];
const lr: LinearPaint = { type: 'linear', from: { x: 0, y: 0.5 }, to: { x: 1, y: 0.5 }, stops, opacity: 1 };
const rad: RadialPaint = { type: 'radial', center: { x: 0.5, y: 0.25 }, radius: { x: 0.5, y: 0.75 }, stops, opacity: 1 };

describe('gradients', () => {
  test('angles round-trip', () => {
    for (const deg of [0, 45, 90, 135, 180, 270]) expect(linearAngle(linearAtAngle(deg))).toBe(deg);
    expect(linearAngle(lr)).toBe(90);
  });

  test('CSS: a left-to-right gradient is 90deg from 0% to 100%', () => {
    expect(paintImage(lr, 200, 100)).toBe('linear-gradient(90deg, #ff0000 0%, #0000ff 100%)');
  });

  test('CSS: stops land where the canvas puts them on CSS’s corner-to-corner line', () => {
    // 45° across a 100×100 box, from the middle-left edge to the middle-top: CSS's line is 141 long
    const p: LinearPaint = { ...lr, from: { x: 0.25, y: 0.75 }, to: { x: 0.75, y: 0.25 } };
    expect(paintImage(p, 100, 100)).toBe('linear-gradient(45deg, #ff0000 25%, #0000ff 75%)');
  });

  test('CSS: radial with its own size and center', () => {
    expect(paintImage(rad)).toBe('radial-gradient(50% 75% at 50% 25%, #ff0000 0%, #0000ff 100%)');
  });

  test('several fills stack in CSS with the last on top', () => {
    const solid = { type: 'solid' as const, color: '#ffffff', opacity: 0.5 };
    expect(paintCss([lr, solid], 'background', 200, 100).background).toBe('linear-gradient(rgb(255 255 255 / 0.5), rgb(255 255 255 / 0.5)), linear-gradient(90deg, #ff0000 0%, #0000ff 100%)');
  });

  test('SVG: gradients in the layer’s own coordinates', () => {
    const { doc, page, id } = fixture();
    const r = make.rect(page, { x: 10, y: 10, width: 200, height: 100 }, id);
    r.fills = [lr, rad];
    const svg = exportSvg(add(doc, r), r.id);
    expect(svg).toContain(`<linearGradient id="paint-${r.id}-0" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="200" y2="50"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>`);
    expect(svg).toContain('gradientTransform="translate(100 25) scale(100 75)"');
    expect(svg).toContain(`fill="url(#paint-${r.id}-1)"`);
  });

  test('stops need two or more, and a radius more than zero', () => {
    const { doc, page, id } = fixture();
    const r = make.rect(page, {}, id);
    r.fills = [rad];
    const raw = JSON.parse(JSON.stringify(add(doc, r)));
    expect(parseDrawing(raw).ok).toBe(true);
    raw.nodes[r.id].fills[0].stops = [stops[0]];
    expect(parseDrawing(raw).ok).toBe(false);
    raw.nodes[r.id].fills[0].stops = stops;
    raw.nodes[r.id].fills[0].radius.x = 0;
    expect(parseDrawing(raw).ok).toBe(false);
  });
});

describe('mesh gradients', () => {
  const mesh = makeMesh(3, 3, ['#ff0000', '#00ff00', '#0000ff', '#ffffff']);

  test('a mesh blends its corners, with inner points between them', () => {
    expect(mesh.points).toHaveLength(9);
    expect(mesh.points[0]!.color).toBe('#ff0000');
    expect(mesh.points[2]!.color).toBe('#00ff00');
    expect(mesh.points[8]!.color).toBe('#0000ff');
    // The middle is the average of the four corners, and the bottom-left is the fourth corner, white
    expect(mesh.points[4]).toMatchObject({ x: 0.5, y: 0.5, color: '#808080' });
    expect(mesh.points[6]!.color).toBe('#ffffff');
  });

  test('tessellation covers the box in small blended quads', () => {
    const quads = meshQuads(mesh, 100, 100, 4);
    expect(quads).toHaveLength(4 * 16);
    expect(quads[0]!.points[0]).toEqual({ x: 0, y: 0 });
    expect(quads[quads.length - 1]!.points[2]).toEqual({ x: 100, y: 100 });
    // The first piece sits near the red corner
    expect(parseInt(quads[0]!.color.slice(1, 3), 16)).toBeGreaterThan(0xe0);
  });

  test('moving a point bends the grid', () => {
    const bent = { ...mesh, points: mesh.points.map((p, i) => (i === 4 ? { ...p, x: 0.8, y: 0.2 } : p)) };
    const quads = meshQuads(bent, 100, 100, 1);
    expect(quads[0]!.points[2]).toEqual({ x: 80, y: 20 });
  });

  test('SVG: a mesh is clipped to the shape', () => {
    const { doc, page, id } = fixture();
    const e = make.ellipse(page, { width: 100, height: 100 }, id);
    e.fills = [mesh];
    const svg = exportSvg(add(doc, e), e.id);
    expect(svg).toContain(`<clipPath id="paint-${e.id}-0"><ellipse`);
    expect(svg).toContain(`<g clip-path="url(#paint-${e.id}-0)"><polygon`);
  });

  test('CSS: a mesh becomes soft glows over the average', () => {
    const css = paintImage(mesh);
    expect(css.match(/radial-gradient/g)).toHaveLength(9);
    expect(css).toContain('at 50% 50%, #808080, transparent');
  });

  test('a mesh survives a save and load; a wrong point count does not', () => {
    const { doc, page, id } = fixture();
    const r = make.rect(page, {}, id);
    r.fills = [mesh];
    const raw = JSON.parse(JSON.stringify(add(doc, r)));
    expect(parseDrawing(raw).ok).toBe(true);
    raw.nodes[r.id].fills[0].points.pop();
    expect(parseDrawing(raw).ok).toBe(false);
  });
});

describe('contrast with gradients', () => {
  test('text over a gradient is not guessed at', () => {
    const { doc, page, id } = fixture();
    const bg = make.rect(page, { width: 300, height: 100 }, id);
    bg.fills = [lr];
    const text = make.text(page, { x: 10, y: 10, text: 'Hello' }, id);
    text.fills = [{ type: 'solid', color: '#ff0000', opacity: 1 }];
    expect(checkDrawing(add(add(doc, bg), text)).filter(i => i.criterion === '1.4.3')).toEqual([]);
  });

  test('gradient text is not checked either', () => {
    const { doc, page, id } = fixture();
    const text = make.text(page, { text: 'Hello' }, id);
    text.fills = [lr];
    expect(checkDrawing(apply(add(doc, text))).filter(i => i.criterion === '1.4.3')).toEqual([]);
  });
});

import { exportHtml } from '../src/export/html.ts';
describe('mesh in HTML', () => {
  test('the export says the mesh is approximated', () => {
    const { doc, page, id } = fixture();
    const f = make.frame(page, { name: 'Hero' }, id);
    f.fills = [makeMesh(2, 2, ['#ff0000', '#00ff00', '#0000ff', '#ffffff'])];
    expect(exportHtml(add(doc, f), f.id).css).toContain('/* hero: CSS has no mesh gradient');
  });
});
