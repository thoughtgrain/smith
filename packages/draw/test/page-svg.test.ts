import { describe, expect, test } from 'bun:test';
import { exportPageSvg } from '../src/export/svg.ts';
import { add, fixture, make } from './helpers.ts';

describe('page thumbnail SVG', () => {
  test('an empty page has no thumbnail', () => {
    const { doc, page } = fixture();
    expect(exportPageSvg(doc, page)).toBeUndefined();
    expect(exportPageSvg(doc, 'nope')).toBeUndefined();
  });

  test('frames the visible layers with padding, on the page background, decorative', () => {
    const { doc, page, id } = fixture();
    const a = make.rect(page, { x: 100, y: 100, width: 400, height: 200 }, id);
    a.fills = [{ type: 'solid', color: '#2f6b4f', opacity: 1 }];
    const hidden = make.rect(page, { x: 5000, y: 5000, width: 10, height: 10 }, id);
    hidden.visible = false;
    const d = add(add(doc, a), hidden);
    const svg = exportPageSvg(d, page)!;
    // 400 wide → 16px padding (4% of 400), hidden layer ignored
    expect(svg).toContain('viewBox="84 84 432 232"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain(`fill="${d.pages[0]!.background}"`);
    expect(svg).toContain('#2f6b4f');
    expect(svg).not.toContain('5000');
  });

  test('scales its own size down to maxSize, keeping the shape', () => {
    const { doc, page, id } = fixture();
    const big = make.rect(page, { x: 0, y: 0, width: 2000, height: 1000 }, id);
    const svg = exportPageSvg(add(doc, big), page, { maxSize: 320 })!;
    // 2000 + 2×80 padding = 2160 wide → 320; 1160 tall → 171.852
    expect(svg).toContain('width="320"');
    expect(svg).toContain('height="171.852"');
  });
});
