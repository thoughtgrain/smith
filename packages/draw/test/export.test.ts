import { describe, expect, test } from 'bun:test';
import { chainData, exportSvg, pathData, strokeData } from '../src/export/svg.ts';
import { networkFromSubpaths } from '../src/geometry/network.ts';
import { checkDrawing, contrastRatio, hexToRgb } from '../src/a11y/checks.ts';
import { add, apply, fixture, make } from './helpers.ts';

function card() {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 500, y: 300, width: 320, height: 200, name: 'Card' }, id);
  frame.a11y = { label: 'Order summary', description: 'Two items, total £24' };
  let d = add(doc, frame);
  const bg = make.rect(frame.id, { x: 0, y: 0, width: 320, height: 200 }, id);
  bg.fills = [{ type: 'solid', color: '#1f1e1b', opacity: 1 }];
  bg.radius = [12, 12, 0, 0];
  const title = make.text(frame.id, { x: 16, y: 16, width: 200, height: 24, text: 'Total <£24> & "tax"' }, id);
  title.fills = [{ type: 'solid', color: '#f5f4f0', opacity: 1 }];
  d = add(add(d, bg), title);
  return { doc: d, page, frame, bg, title, id };
}

describe('SVG export', () => {
  test('a frame exports upright with its title and description', () => {
    const s = card();
    const svg = exportSvg(s.doc, s.frame.id);
    expect(svg).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="320" height="200" role="img"');
    expect(svg).toContain(`aria-labelledby="title-${s.frame.id} desc-${s.frame.id}"`);
    expect(svg).toContain('<title id="title-n3">Order summary</title><desc id="desc-n3">Two items, total £24</desc>');
    expect(svg).toContain('<clipPath id="clip-n3">');
  });

  test('text is escaped, never markup', () => {
    const s = card();
    const svg = exportSvg(s.doc, s.frame.id);
    expect(svg).toContain('Total &lt;£24&gt; &amp; &quot;tax&quot;');
    expect(svg).not.toContain('<£24>');
  });

  test('a decorative frame is hidden from assistive tech', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.frame.id, props: { a11y: { decorative: true } } });
    const svg = exportSvg(doc, s.frame.id);
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toContain('<title');
    expect(svg).not.toContain('role="img"');
  });

  test('an unlabelled frame gets no role rather than an empty name', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.frame.id, props: { a11y: {} } });
    expect(exportSvg(doc, s.frame.id)).not.toContain('role=');
  });

  test('per-corner radii become a path; uniform ones a rect', () => {
    const s = card();
    const svg = exportSvg(s.doc, s.frame.id);
    expect(svg).toContain('<path d="M12 0H308A12 12 0 0 1 320 12V200A0 0 0 0 1 320 200H0A0 0 0 0 1 0 200V12A12 12 0 0 1 12 0Z" fill="#1f1e1b"/>');
  });

  test('a single layer exports in its box on the page', () => {
    const s = card();
    const svg = exportSvg(s.doc, s.bg.id);
    expect(svg).toContain('viewBox="500 300 320 200"');
    expect(svg).toContain('transform="matrix(1 0 0 1 500 300)"');
  });

  test('hidden layers and images without a file are left out', () => {
    const s = card();
    const img = make.image(s.frame.id, 'photo.jpg', { width: 40, height: 40 }, s.id);
    let doc = add(s.doc, img);
    doc = apply(doc, { type: 'set', id: s.title.id, props: { visible: false } });
    const svg = exportSvg(doc, s.frame.id);
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('<image');
    expect(exportSvg(doc, s.frame.id, { assetHref: a => `assets/${a}` })).toContain('<image href="assets/photo.jpg" width="40" height="40" preserveAspectRatio="xMidYMid slice"/>');
  });

  test('path data: chains of lines and curves; fills follow regions, strokes every edge', () => {
    expect(
      chainData([
        { closed: false, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] },
        { closed: true, points: [{ x: 0, y: 0, out: { x: 5, y: 0 } }, { x: 10, y: 10, in: { x: 0, y: -5 } }] },
      ]),
    ).toBe('M0 0L10 0M0 0C5 0 10 5 10 10Z');
    // A triangle with a tail: the fill is the triangle, the stroke runs the tail too
    const net = networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }] }]);
    net.vertices.push({ x: 20, y: 0 });
    net.edges.push({ a: 1, b: 3 });
    expect(pathData(net)).toBe('M0 0L10 0L5 10Z');
    expect(strokeData(net)).toContain('L20 0');
  });
});

describe('accessibility checks', () => {
  test('a labelled card with readable text passes', () => {
    expect(checkDrawing(card().doc)).toEqual([]);
  });

  test('contrast is checked against the fill behind the text', () => {
    const s = card();
    const doc = apply(s.doc, { type: 'set', id: s.title.id, props: { fills: [{ type: 'solid', color: '#5c5a55', opacity: 1 }] } });
    const issues = checkDrawing(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ id: s.title.id, criterion: '1.4.3', required: 4.5 });
    expect(issues[0]!.ratio).toBeLessThan(4.5);
  });

  test('large text needs 3:1', () => {
    const s = card();
    const grey = { fills: [{ type: 'solid' as const, color: '#75736c', opacity: 1 }] };
    const ratio = contrastRatio(hexToRgb('#75736c'), hexToRgb('#1f1e1b'));
    expect(ratio).toBeGreaterThan(3);
    expect(ratio).toBeLessThan(4.5);
    expect(checkDrawing(apply(s.doc, { type: 'set', id: s.title.id, props: grey }))).toHaveLength(1);
    expect(checkDrawing(apply(s.doc, { type: 'set', id: s.title.id, props: { ...grey, fontSize: 24 } }))).toEqual([]);
    expect(checkDrawing(apply(s.doc, { type: 'set', id: s.title.id, props: { ...grey, fontSize: 19, fontWeight: 700 } }))).toEqual([]);
  });

  test('see-through text is blended before it is measured', () => {
    const s = card();
    const faint = { fills: [{ type: 'solid' as const, color: '#f5f4f0', opacity: 0.3 }] };
    expect(checkDrawing(apply(s.doc, { type: 'set', id: s.title.id, props: faint }))[0]?.criterion).toBe('1.4.3');
  });

  test('an uncertain background is skipped, not guessed', () => {
    const s = card();
    const photo = make.image(s.frame.id, 'photo.jpg', { x: 0, y: 0, width: 320, height: 200 }, s.id);
    photo.a11y = { decorative: true };
    let doc = add(s.doc, photo);
    doc = apply(doc, { type: 'move', id: photo.id, parent: s.frame.id, index: 1 });
    doc = apply(doc, { type: 'set', id: s.title.id, props: { fills: [{ type: 'solid', color: '#5c5a55', opacity: 1 }] } });
    expect(checkDrawing(doc)).toEqual([]);
  });

  test('frames and images need a label or the decorative mark', () => {
    const s = card();
    const img = make.image(s.frame.id, 'photo.jpg', {}, s.id);
    let doc = add(s.doc, img);
    doc = apply(doc, { type: 'set', id: s.frame.id, props: { a11y: {} } });
    const issues = checkDrawing(doc);
    expect(issues.map(i => [i.id, i.criterion])).toEqual([
      [s.frame.id, '1.1.1'],
      [img.id, '1.1.1'],
    ]);
  });
});
