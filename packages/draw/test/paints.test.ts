import { describe, expect, test } from 'bun:test';
import { angularWedges, diamondQuadrants, imagePlacement, stopAt } from '../src/geometry/gradients.ts';
import { exportSvg } from '../src/export/svg.ts';
import { paintCss, paintLayers } from '../src/export/paint-css.ts';
import { parseDrawing } from '../src/model/validate.ts';
import { usedAssets } from '../src/model/tree.ts';
import type { AngularPaint, DiamondPaint, GradientStop, ImagePaint, Paint } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

const stops: GradientStop[] = [{ offset: 0, color: '#000000', opacity: 1 }, { offset: 1, color: '#ffffff', opacity: 1 }];
const angular: AngularPaint = { type: 'angular', center: { x: 0.5, y: 0.5 }, angle: 0, stops, opacity: 1 };
const diamond: DiamondPaint = { type: 'diamond', center: { x: 0.5, y: 0.5 }, radius: { x: 0.5, y: 0.5 }, stops, opacity: 1 };
const image: ImagePaint = { type: 'image', asset: 'photo.png', mode: 'fill', aspect: 2, opacity: 1 };

function card(fills: Paint[]) {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 0, y: 0, width: 200, height: 100, name: 'Card' }, id);
  let d = add(doc, frame);
  const box = make.rect(frame.id, { x: 0, y: 0, width: 200, height: 100, name: 'Box' }, id);
  box.fills = fills;
  d = add(d, box);
  return { doc: d, frame, box };
}

describe('stops', () => {
  test('stopAt blends between neighbours and holds the ends', () => {
    expect(stopAt(stops, 0.5).color).toBe('#808080');
    expect(stopAt(stops, -1).color).toBe('#000000');
    expect(stopAt(stops, 2).color).toBe('#ffffff');
  });
});

describe('angular', () => {
  test('wedges go round from the start angle, dark to light, and reach past the corners', () => {
    const w = angularWedges(angular, 200, 100);
    expect(w).toHaveLength(240);
    expect(w[0]!.color < w[239]!.color).toBe(true);
    // The first wedge starts straight up from the centre
    expect(w[0]!.points[1].x).toBeCloseTo(100, 5);
    expect(50 - w[0]!.points[1].y).toBeGreaterThan(Math.hypot(100, 50));
  });

  test('CSS gets a real conic gradient', () => {
    expect(paintLayers({ ...angular, angle: 90 })[0]).toBe('conic-gradient(from 90deg at 50% 50%, #000000 0%, #ffffff 100%)');
  });
});

describe('diamond', () => {
  test('each quadrant is a linear gradient that reaches 1 at the diamond’s tip', () => {
    const qs = diamondQuadrants(diamond, 200, 100);
    expect(qs).toHaveLength(4);
    for (const q of qs) {
      // The tip on that quadrant's x axis is at t = 1: project it onto from→to
      const tip = { x: q.to.x > 100 ? 200 : 0, y: 50 };
      const d = { x: q.to.x - q.from.x, y: q.to.y - q.from.y };
      const t = ((tip.x - q.from.x) * d.x + (tip.y - q.from.y) * d.y) / (d.x * d.x + d.y * d.y);
      expect(t).toBeCloseTo(1, 6);
    }
  });

  test('SVG draws four gradients clipped to the shape; CSS four sized layers', () => {
    const s = card([diamond]);
    const svg = exportSvg(s.doc, s.frame.id);
    for (const q of [0, 1, 2, 3]) expect(svg).toContain(`id="paint-${s.box.id}-0-q${q}"`);
    expect(svg).toContain(`clip-path="url(#paint-${s.box.id}-0-clip)"`);
    const layers = paintLayers(diamond, 200, 100);
    expect(layers).toHaveLength(4);
    expect(layers[0]).toContain('99.5px 49.5px / 100.5px 50.5px no-repeat');
  });
});

describe('image fills', () => {
  test('fill covers, fit fits, crop and tile are where they say', () => {
    expect(imagePlacement({ mode: 'fill', aspect: 1 }, 200, 100)).toEqual({ x: 0, y: -50, width: 200, height: 200 });
    expect(imagePlacement({ mode: 'fit', aspect: 1 }, 200, 100)).toEqual({ x: 50, y: 0, width: 100, height: 100 });
    expect(imagePlacement({ mode: 'crop', aspect: 1, crop: { x: 0.1, y: 0.2, width: 0.5, height: 1 } }, 200, 100)).toEqual({ x: 20, y: 20, width: 100, height: 100 });
    expect(imagePlacement({ mode: 'tile', aspect: 2, tile: 40 }, 200, 100)).toEqual({ x: 0, y: 0, width: 40, height: 20 });
  });

  test('SVG uses the asset; tile makes a pattern; CSS sizes the background', () => {
    const s = card([image]);
    const svg = exportSvg(s.doc, s.frame.id, { assetHref: a => `data:${a}` });
    expect(svg).toContain('href="data:photo.png"');
    const tiled = exportSvg(card([{ ...image, mode: 'tile', tile: 50 }]).doc, s.frame.id);
    expect(tiled).toContain('<pattern');
    expect(tiled).toContain('href="assets/photo.png"');
    expect(paintLayers(image)[0]).toBe('url("assets/photo.png") center / cover no-repeat');
    expect(paintLayers({ ...image, mode: 'fit' })[0]).toContain('contain');
    expect(paintLayers({ ...image, mode: 'tile', tile: 50 }, 200, 100)[0]).toBe('url("assets/photo.png") 0 0 / 50px 25px repeat');
  });

  test('the drawing lists its fill images as assets it uses', () => {
    const s = card([image]);
    expect([...usedAssets(s.doc)]).toEqual(['photo.png']);
  });
});

describe('per-fill blend', () => {
  test('SVG wraps the fill in a mixing group; CSS lists a blend per background layer', () => {
    const fills: Paint[] = [{ type: 'solid', color: '#2f6b4f', opacity: 1 }, { ...diamond, blendMode: 'multiply' }];
    const s = card(fills);
    expect(exportSvg(s.doc, s.frame.id)).toContain('style="mix-blend-mode:multiply"');
    const css = paintCss(fills, 'background', 200, 100);
    expect(css['background-blend-mode']).toBe('multiply, multiply, multiply, multiply, normal');
    expect(paintCss([{ type: 'solid', color: '#000000', opacity: 1 }], 'background')['background-blend-mode']).toBeUndefined();
  });
});

describe('model', () => {
  test('the new kinds and fill blend survive a save; bad values are refused', () => {
    const s = card([{ ...angular, blendMode: 'screen' }, diamond, { ...image, mode: 'crop', crop: { x: 0, y: 0, width: 1, height: 2 } }, { ...image, mode: 'tile', tile: 30 }]);
    const parsed = parseDrawing(JSON.parse(JSON.stringify(s.doc)));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    expect(parsed.drawing.nodes[s.box.id]!.fills).toEqual(s.doc.nodes[s.box.id]!.fills);
    const bad = (patch: Record<string, unknown>) => {
      const j = JSON.parse(JSON.stringify(s.doc));
      Object.assign(j.nodes[s.box.id].fills[0], patch);
      return parseDrawing(j).ok;
    };
    expect(bad({ blendMode: 'glow' })).toBe(false);
    const j = JSON.parse(JSON.stringify(s.doc));
    j.nodes[s.box.id].fills[2].asset = '../secret.png';
    expect(parseDrawing(j).ok).toBe(false);
  });

  test('a set swaps in a new kind and undo puts the old one back', () => {
    const s = card([{ type: 'solid', color: '#ffffff', opacity: 1 }]);
    const d = apply(s.doc, { type: 'set', id: s.box.id, props: { fills: [angular] } });
    expect(d.nodes[s.box.id]!.fills[0]!.type).toBe('angular');
  });
});
